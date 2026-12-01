import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BaseApi } from '../../shared/infrastructure/base-api';

import { Equipment } from '../domain/model/equipment.entity';
import { BpmParameterConfig } from '../domain/model/bpm-parameter-config.entity';
import { MaintenanceRecord } from '../domain/model/maintenance-record.entity';
import { IotDeviceType } from '../domain/model/iot-device-type';
import { InstallationEnvironment } from '../domain/model/installation-environment.entity';
import { MonitoringProfile } from '../domain/model/monitoring-profile.entity';
import { MaintenanceTechnician } from '../domain/model/maintenance-technician.entity';
import { EdgeGatewayApiKey } from '../domain/model/edge-gateway-api-key';
import { EdgeGatewayCoverage } from '../domain/model/edge-gateway-coverage.entity';

import { EquipmentApiEndpoint } from './equipment-api-endpoint';
import { BpmConfigApiEndpoint } from './bpm-config-api-endpoint';
import { MaintenanceApiEndpoint } from './maintenance-api-endpoint';
import { InstallationEnvironmentApiEndpoint } from './installation-environment-api-endpoint';
import { MonitoringProfileApiEndpoint } from './monitoring-profile-api-endpoint';
import { MaintenanceTechnicianApiEndpoint } from './maintenance-technician-api-endpoint';
import { EdgeGatewayApiEndpoint } from './edge-gateway-api-endpoint';

import {
  ChangeEquipmentStatusRequest,
  RegisterEdgeGatewayRequest,
  RegisterEquipmentRequest,
  RegisterIotDeviceRequest,
} from './equipment.request';
import { ConfigureBpmRequest } from './bpm-config.request';
import { RegisterMaintenanceRequest } from './maintenance.request';

/**
 * Infrastructure facade of the Equipment bounded context.
 *
 * @remarks
 * Equipment, IoT devices and Edge Gateways belong to a laboratory; their location, status changes and
 * maintenance are registered under the environment where they are located.
 *
 * This service groups the equipment, Edge Gateway, BPM configuration and maintenance endpoints
 * behind a single entry point for the rest of the application.
 *
 * @example
 * ```typescript
 * const api = inject(EquipmentApi);
 *
 * api.getEquipment(10).subscribe((equipment) => {
 *   console.log(equipment.length);
 * });
 * ```
 */
@Injectable({ providedIn: 'root' })
export class EquipmentApi extends BaseApi {
  /** Endpoint for equipment and IoT devices. */
  private readonly _equipmentEndpoint: EquipmentApiEndpoint;

  /** Endpoint for the BPM parameter configurations. */
  private readonly _bpmEndpoint: BpmConfigApiEndpoint;

  /** Endpoint for the maintenance records. */
  private readonly _maintenanceEndpoint: MaintenanceApiEndpoint;

  /** Endpoint for the environments of Laboratory Management where equipment is installed. */
  private readonly _environmentEndpoint: InstallationEnvironmentApiEndpoint;

  /** Endpoint for the environmental profiles of Tracking that monitor the IoT devices. */
  private readonly _monitoringProfileEndpoint: MonitoringProfileApiEndpoint;

  /** Endpoint for the staff of Laboratory Management who perform maintenance. */
  private readonly _technicianEndpoint: MaintenanceTechnicianApiEndpoint;

  /** Endpoint for the Edge Gateways, their API key and their coverage of an environment. */
  private readonly _edgeGatewayEndpoint: EdgeGatewayApiEndpoint;

  /**
   * Creates the facade and its endpoints.
   *
   * @param http - The Angular HTTP client shared by all the endpoints.
   */
  constructor(http: HttpClient) {
    super();
    this._equipmentEndpoint = new EquipmentApiEndpoint(http);
    this._bpmEndpoint = new BpmConfigApiEndpoint(http);
    this._maintenanceEndpoint = new MaintenanceApiEndpoint(http);
    this._environmentEndpoint = new InstallationEnvironmentApiEndpoint(http);
    this._monitoringProfileEndpoint = new MonitoringProfileApiEndpoint(http);
    this._technicianEndpoint = new MaintenanceTechnicianApiEndpoint(http);
    this._edgeGatewayEndpoint = new EdgeGatewayApiEndpoint(http);
  }

  /**
   * Retrieves the environments of a laboratory where equipment can be installed.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @returns An observable that emits the environments of the laboratory.
   */
  getEnvironments(laboratoryId: number): Observable<InstallationEnvironment[]> {
    return this._environmentEndpoint.getEnvironments(laboratoryId);
  }

  /**
   * Retrieves the environmental profile that monitors an IoT device.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment where the device is located.
   * @param deviceType - The type of the device, which decides whose profile it follows.
   * @param deviceId - The identifier of the device.
   * @returns An observable that emits the profile, or `null` when it has not been configured yet.
   */
  getMonitoringProfile(
    laboratoryId: number,
    environmentId: number,
    deviceType: IotDeviceType,
    deviceId: number,
  ): Observable<MonitoringProfile | null> {
    return this._monitoringProfileEndpoint.getProfile(laboratoryId, environmentId, deviceType, deviceId);
  }

  /**
   * Retrieves the staff of a laboratory, to choose who performed a maintenance.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @returns An observable that emits the staff members of the laboratory.
   */
  getTechnicians(laboratoryId: number): Observable<MaintenanceTechnician[]> {
    return this._technicianEndpoint.getStaff(laboratoryId);
  }

  /**
   * Retrieves the equipment and IoT devices of a laboratory (TS32).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @returns An observable that emits the equipment of the laboratory.
   */
  getEquipment(laboratoryId: number): Observable<Equipment[]> {
    return this._equipmentEndpoint.getEquipmentByLab(laboratoryId);
  }

  /**
   * Retrieves the equipment, IoT devices and Edge Gateways located in an environment.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment.
   * @param iotOnly - Whether only the IoT devices are requested.
   * @returns An observable that emits the equipment located in the environment.
   */
  getEquipmentByEnvironment(laboratoryId: number, environmentId: number, iotOnly = false): Observable<Equipment[]> {
    return this._equipmentEndpoint.getEquipmentByEnvironment(laboratoryId, environmentId, iotOnly);
  }

  /**
   * Retrieves a single equipment of a laboratory.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param equipmentId - The identifier of the equipment.
   * @returns An observable that emits the equipment.
   */
  getEquipmentById(laboratoryId: number, equipmentId: number): Observable<Equipment> {
    return this._equipmentEndpoint.getEquipmentById(laboratoryId, equipmentId);
  }

  /**
   * Registers an equipment of the laboratory (TS31).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param request - The data of the equipment to register.
   * @returns An observable that emits the registered equipment.
   */
  registerEquipment(laboratoryId: number, request: RegisterEquipmentRequest): Observable<Equipment> {
    return this._equipmentEndpoint.registerEquipment(laboratoryId, request);
  }

  /**
   * Registers an environmental device or container monitor (TS37, TS39).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param deviceType - The kind of IoT device to register.
   * @param request - The data of the device to register.
   * @returns An observable that emits the registered device as an equipment.
   */
  registerDevice(laboratoryId: number, deviceType: IotDeviceType, request: RegisterIotDeviceRequest): Observable<Equipment> {
    return this._equipmentEndpoint.registerDevice(laboratoryId, deviceType, request);
  }

  /**
   * Registers an Edge Gateway of the laboratory.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param request - The data of the Edge Gateway to register.
   * @returns An observable that emits the registered Edge Gateway as an equipment.
   */
  registerEdgeGateway(laboratoryId: number, request: RegisterEdgeGatewayRequest): Observable<Equipment> {
    return this._edgeGatewayEndpoint.registerEdgeGateway(laboratoryId, request);
  }

  /**
   * Reads whether an Edge Gateway already has an API key.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param equipmentId - The equipment identifier of the Edge Gateway.
   * @returns An observable that emits `true` when a key was issued; otherwise `false`.
   */
  getEdgeGatewayApiKeyStatus(laboratoryId: number, equipmentId: number): Observable<boolean> {
    return this._edgeGatewayEndpoint.getApiKeyStatus(laboratoryId, equipmentId);
  }

  /**
   * Issues the API key of an Edge Gateway, which the cloud answers only once.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param equipmentId - The equipment identifier of the Edge Gateway.
   * @returns An observable that emits the identifier of the Edge Gateway and its API key.
   */
  issueEdgeGatewayApiKey(laboratoryId: number, equipmentId: number): Observable<EdgeGatewayApiKey> {
    return this._edgeGatewayEndpoint.issueApiKey(laboratoryId, equipmentId);
  }

  /**
   * Replaces the API key of an Edge Gateway; the cloud answers the new key only once.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param equipmentId - The equipment identifier of the Edge Gateway.
   * @returns An observable that emits the identifier of the Edge Gateway and its new API key.
   */
  rotateEdgeGatewayApiKey(laboratoryId: number, equipmentId: number): Observable<EdgeGatewayApiKey> {
    return this._edgeGatewayEndpoint.rotateApiKey(laboratoryId, equipmentId);
  }

  /**
   * Reads how the Edge Gateways of an environment cover its IoT devices.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment.
   * @returns An observable that emits the coverage of the environment.
   */
  getEdgeGatewayCoverage(laboratoryId: number, environmentId: number): Observable<EdgeGatewayCoverage> {
    return this._edgeGatewayEndpoint.getCoverage(laboratoryId, environmentId);
  }

  /**
   * Locates an equipment in an environment (TS33); IoT devices use their own resource (TS38, TS40).
   *
   * @remarks
   * When the equipment has a device type it is located through the resource of that device type;
   * otherwise it is located as a regular equipment, which is also how an Edge Gateway is located.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment where the equipment will be located.
   * @param equipment - The equipment (or IoT device) to locate.
   * @returns An observable that emits the equipment once located.
   */
  assignToEnvironment(laboratoryId: number, environmentId: number, equipment: Equipment): Observable<Equipment> {
    return equipment.deviceType
      ? this._equipmentEndpoint.assignDevice(laboratoryId, environmentId, equipment.deviceType, { deviceId: equipment.id })
      : this._equipmentEndpoint.assignEquipment(laboratoryId, environmentId, { equipmentId: equipment.id });
  }

  /**
   * Chooses the Edge Gateway of the environment that serves an IoT device, or leaves it without one (TS111).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment where the device is located.
   * @param deviceId - The identifier of the IoT device.
   * @param edgeGatewayId - The Edge Gateway that serves the device, or `null` to leave it without one.
   * @returns An observable that emits the device with its Edge Gateway.
   */
  chooseEdgeGateway(laboratoryId: number, environmentId: number, deviceId: number,
                    edgeGatewayId: number | null): Observable<Equipment> {
    return edgeGatewayId === null
      ? this._equipmentEndpoint.releaseEdgeGateway(laboratoryId, environmentId, deviceId)
      : this._equipmentEndpoint.assignEdgeGateway(laboratoryId, environmentId, deviceId, { edgeGatewayId });
  }

  /**
   * Registers a change of operational status (TS34).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment where the equipment is located.
   * @param equipmentId - The identifier of the equipment.
   * @param request - The new status and its reason.
   * @returns An observable that completes when the change is registered.
   */
  changeStatus(laboratoryId: number, environmentId: number, equipmentId: number,
               request: ChangeEquipmentStatusRequest): Observable<void> {
    return this._equipmentEndpoint.changeStatus(laboratoryId, environmentId, equipmentId, request);
  }

  /**
   * Retrieves the BPM parameter configurations of an equipment.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param equipmentId - The identifier of the equipment.
   * @returns An observable that emits the BPM parameter configurations of the equipment.
   */
  getBpmConfig(laboratoryId: number, equipmentId: number): Observable<BpmParameterConfig[]> {
    return this._bpmEndpoint.getConfigByEquipment(laboratoryId, equipmentId);
  }

  /**
   * Creates or replaces the range of a BPM parameter of an equipment.
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param request - The BPM configuration to apply.
   * @returns An observable that emits the resulting BPM parameter configuration.
   */
  configureBpm(laboratoryId: number, request: ConfigureBpmRequest): Observable<BpmParameterConfig> {
    return this._bpmEndpoint.configureBpm(laboratoryId, request);
  }

  /**
   * Retrieves the maintenance history of an equipment located in the environment (TS36).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment where the equipment is located.
   * @param equipmentId - The identifier of the equipment.
   * @returns An observable that emits the maintenance records of the equipment.
   */
  getMaintenanceHistory(laboratoryId: number, environmentId: number, equipmentId: number): Observable<MaintenanceRecord[]> {
    return this._maintenanceEndpoint.getMaintenanceHistory(laboratoryId, environmentId, equipmentId);
  }

  /**
   * Registers a maintenance performed on an equipment located in the environment (TS35).
   *
   * @param laboratoryId - The identifier of the laboratory.
   * @param environmentId - The identifier of the environment where the equipment is located.
   * @param equipmentId - The identifier of the equipment.
   * @param request - The data of the maintenance to register.
   * @returns An observable that emits the registered maintenance record.
   */
  registerMaintenance(laboratoryId: number, environmentId: number, equipmentId: number,
                      request: RegisterMaintenanceRequest): Observable<MaintenanceRecord> {
    return this._maintenanceEndpoint.registerMaintenance(laboratoryId, environmentId, equipmentId, request);
  }
}
