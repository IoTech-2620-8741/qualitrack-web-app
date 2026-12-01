import { Component, OnInit, inject, ChangeDetectionStrategy, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslatePipe } from '@ngx-translate/core';

import { EquipmentStore } from '../../../application/equipment.store';
import { IOT_DEVICE_TYPES, IotDeviceType } from '../../../domain/model/iot-device-type';
import { MAX_DEVICES_PER_EDGE_GATEWAY } from '../../../domain/model/edge-gateway-coverage.entity';
import { codeValidator } from '../../../../shared/presentation/validators/code.validator';
import { notBlankValidator } from '../../../../shared/presentation/validators/not-blank.validator';

/** Firmware version such as 1.2, v1.2.3 or 2.0.1-beta.1. */
/** A MAC address: six pairs of hexadecimal digits separated by the same `:` or `-`. */
export const MAC_ADDRESS = /^[0-9A-Fa-f]{2}([:-])(?:[0-9A-Fa-f]{2}\1){4}[0-9A-Fa-f]{2}$/;

/**
 * The MAC address or the serial number of a device: a well-formed MAC address, or a serial number made of letters,
 * digits, `.`, `_`, `/` and `-`. Anything that looks like a MAC address (a `:`, or six pairs separated by `.` or `-`)
 * must be a valid one, so `20.7B.30.33.Z5.99` is refused.
 *
 * @param control - The control with the MAC address or serial number.
 * @returns `{ mac: true }` for a malformed MAC address, `{ code: true }` for a malformed serial number, or `null`.
 */
export function deviceSerialValidator(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '').trim();
  if (!value || MAC_ADDRESS.test(value)) return null;
  if (value.includes(':') || /^[0-9A-Za-z]{2}([.-][0-9A-Za-z]{2}){5}$/.test(value)) return { mac: true };
  return codeValidator(control);
}

export const FIRMWARE_VERSION = /^v?\d+(\.\d+){1,3}([-+][0-9A-Za-z.-]+)?$/;

/**
 * Registers an ESP32 environmental device or container monitor and, optionally, the environment
 * where it is installed (US51-US54) and the Edge Gateway of that environment that serves it (US114).
 */
@Component({
  selector: 'app-device-form',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatSelectModule,
    MatIconModule,
    MatCardModule,
    MatProgressSpinnerModule,
    RouterModule,
    TranslatePipe,
  ],
  templateUrl: './device-form.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './device-form.css',
})
export class DeviceForm implements OnInit {
  private readonly fb = inject(FormBuilder);

  private readonly router = inject(Router);

  private readonly destroyRef = inject(DestroyRef);

  protected readonly store = inject(EquipmentStore);

  protected readonly deviceTypes = IOT_DEVICE_TYPES;

  protected readonly maxDevicesPerGateway = MAX_DEVICES_PER_EDGE_GATEWAY;

  protected readonly form = this.fb.group({
    deviceType: this.fb.nonNullable.control<IotDeviceType>(
      'ENVIRONMENTAL_DEVICE',
      Validators.required,
    ),
    name: this.fb.nonNullable.control('', [
      Validators.required,
      notBlankValidator,
      Validators.minLength(3),
      Validators.maxLength(150),
    ]),
    sensorExternalId: this.fb.nonNullable.control('', [
      Validators.required,
      notBlankValidator,
      codeValidator,
      Validators.maxLength(50),
    ]),
    serialNumber: this.fb.nonNullable.control('', [
      Validators.required,
      notBlankValidator,
      deviceSerialValidator,
      Validators.maxLength(50),
    ]),
    model: this.fb.nonNullable.control('ESP32', [
      Validators.required,
      notBlankValidator,
      Validators.maxLength(100),
    ]),
    firmwareVersion: this.fb.control<string | null>(null, [
      Validators.pattern(FIRMWARE_VERSION),
      Validators.maxLength(50),
    ]),
    environmentId: this.fb.control<number | null>(null),
    edgeGatewayId: this.fb.control<number | null>(null),
  });

  constructor() {
    this.store.clearMessages();
    // The Edge Gateway belongs to the environment: another environment starts without one, or with its only
    // Edge Gateway that has room.
    this.form.controls.environmentId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((environmentId) => {
        const withRoom = this.store.edgeGatewaysIn(environmentId).filter((gateway) => !this.isFull(gateway.id));
        this.form.controls.edgeGatewayId.setValue(withRoom.length === 1 ? withRoom[0].id : null);
      });
  }

  ngOnInit(): void {
    void this.store.loadEnvironments();
    this.store.loadEquipment();
  }

  /** An environment keeps a single environmental device (US52). */
  protected isOccupied(environmentId: number): boolean {
    return (
      this.form.controls.deviceType.value === 'ENVIRONMENTAL_DEVICE' &&
      this.store
        .iotDevices()
        .some(
          (device) =>
            device.deviceType === 'ENVIRONMENTAL_DEVICE' && device.environmentId === environmentId,
        )
    );
  }

  /** An Edge Gateway takes no more devices once it serves `MAX_DEVICES_PER_EDGE_GATEWAY` (US114). */
  protected isFull(gatewayId: number): boolean {
    return this.store.edgeGatewayLoad(gatewayId) >= MAX_DEVICES_PER_EDGE_GATEWAY;
  }

  protected async onSave(): Promise<void> {
    // The button stays usable; pressing it with something missing points at what is missing
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { environmentId, edgeGatewayId, ...command } = this.form.getRawValue();
    const device = await this.store.registerDevice(command, environmentId, environmentId === null ? null : edgeGatewayId);
    if (!device) return;
    // A device whose association or Edge Gateway failed is still registered: its detail explains why and lets it
    // be located or served again.
    const locationError =
      (environmentId !== null && device.environmentId === null)
      || (environmentId !== null && edgeGatewayId !== null && device.edgeGatewayId !== edgeGatewayId)
        ? this.store.error()
        : null;
    await this.router.navigate(['/equipments', device.id], {
      state: { locationError },
    });
  }
}
