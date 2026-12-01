import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { EquipmentStore } from '../../../application/equipment.store';
import { Equipment } from '../../../domain/model/equipment.entity';
import { DeviceForm } from './device-form';

describe('DeviceForm', () => {
  function create() {
    TestBed.configureTestingModule({
      imports: [DeviceForm],
      providers: [provideTranslateService(), provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    vi.spyOn(TestBed.inject(EquipmentStore), 'loadEquipment').mockImplementation(() => undefined as never);
    vi.spyOn(TestBed.inject(EquipmentStore), 'loadEnvironments').mockResolvedValue(undefined as never);
    const fixture = TestBed.createComponent(DeviceForm);
    fixture.detectChanges();
    component = fixture.componentInstance as unknown as Testable;
    return component.form;
  }

  type Testable = { form: import('@angular/forms').FormGroup; onSave(): Promise<void> };
  let component: Testable;

  function save(): Promise<void> {
    return component.onSave();
  }

  const valid = {
    deviceType: 'ENVIRONMENTAL_DEVICE',
    name: 'Sensor cámara fría',
    sensorExternalId: 'ESP32-A1',
    serialNumber: 'SN-0001',
    model: 'ESP32',
    firmwareVersion: '1.2.3',
    environmentId: null,
    edgeGatewayId: null,
  };

  function gateway(id: number): Equipment {
    return new Equipment({
      id, labId: 1, environmentId: 5, name: `Edge Gateway ${id}`, type: 'EDGE_GATEWAY', model: 'Raspberry Pi 4',
      serialNumber: `RPI-${id}`, status: 'OPERATIONAL', deviceType: null, sensorExternalId: `EDGE-${id}`,
      firmwareVersion: null, createdAt: '',
    });
  }

  it.each([
    ['its only Edge Gateway with room', [30], 0, 30],
    ['no Edge Gateway when it has several', [30, 31], 0, null],
    ['no Edge Gateway when its only one is full', [30], 15, null],
  ])('starts a chosen environment on %s', (_case, gateways, load, expected) => {
    const form = create();
    const store = TestBed.inject(EquipmentStore);
    vi.spyOn(store, 'edgeGatewaysIn').mockReturnValue((gateways as number[]).map(gateway));
    vi.spyOn(store, 'edgeGatewayLoad').mockReturnValue(load as number);

    form.get('environmentId')?.setValue(5);

    expect(form.get('edgeGatewayId')?.value).toBe(expected);
  });

  it('registers the device with the Edge Gateway chosen for its environment', async () => {
    const form = create();
    const store = TestBed.inject(EquipmentStore);
    vi.spyOn(store, 'edgeGatewaysIn').mockReturnValue([gateway(30), gateway(31)]);
    vi.spyOn(store, 'edgeGatewayLoad').mockReturnValue(0);
    const registered = new Equipment({
      ...gateway(9), type: 'ENVIRONMENTAL_DEVICE', deviceType: 'ENVIRONMENTAL_DEVICE', edgeGatewayId: 31,
    });
    const register = vi.spyOn(store, 'registerDevice').mockResolvedValue(registered);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    form.setValue({ ...valid, environmentId: 5, edgeGatewayId: 31 });
    await save();

    const { environmentId: _environment, edgeGatewayId: _gateway, ...command } = valid;
    expect(register).toHaveBeenCalledWith(command, 5, 31);
    expect(navigate).toHaveBeenCalledWith(['/equipments', 9], { state: { locationError: null } });
  });

  it('accepts valid data, with the firmware optional', () => {
    const form = create();
    form.setValue(valid);
    expect(form.valid).toBe(true);
    form.setValue({ ...valid, firmwareVersion: null });
    expect(form.valid).toBe(true);
  });

  it.each([
    ['name', '   ', 'notBlank'],
    ['sensorExternalId', '   ', 'notBlank'],
    ['sensorExternalId', 'ESP 32', 'code'],
    ['serialNumber', 'SN#1', 'code'],
    ['model', '   ', 'notBlank'],
    ['firmwareVersion', 'abc', 'pattern'],
    ['firmwareVersion', '1', 'pattern'],
    ['firmwareVersion', '1.2.3.4.5', 'pattern'],
  ])('rejects %s = %j with %s', (field, value, error) => {
    const form = create();
    form.setValue({ ...valid, [field]: value });
    expect(form.get(field)?.hasError(error)).toBe(true);
  });

  it.each(['1.2', 'v1.2.3', '2.0.1-beta.1', '1.0.0+build5'])('accepts the firmware %s', version => {
    const form = create();
    form.setValue({ ...valid, firmwareVersion: version });
    expect(form.get('firmwareVersion')?.valid).toBe(true);
  });

  it.each(['24:6F:28:AA:10:01', '24-6f-28-aa-10-01', 'SN-0001', '246F28AA1001', 'ESP32/A.1'])(
    'accepts the MAC address or serial number %s',
    (serial) => {
      const form = create();
      form.setValue({ ...valid, serialNumber: serial });
      expect(form.get('serialNumber')?.valid).toBe(true);
    },
  );

  it.each(['20.7B.30.33.Z5.99', '24:6F:28:AA:10', '24:6F-28:AA:10:01', 'GG:6F:28:AA:10:01', '24-6F-28-AA-10-ZZ'])(
    'rejects the malformed MAC address %s',
    (serial) => {
      const form = create();
      form.setValue({ ...valid, serialNumber: serial });
      expect(form.get('serialNumber')?.hasError('mac')).toBe(true);
    },
  );
});
