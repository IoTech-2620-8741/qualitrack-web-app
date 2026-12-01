import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { IamStore } from '../../iam/application/iam.store';
import { ApiError } from '../../shared/infrastructure/api-error';
import { EquipmentApi } from '../infrastructure/equipment-api';
import { Equipment } from '../domain/model/equipment.entity';
import { InstallationEnvironment } from '../domain/model/installation-environment.entity';
import { MaintenanceTechnician } from '../domain/model/maintenance-technician.entity';
import { BpmParameterConfig } from '../domain/model/bpm-parameter-config.entity';
import { MaintenanceRecord } from '../domain/model/maintenance-record.entity';
import { MonitoringProfile } from '../domain/model/monitoring-profile.entity';
import { RegisterEquipmentCommand } from '../domain/model/register-equipment.command';
import { RegisterIotDeviceCommand } from '../domain/model/register-iot-device.command';
import { RegisterEdgeGatewayCommand } from '../domain/model/register-edge-gateway.command';
import { EdgeGatewayApiKey } from '../domain/model/edge-gateway-api-key';
import { EdgeGatewayCoverage } from '../domain/model/edge-gateway-coverage.entity';
import { ChangeEquipmentStatusCommand } from '../domain/model/change-equipment-status.command';
import { ConfigureBpmCommand } from '../domain/model/configure-bpm.command';
import { RegisterMaintenanceCommand } from '../domain/model/register-maintenance.command';
import { ATTENTION_STATUSES } from '../domain/model/equipment-status';

/**
 * Maps an API failure to a translation key, or to the server message for business rule violations.
 *
 * @remarks
 * Connection failures (status 0), forbidden (403) and not found (404) responses are mapped to
 * their translation keys. For any other `ApiError` or `HttpErrorResponse`, the details or message
 * sent by the server are returned. Any other kind of error is mapped to a generic translation key.
 *
 * @param error - The error thrown by the API call.
 * @returns A translation key or the message sent by the server.
 *
 * @example
 * ```typescript
 * try {
 *   await firstValueFrom(api.getEquipment(10));
 * } catch (error) {
 *   console.log(equipmentError(error)); // 'equipment.errors.connection', for example
 * }
 * ```
 */
export function equipmentError(error: unknown): string {
  const status = error instanceof ApiError ? error.status : error instanceof HttpErrorResponse ? error.status : null;
  if (status === 0) return 'equipment.errors.connection';
  if (status === 403) return 'equipment.errors.forbidden';
  if (status === 404) return 'equipment.errors.not-found';
  const text =
    error instanceof ApiError ? error.details || error.message
    : error instanceof HttpErrorResponse ? error.error?.details || error.error?.message
    : null;
  // The platform refuses an IoT device beyond the allowance of the plan with 409; told in the language of the page.
  if (status === 409 && /allows \d+ IoT devices/.test(text ?? '')) return 'equipment.errors.plan-limit';
  // An Edge Gateway that already serves the most devices it can is refused with 409 (US114).
  if (status === 409 && /already serves \d+ IoT devices/.test(text ?? '')) return 'equipment.errors.edge-gateway-full';
  if (error instanceof ApiError) return error.details || error.message;
  if (error instanceof HttpErrorResponse) return error.error?.details || error.error?.message || 'equipment.errors.failed';
  return 'equipment.errors.failed';
}

/**
 * Application store of the equipment and IoT devices of the current laboratory (US45-US54).
 *
 * @remarks
 * Equipment belongs to the laboratory; once located in an environment, its status changes and
 * maintenance are registered there. IoT devices (environmental devices and container monitors)
 * are the only equipment shown in the tracking views. Edge Gateways are registered and located like
 * equipment; the API key of an Edge Gateway is handed to the caller and never kept in the store.
 *
 * The state is exposed through read-only signals. Operations that save data share a single
 * `saving` flag, and failures are exposed through the `error` signal.
 *
 * @example
 * ```typescript
 * const store = inject(EquipmentStore);
 *
 * store.loadEquipment();
 *
 * const devices = store.iotDevices(); // IoT devices of the laboratory
 * ```
 */
@Injectable({ providedIn: 'root' })
export class EquipmentStore {
  /** Infrastructure facade used to reach the backend. */
  private readonly api = inject(EquipmentApi);

  /** Identity and access store, used for the session laboratory and the user permissions. */
  private readonly iam = inject(IamStore);

  /**
   * Discards late responses: the list and the selected equipment load independently.
   *
   * @remarks
   * Each load increments its counter; a response is only applied when its generation
   * is still the latest one.
   */
  private listGeneration = 0;
  private itemGeneration = 0;
  private profileGeneration = 0;

  /** Equipment and IoT devices of the laboratory. */
  private readonly _equipmentList = signal<Equipment[]>([]);

  /** Equipment currently selected, or `null` if there is none. */
  private readonly _selectedEquipment = signal<Equipment | null>(null);

  /** BPM parameter configurations of the last equipment loaded. */
  private readonly _bpmConfigs = signal<BpmParameterConfig[]>([]);

  /** Maintenance records of the last equipment loaded. */
  private readonly _maintenanceHistory = signal<MaintenanceRecord[]>([]);

  /** Environmental profile that monitors the last IoT device loaded: `null` if it has none, `undefined` while unknown. */
  private readonly _monitoringProfile = signal<MonitoringProfile | null | undefined>(undefined);

  /** Whether the environmental profile of the last IoT device is loading. */
  private readonly _monitoringProfileLoading = signal<boolean>(false);

  /** Whether the equipment list is loading. */
  private readonly _listLoading = signal<boolean>(false);

  /** Whether the selected equipment is loading. */
  private readonly _itemLoading = signal<boolean>(false);

  /** Whether a save operation is in progress. */
  private readonly _saving = signal<boolean>(false);

  /** Translation key or server message of the last failure, or `null` if there is none. */
  private readonly _error = signal<string | null>(null);

  /** Translation key of the last success message, or `null` if there is none. */
  private readonly _successMsg = signal<string | null>(null);

  /** Environments of the laboratory where equipment can be installed. */
  private readonly _environments = signal<InstallationEnvironment[]>([]);

  /** Equipment and IoT devices of the laboratory (read-only). */
  readonly equipmentList = this._equipmentList.asReadonly();

  /** Equipment currently selected, or `null` if there is none (read-only). */
  readonly selectedEquipment = this._selectedEquipment.asReadonly();

  /** BPM parameter configurations of the last equipment loaded (read-only). */
  readonly bpmConfigs = this._bpmConfigs.asReadonly();

  /** Maintenance records of the last equipment loaded (read-only). */
  readonly maintenanceHistory = this._maintenanceHistory.asReadonly();

  /**
   * Environmental profile that monitors the last IoT device loaded, or `null` if it has none (read-only).
   * It is `undefined` while it is not known: loading, after a failure, or for other equipment.
   */
  readonly monitoringProfile = this._monitoringProfile.asReadonly();

  /** Whether the environmental profile of the last IoT device is loading (read-only). */
  readonly monitoringProfileLoading = this._monitoringProfileLoading.asReadonly();

  /** Whether the equipment list or the selected equipment is loading. */
  readonly isLoading = computed(() => this._listLoading() || this._itemLoading());

  /** Whether a save operation is in progress (read-only). */
  readonly saving = this._saving.asReadonly();

  /** Translation key or server message of the last failure. */
  readonly error = this._error.asReadonly();

  /** Translation key of the last success message (read-only). */
  readonly successMsg = this._successMsg.asReadonly();

  /** Environments of the laboratory where equipment can be installed (read-only). */
  readonly environments = this._environments.asReadonly();

  /** Equipment and devices are registered and located by quality managers and administrators (US45, US47). */
  readonly canManage = this.iam.canManageQuality;

  /** Status changes and maintenance are registered by operators and quality managers, not auditors. */
  readonly canOperate = this.iam.canOperate;

  /** IoT devices of the laboratory, the only equipment that sends telemetry. */
  readonly iotDevices = computed(() => this._equipmentList().filter((equipment) => equipment.isIotDevice));

  /** Edge Gateways of the laboratory, which send the telemetry of the IoT devices to the cloud. */
  readonly edgeGateways = computed(() => this._equipmentList().filter((equipment) => equipment.isEdgeGateway));

  /**
   * Edge Gateways located in an environment, which can serve its IoT devices (US114).
   *
   * @param environmentId - The environment, or `null` for none.
   * @returns The Edge Gateways of the environment, or none when there is no environment.
   */
  edgeGatewaysIn(environmentId: number | null): Equipment[] {
    if (environmentId === null) return [];
    return this.edgeGateways().filter((gateway) => gateway.environmentId === environmentId);
  }

  /**
   * IoT devices the user assigned to an Edge Gateway; it takes devices while it has fewer than
   * `MAX_DEVICES_PER_EDGE_GATEWAY` (US114).
   *
   * @param gatewayId - The identifier of the Edge Gateway.
   * @returns How many IoT devices of the laboratory it serves.
   */
  edgeGatewayLoad(gatewayId: number): number {
    return this.iotDevices().filter((device) => device.edgeGatewayId === gatewayId).length;
  }

  /** Equipment that is neither an IoT device nor an Edge Gateway, used in manufacturing processes. */
  readonly processEquipment = computed(() =>
    this._equipmentList().filter((equipment) => !equipment.isIotDevice && !equipment.isEdgeGateway),
  );

  /** Equipment whose status is `OPERATIONAL`. */
  readonly operationalEquipment = computed(() =>
    this._equipmentList().filter((equipment) => equipment.status === 'OPERATIONAL'),
  );

  /** Equipment in maintenance or out of service. */
  readonly needsMaintenance = computed(() =>
    this._equipmentList().filter((equipment) => ATTENTION_STATUSES.includes(equipment.status)),
  );

  /**
   * Loads the equipment and IoT devices of the laboratory.
   *
   * @remarks
   * The load runs in the background; the result is exposed through `equipmentList`
   * and any failure through `error`.
   *
   * @param labId - The laboratory to load; the laboratory of the session by default
   */
  loadEquipment(labId: number = this.laboratoryId): void {
    void this.refresh(labId);
  }

  /**
   * Reads the environments of the laboratory where equipment can be installed (Laboratory → Equipment).
   *
   * @remarks
   * On failure the previous list is kept, so the views show the identifier of the environment instead of its name.
   */
  async loadEnvironments(): Promise<void> {
    try {
      this._environments.set(await firstValueFrom(this.api.getEnvironments(this.laboratoryId)));
    } catch {
      // The environments only name where equipment is; the equipment views keep working without them.
    }
  }

  /**
   * Reads the staff of the laboratory who can be chosen as the technician of a maintenance (Laboratory → Equipment).
   *
   * @returns The staff members of the laboratory of the session.
   */
  async loadTechnicians(): Promise<MaintenanceTechnician[]> {
    return firstValueFrom(this.api.getTechnicians(this.laboratoryId));
  }

  /**
   * Loads one equipment of the laboratory and keeps it as the selected equipment.
   *
   * @remarks
   * The previous selection and its monitoring profile are cleared before loading, and a profile load still running
   * for it is discarded, so its late answer or failure never lands on this equipment. If a newer load starts before
   * this one finishes, the late response is discarded.
   *
   * @param equipmentId - The identifier of the equipment to load.
   * @returns The equipment, or `null` when it could not be loaded or the response was discarded.
   */
  async loadEquipmentById(equipmentId: number): Promise<Equipment | null> {
    const generation = ++this.itemGeneration;
    ++this.profileGeneration;
    this._monitoringProfile.set(undefined);
    this._monitoringProfileLoading.set(false);
    this._selectedEquipment.set(null);
    this._itemLoading.set(true);
    this._error.set(null);
    try {
      const equipment = await firstValueFrom(this.api.getEquipmentById(this.laboratoryId, equipmentId));
      if (generation !== this.itemGeneration) return null;
      this.replace(equipment);
      return equipment;
    } catch (error) {
      if (generation === this.itemGeneration) this._error.set(equipmentError(error));
      return null;
    } finally {
      if (generation === this.itemGeneration) this._itemLoading.set(false);
    }
  }

  /**
   * Registers an equipment of the laboratory (US45).
   *
   * @remarks
   * The text fields of the command are trimmed before being sent.
   *
   * @param command - The data of the equipment to register.
   * @param environmentId - The environment where it is installed, or `null` to locate it later.
   * @returns The registered equipment (still unlocated when the location failed), or `null` when it could not be
   * registered.
   */
  async registerEquipment(command: RegisterEquipmentCommand, environmentId: number | null): Promise<Equipment | null> {
    const equipment = await this.save(async () => {
      const equipment = await firstValueFrom(this.api.registerEquipment(this.laboratoryId, {
        name: command.name.trim(),
        type: command.type.trim(),
        model: command.model.trim(),
        serialNumber: command.serialNumber.trim(),
      }));
      this.replace(equipment);
      return equipment;
    });
    if (!equipment || environmentId === null) return equipment;
    return (await this.assignToEnvironment(equipment, environmentId)) ?? equipment;
  }

  /**
   * Registers an environmental device or container monitor (US51, US53) and, when an environment is
   * given, associates it with that environment (US52, US54).
   *
   * @remarks
   * The text fields of the command are trimmed before being sent; an empty firmware version is sent as `null`.
   *
   * @param command - The data of the device to register.
   * @param environmentId - The environment where the device will be located, or `null` to leave it unlocated.
   * @param edgeGatewayId - The Edge Gateway of that environment that serves the device (US114), or `null` for none.
   * @returns The device, or null when it could not be registered. When the association or the choice of the Edge
   * Gateway fails the device stays registered and the error explains why.
   */
  async registerDevice(command: RegisterIotDeviceCommand, environmentId: number | null,
                       edgeGatewayId: number | null = null): Promise<Equipment | null> {
    const device = await this.save(async () => {
      const registered = await firstValueFrom(this.api.registerDevice(this.laboratoryId, command.deviceType, {
        name: command.name.trim(),
        sensorExternalId: command.sensorExternalId.trim(),
        serialNumber: command.serialNumber.trim(),
        model: command.model.trim(),
        firmwareVersion: command.firmwareVersion?.trim() || null,
      }));
      this.replace(registered);
      return registered;
    });
    if (!device || environmentId === null) return device;
    const located = await this.assignToEnvironment(device, environmentId);
    if (!located) return device;
    if (edgeGatewayId === null) return located;
    return (await this.chooseEdgeGateway(located, edgeGatewayId)) ?? located;
  }

  /**
   * Chooses the Edge Gateway of its environment that serves an IoT device, or leaves it without one (US114).
   *
   * @remarks
   * Any Edge Gateway of the environment takes devices while it serves fewer than `MAX_DEVICES_PER_EDGE_GATEWAY`;
   * the Edge of that Gateway receives the device in its next synchronization of the registry. A refusal is exposed
   * through `error`.
   *
   * @param device - The IoT device; it must be located in an environment.
   * @param edgeGatewayId - An Edge Gateway of the same environment, or `null` to leave the device without one.
   * @returns The device with its Edge Gateway, or `null` when it is not located or the operation failed.
   */
  async chooseEdgeGateway(device: Equipment, edgeGatewayId: number | null): Promise<Equipment | null> {
    if (device.environmentId === null) return null;
    const environmentId = device.environmentId;
    return this.save(async () => {
      const updated = await firstValueFrom(
        this.api.chooseEdgeGateway(this.laboratoryId, environmentId, device.id, edgeGatewayId),
      );
      this.replace(updated);
      return updated;
    });
  }

  /**
   * Registers an Edge Gateway and, when an environment is given, locates it in that environment.
   *
   * @remarks
   * The text fields of the command are trimmed before being sent.
   *
   * @param command - The data of the Edge Gateway to register.
   * @param environmentId - The environment the Edge Gateway will serve, or `null` to leave it unlocated.
   * @returns The Edge Gateway, or null when it could not be registered. When the location fails the
   * Edge Gateway stays registered and the error explains why it was not located.
   */
  async registerEdgeGateway(command: RegisterEdgeGatewayCommand, environmentId: number | null): Promise<Equipment | null> {
    const gateway = await this.save(async () => {
      const registered = await firstValueFrom(this.api.registerEdgeGateway(this.laboratoryId, {
        name: command.name.trim(),
        sensorExternalId: command.sensorExternalId.trim(),
        serialNumber: command.serialNumber.trim(),
        model: command.model.trim(),
      }));
      this.replace(registered);
      return registered;
    });
    if (!gateway || environmentId === null) return gateway;
    return (await this.assignToEnvironment(gateway, environmentId)) ?? gateway;
  }

  /**
   * Reads whether an Edge Gateway already has an API key.
   *
   * @param equipmentId - The equipment identifier of the Edge Gateway.
   * @returns `true` or `false`, or `null` when the status could not be read.
   */
  async loadEdgeGatewayApiKeyStatus(equipmentId: number): Promise<boolean | null> {
    try {
      return await firstValueFrom(this.api.getEdgeGatewayApiKeyStatus(this.laboratoryId, equipmentId));
    } catch {
      // The status only decides what the detail offers; the detail keeps working without it.
      return null;
    }
  }

  /**
   * Issues the API key of an Edge Gateway.
   *
   * @remarks
   * The cloud answers with the key only this once. The key is returned to the caller and is not kept
   * in the store. The cloud rejects the request when the Edge Gateway is not located in an environment,
   * is not operational or already has a key; the reason is exposed through `error`.
   *
   * @param equipmentId - The equipment identifier of the Edge Gateway.
   * @returns The identifier of the Edge Gateway and its API key, or `null` when it could not be issued.
   */
  async issueEdgeGatewayApiKey(equipmentId: number): Promise<EdgeGatewayApiKey | null> {
    return this.save(() => firstValueFrom(this.api.issueEdgeGatewayApiKey(this.laboratoryId, equipmentId)));
  }

  /**
   * Replaces the API key of an Edge Gateway, for example when the station lost it.
   *
   * @remarks
   * The cloud answers with the new key only this once and the previous key stops working at once. The key is
   * returned to the caller and is not kept in the store; a rejection is exposed through `error`.
   *
   * @param equipmentId - The equipment identifier of the Edge Gateway.
   * @returns The identifier of the Edge Gateway and its new API key, or `null` when it could not be replaced.
   */
  async rotateEdgeGatewayApiKey(equipmentId: number): Promise<EdgeGatewayApiKey | null> {
    return this.save(() => firstValueFrom(this.api.rotateEdgeGatewayApiKey(this.laboratoryId, equipmentId)));
  }

  /**
   * Reads the equipment, IoT devices and Edge Gateways located in an environment.
   *
   * @remarks
   * The result is returned to the view of the environment and does not replace the equipment list
   * of the laboratory. A failure is thrown, so the view can show it with `equipmentError`.
   *
   * @param environmentId - The identifier of the environment.
   * @returns What is located in the environment.
   */
  async loadEnvironmentEquipment(environmentId: number): Promise<Equipment[]> {
    return firstValueFrom(this.api.getEquipmentByEnvironment(this.laboratoryId, environmentId));
  }

  /**
   * Reads how the Edge Gateways of an environment cover its IoT devices.
   *
   * @remarks
   * A failure is thrown, so the view can show it with `equipmentError`.
   *
   * @param environmentId - The identifier of the environment.
   * @returns The coverage of the environment.
   */
  async loadEdgeGatewayCoverage(environmentId: number): Promise<EdgeGatewayCoverage> {
    return firstValueFrom(this.api.getEdgeGatewayCoverage(this.laboratoryId, environmentId));
  }

  /**
   * Locates the equipment or IoT device in an environment of the laboratory (US47, US52, US54).
   *
   * @param equipment - The equipment or IoT device to locate.
   * @param environmentId - The environment where it will be located.
   * @returns The located equipment, or `null` when it could not be located.
   */
  async assignToEnvironment(equipment: Equipment, environmentId: number): Promise<Equipment | null> {
    return this.save(async () => {
      const located = await firstValueFrom(this.api.assignToEnvironment(this.laboratoryId, environmentId, equipment));
      this.replace(located);
      return located;
    });
  }

  /**
   * Registers a change of operational status of an equipment located in an environment (US48).
   *
   * @remarks
   * Once the change is registered, the equipment is reloaded so the store holds its updated status.
   * The reason is trimmed; an empty reason is sent as `null`.
   *
   * @param equipment - The equipment whose status changes; it must be located in an environment.
   * @param command - The new status and its reason.
   * @returns `true` if the change was registered; `false` if the equipment is not located in an
   * environment or the operation failed.
   */
  async changeStatus(equipment: Equipment, command: ChangeEquipmentStatusCommand): Promise<boolean> {
    if (equipment.environmentId === null) return false;
    const environmentId = equipment.environmentId;
    const updated = await this.save(async () => {
      await firstValueFrom(this.api.changeStatus(this.laboratoryId, environmentId, equipment.id, {
        status: command.status,
        reason: command.reason?.trim() || null,
      }));
      const reloaded = await firstValueFrom(this.api.getEquipmentById(this.laboratoryId, equipment.id));
      this.replace(reloaded);
      return reloaded;
    });
    return updated !== null;
  }

  /**
   * Loads the maintenance history of an equipment located in an environment (US50).
   *
   * @remarks
   * The history is cleared first. If the equipment is not located in an environment it stays empty.
   * A failure is exposed through `error`.
   *
   * @param equipment - The equipment whose maintenance history is loaded.
   */
  async loadMaintenanceHistory(equipment: Equipment): Promise<void> {
    this._maintenanceHistory.set([]);
    if (equipment.environmentId === null) return;
    try {
      this._maintenanceHistory.set(await firstValueFrom(
        this.api.getMaintenanceHistory(this.laboratoryId, equipment.environmentId, equipment.id)));
    } catch (error) {
      this._error.set(equipmentError(error));
    }
  }

  /**
   * Loads the environmental profile that monitors an IoT device located in an environment.
   *
   * @remarks
   * The profile is unknown (`undefined`) until the answer arrives, and stays so for equipment that is not an IoT device
   * or is not located. `null` means the device has no profile; a failure leaves it unknown and is exposed through
   * `error`, so a failed read never looks like a device without limits. An answer that arrives after a later load
   * started is discarded, so a slow response never shows the limits of another device or of a previous environment.
   *
   * @param equipment - The IoT device whose profile is loaded.
   */
  async loadMonitoringProfile(equipment: Equipment): Promise<void> {
    const generation = ++this.profileGeneration;
    this._monitoringProfile.set(undefined);
    this._monitoringProfileLoading.set(false);
    if (equipment.deviceType === null || equipment.environmentId === null) return;
    this._monitoringProfileLoading.set(true);
    try {
      const profile = await firstValueFrom(this.api.getMonitoringProfile(
        this.laboratoryId, equipment.environmentId, equipment.deviceType, equipment.id));
      if (generation === this.profileGeneration) this._monitoringProfile.set(profile);
    } catch (error) {
      if (generation === this.profileGeneration) this._error.set(equipmentError(error));
    } finally {
      if (generation === this.profileGeneration) this._monitoringProfileLoading.set(false);
    }
  }

  /**
   * Registers a maintenance performed on an equipment located in an environment (US49).
   *
   * @remarks
   * The description is trimmed. When the record is registered, it is added at the beginning of
   * the maintenance history.
   *
   * @param equipment - The equipment that received the maintenance; it must be located in an environment.
   * @param command - The data of the maintenance to register.
   * @returns `true` if the maintenance was registered; `false` if the equipment is not located in an
   * environment or the operation failed.
   */
  async registerMaintenance(equipment: Equipment, command: RegisterMaintenanceCommand): Promise<boolean> {
    if (equipment.environmentId === null) return false;
    const environmentId = equipment.environmentId;
    const record = await this.save(() => firstValueFrom(this.api.registerMaintenance(
      this.laboratoryId, environmentId, equipment.id, {
        ...command,
        description: command.description.trim(),
      })));
    if (record) this._maintenanceHistory.update((history) => [record, ...history]);
    return record !== null;
  }

  /**
   * Loads the BPM parameter limits of an equipment.
   *
   * @remarks
   * The limits of the previous equipment are cleared first, so they never show under this one while it loads.
   * The result is exposed through `bpmConfigs` and any failure through `error`.
   *
   * @param equipmentId - The identifier of the equipment.
   */
  loadBpmConfig(equipmentId: number): void {
    this._bpmConfigs.set([]);
    this.api.getBpmConfig(this.iam.requireLaboratoryId(), equipmentId).subscribe({
      next: (configs) => this._bpmConfigs.set(configs),
      error: (error: unknown) => this._error.set(equipmentError(error)),
    });
  }

  /**
   * Configures the limits of a BPM parameter of an equipment.
   *
   * @remarks
   * When the configuration is saved, the BPM configurations of the equipment are reloaded and
   * the success message `bpm-config.saved` is set. A failure is exposed through `error`.
   *
   * @param command - The BPM parameter configuration to apply.
   */
  configureBpm(command: ConfigureBpmCommand): void {
    this._saving.set(true);
    this._error.set(null);
    this.api.configureBpm(this.iam.requireLaboratoryId(), command).subscribe({
      next: () => {
        this.loadBpmConfig(command.equipmentId);
        this._successMsg.set('bpm-config.saved');
        this._saving.set(false);
      },
      error: (error: unknown) => {
        this._error.set(equipmentError(error));
        this._saving.set(false);
      },
    });
  }

  /**
   * Clears the error and success messages.
   */
  clearMessages(): void {
    this._error.set(null);
    this._successMsg.set(null);
  }

  /**
   * Reloads the equipment list of a laboratory.
   *
   * @remarks
   * If a newer load starts before this one finishes, the late response is discarded.
   *
   * @param labId - The identifier of the laboratory to load.
   */
  private async refresh(labId: number): Promise<void> {
    const generation = ++this.listGeneration;
    this._listLoading.set(true);
    this._error.set(null);
    try {
      const equipment = await firstValueFrom(this.api.getEquipment(labId));
      if (generation === this.listGeneration) this._equipmentList.set(equipment);
    } catch (error) {
      if (generation === this.listGeneration) this._error.set(equipmentError(error));
    } finally {
      if (generation === this.listGeneration) this._listLoading.set(false);
    }
  }

  /**
   * Runs a save operation while keeping the `saving` flag and the error up to date.
   *
   * @remarks
   * If another save is already in progress the operation is not run. Failures are
   * exposed through `error` instead of being thrown.
   *
   * @typeParam T - The type of the value returned by the operation.
   * @param operation - The save operation to run.
   * @returns The value returned by the operation, or `null` if it failed or was not run.
   */
  private async save<T>(operation: () => Promise<T>): Promise<T | null> {
    if (this._saving()) return null;
    this._saving.set(true);
    this._error.set(null);
    try {
      return await operation();
    } catch (error) {
      this._error.set(equipmentError(error));
      return null;
    } finally {
      this._saving.set(false);
    }
  }

  /**
   * Stores an equipment in the list and makes it the selected equipment.
   *
   * @remarks
   * If the equipment is already in the list it is replaced; otherwise it is added and the
   * list is sorted by name.
   *
   * @param equipment - The equipment to store.
   */
  private replace(equipment: Equipment): void {
    this._selectedEquipment.set(equipment);
    this._equipmentList.update((list) => list.some((item) => item.id === equipment.id)
      ? list.map((item) => (item.id === equipment.id ? equipment : item))
      : [...list, equipment].sort((a, b) => a.name.localeCompare(b.name)));
  }

  /**
   * The identifier of the laboratory of the current session.
   */
  private get laboratoryId(): number {
    return this.iam.requireLaboratoryId();
  }
}
