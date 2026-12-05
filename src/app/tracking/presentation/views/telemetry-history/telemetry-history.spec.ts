import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { TrackingStore } from '../../../application/tracking.store';
import { TelemetryHistory } from './telemetry-history';
import { IamStore } from '../../../../iam/application/iam.store';

describe('TelemetryHistory', () => {
  const loadHistory = vi.fn().mockResolvedValue(undefined);

  function create() {
    TestBed.configureTestingModule({
      imports: [TelemetryHistory],
      providers: [
        { provide: IamStore, useValue: { canManageQuality: () => true } },
        provideTranslateService(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } }, queryParamMap: { subscribe: () => ({ unsubscribe: () => undefined }) } } },
      ],
    });
    const store = TestBed.inject(TrackingStore);
    vi.spyOn(store, 'devices').mockReturnValue([{ id: 1 }] as never);
    vi.spyOn(store, 'loadHistory').mockImplementation(loadHistory);
    const fixture = TestBed.createComponent(TelemetryHistory);
    return fixture.componentInstance as unknown as {
      deviceId: number | null;
      from: string;
      to: string;
      periodError: () => boolean;
      search(): Promise<void>;
    };
  }

  beforeEach(() => loadHistory.mockClear());

  async function searchWith(from: string, to: string) {
    const component = create();
    component.deviceId = 1;
    component.from = from;
    component.to = to;
    await component.search();
    return component;
  }

  it('searches a valid period', async () => {
    const component = await searchWith('2026-09-20T08:00', '2026-10-01T08:00');
    expect(component.periodError()).toBe(false);
    expect(loadHistory).toHaveBeenCalled();
  });

  it.each([
    ['1900-01-01T00:00', '1900-01-05T00:00'],
    ['2019-12-31T23:00', '2020-01-02T00:00'],
    ['2026-10-02T00:00', '2026-10-01T00:00'],
    ['2026-01-01T00:00', '2026-03-01T00:00'],
  ])('rejects the period %s to %s', async (from, to) => {
    const component = await searchWith(from, to);
    expect(component.periodError()).toBe(true);
    expect(loadHistory).not.toHaveBeenCalled();
  });

  const history = (deviceType: string) => ({
    device: { deviceType },
    measurements: [
      { id: 1, measuredAt: '2026-10-05T10:10:00Z' },
      { id: 2, measuredAt: '2026-10-05T10:20:00Z' },
      { id: 3, measuredAt: '2026-10-05T10:15:00Z' },
    ],
    actuationEvents: [
      { id: 7, occurredAt: '2026-10-05T09:00:00Z' },
      { id: 8, occurredAt: '2026-10-05T11:00:00Z' },
    ],
  });

  type RecordsPage = {
    readings(): { id: number }[];
    events(): { id: number }[];
    recordView: { set(value: 'readings' | 'actions'): void };
    shownRecords(): string;
  };

  it('lists readings and automatic actions from the most recent, switching between them', () => {
    const page = create() as unknown as RecordsPage;
    vi.spyOn(TestBed.inject(TrackingStore), 'history').mockReturnValue(history('CONTAINER_MONITOR') as never);
    expect(page.readings().map((reading) => reading.id)).toEqual([2, 3, 1]);
    expect(page.events().map((event) => event.id)).toEqual([8, 7]);
    expect(page.shownRecords()).toBe('readings');
    page.recordView.set('actions');
    expect(page.shownRecords()).toBe('actions');
  });

  it('shows only the readings of a device without automatic actions', () => {
    const page = create() as unknown as RecordsPage;
    vi.spyOn(TestBed.inject(TrackingStore), 'history').mockReturnValue(history('ENVIRONMENTAL_DEVICE') as never);
    page.recordView.set('actions');
    expect(page.shownRecords()).toBe('readings');
  });
});
