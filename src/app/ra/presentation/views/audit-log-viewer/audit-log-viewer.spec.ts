import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { RaStore } from '../../../application/ra.store';
import { AuditLogEntry } from '../../../domain/model/audit-log-entry.entity';
import { IamStore } from '../../../../iam/application/iam.store';
import { LaboratoryStore } from '../../../../laboratory/application/laboratory.store';
import { StaffMember } from '../../../../laboratory/domain/model/staff-member.entity';
import { ProfileStore } from '../../../../profile/application/profile.store';
import { calendarDate } from '../../utils/report-period';
import { AuditLogViewerComponent } from './audit-log-viewer';

describe('AuditLogViewerComponent', () => {
  const loadAuditLog = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-02T15:00:00Z'));
    loadAuditLog.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  function create() {
    TestBed.configureTestingModule({
      imports: [AuditLogViewerComponent],
      // The tabs of the page header are router links
      providers: [
        provideRouter([]), provideTranslateService(), provideHttpClient(), provideHttpClientTesting(),
        { provide: IamStore, useValue: {
          requireLaboratoryId: () => 7, currentUserId: signal(1), currentUsername: signal('qa@example.test'),
          canManageQuality: signal(true), isAuditor: signal(false),
        } },
        { provide: LaboratoryStore, useValue: {
          staffList: signal([new StaffMember({ id: 5, laboratoryId: 7, fullName: 'Ana Pérez', role: 'Operator', email: 'ana@example.test', active: true, accessRole: 'OPERATOR', userId: 30 })]),
          loadStaff: vi.fn(),
          staffPhoto: () => of(null),
        } },
        { provide: ProfileStore, useValue: { profile: signal(null), photoUrl: signal('blob:me'), ensureLoaded: vi.fn() } },
      ],
    });
    vi.spyOn(TestBed.inject(RaStore), 'loadAuditLog').mockImplementation(loadAuditLog);
    const fixture = TestBed.createComponent(AuditLogViewerComponent);
    fixture.detectChanges();
    loadAuditLog.mockClear();
    return fixture.componentInstance as unknown as {
      filters: { equipmentId: number | null; batchId: number | null; dateFrom: Date | null; dateTo: Date | null };
      periodProblem: string | null;
      filtersValid: boolean;
      isInvalidId(value: number | null): boolean;
      loadLogs(): void;
    };
  }

  it('searches with no filters and with valid ones', () => {
    const component = create();
    component.loadLogs();
    expect(loadAuditLog).toHaveBeenCalledWith(undefined);
    component.filters.equipmentId = 4;
    component.filters.dateFrom = calendarDate('2026-09-01');
    component.filters.dateTo = calendarDate('2026-10-02');
    expect(component.filtersValid).toBe(true);
    component.loadLogs();
    expect(loadAuditLog).toHaveBeenLastCalledWith(expect.objectContaining({ equipmentId: 4 }));
  });

  it.each([
    ['1900-01-01', '2026-10-02', 'minDate'],
    ['2026-09-01', '2026-10-03', 'futureDate'],
    ['2026-10-02', '2026-10-01', 'dateRange'],
  ])('does not search with the period %s to %s (%s)', (from, to, problem) => {
    const component = create();
    component.filters.dateFrom = calendarDate(from);
    component.filters.dateTo = calendarDate(to);
    expect(component.periodProblem).toBe(problem);
    component.loadLogs();
    expect(loadAuditLog).not.toHaveBeenCalled();
  });

  it.each([[0], [-3], [1.5]])('rejects the identifier %s', id => {
    const component = create();
    expect(component.isInvalidId(id)).toBe(true);
    component.filters.batchId = id;
    component.loadLogs();
    expect(loadAuditLog).not.toHaveBeenCalled();
  });

  it('accepts a positive whole identifier and an empty one', () => {
    const component = create();
    expect(component.isInvalidId(7)).toBe(false);
    expect(component.isInvalidId(null)).toBe(false);
  });

  it('lists the actions from the most recent and says who performed each one', () => {
    const entry = (id: number, performedBy: number, timestamp: string) =>
      new AuditLogEntry({ id, action: 'UPDATE', entityType: 'EQUIPMENT', entityId: 1, performedBy, timestamp, details: '' });
    create();
    const store = TestBed.inject(RaStore) as unknown as { _auditLogs: { set(value: AuditLogEntry[]): void } };
    store._auditLogs.set([
      entry(1, 1, '2026-09-08T13:30:00Z'),
      entry(2, 30, '2026-09-09T13:30:00Z'),
      entry(3, 99, '2026-09-07T13:30:00Z'),
    ]);
    const viewer = TestBed.createComponent(AuditLogViewerComponent).componentInstance as unknown as {
      rows(): { entry: AuditLogEntry; person: { name: string; staffId: number | null; photoUrl: string | null } | null }[];
    };
    const rows = viewer.rows();
    expect(rows.map((row) => row.entry.id)).toEqual([2, 1, 3]);
    expect(rows[0].person).toEqual({ name: 'Ana Pérez', staffId: 5, photoUrl: null });
    expect(rows[1].person).toEqual({ name: 'qa@example.test', staffId: null, photoUrl: 'blob:me' });
    expect(rows[2].person).toBeNull();
  });
});
