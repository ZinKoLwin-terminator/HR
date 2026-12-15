import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import {
  AttendanceAdjustment,
  AttendanceListItem,
  OvertimeRecord,
} from '../../core/models/attendance.models';
import {
  AttendanceAdjustmentDataService,
  AttendanceOverviewDataService,
  AttendanceRecordDataService,
  HolidayDataService,
  OvertimeDataService,
  ShiftAssignmentDataService,
  ShiftDataService,
  ShiftLookupDataService,
  WorkScheduleDataService,
} from '../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { HrmsValidators } from '../../shared/validators/hrms-validators';
import { FormControl, FormGroup } from '@angular/forms';
import { groupScheduleRows, mondayOf } from './work-schedules/work-schedules.component';

async function expectError(promise: Promise<unknown>, code: AppError['code']): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect((error as AppError).code).toBe(code);
    return error as AppError;
  }
  throw new Error(`Expected ${code}`);
}

describe('attendance data', () => {
  let records: AttendanceRecordDataService;
  let adjustments: AttendanceAdjustmentDataService;
  let overtime: OvertimeDataService;
  let shifts: ShiftDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    records = TestBed.inject(AttendanceRecordDataService);
    adjustments = TestBed.inject(AttendanceAdjustmentDataService);
    overtime = TestBed.inject(OvertimeDataService);
    shifts = TestBed.inject(ShiftDataService);
  });

  const query = async (filters: object, pageSize = 500, search = '') =>
    (
      await firstValueFrom(
        records.query({
          pageIndex: 0,
          pageSize,
          search,
          filters,
          sort: { active: 'date', direction: 'desc' },
        }),
      )
    ).items as AttendanceListItem[];

  describe('records list', () => {
    it('joins employee, department, branch and shift names', async () => {
      const [first] = await query({ employeeId: 3 }, 5);
      expect(first).toMatchObject({
        employeeCode: 'EMP003',
        employeeName: 'Kyaw Zin Htet',
        departmentName: 'Engineering',
        branchName: 'Yangon Head Office',
        shiftName: 'General Shift',
      });
    });

    it('filters by status, department, branch and date range', async () => {
      const late = await query({ status: 'Late' });
      expect(late.length).toBeGreaterThan(0);
      expect(late.every((r) => r.status === 'Late')).toBe(true);

      const engineering = await query({ departmentId: 4 }, 100);
      expect(engineering.every((r) => r.departmentName === 'Engineering')).toBe(true);

      const warehouse = await query({ branchId: 4 }, 100);
      expect(warehouse.every((r) => r.branchId === 4)).toBe(true);

      const from = addDays(todayIso(), -6);
      const week = await query({ dateFrom: from, dateTo: addDays(todayIso(), -3) });
      expect(week.every((r) => r.date >= from && r.date <= addDays(todayIso(), -3))).toBe(true);
      expect(new Set(week.map((r) => r.date)).size).toBe(4);
    });

    it('supports exception filters and search by name or code', async () => {
      expect((await query({ lateOnly: true })).every((r) => r.lateMinutes > 0)).toBe(true);
      expect((await query({ earlyOnly: true })).every((r) => r.earlyLeaveMinutes > 0)).toBe(true);
      expect((await query({ overtimeOnly: true })).every((r) => r.overtimeMinutes > 0)).toBe(true);

      const byName = await query({}, 100, 'daniel carter');
      expect(byName.length).toBeGreaterThan(0);
      expect(byName.every((r) => r.employeeCode === 'EMP005')).toBe(true);
      expect((await query({}, 100, 'emp005')).every((r) => r.employeeCode === 'EMP005')).toBe(true);
    });

    it("fills the shift's start, end and grace on each row", async () => {
      const all = await firstValueFrom(shifts.getAll());
      const rows = await query({ employeeId: 3 }, 20);
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        const shift = all.find((s) => s.id === row.shiftId);
        expect(row.shiftStart).toBe(shift?.startTime ?? null);
        expect(row.shiftEnd).toBe(shift?.endTime ?? null);
        expect(row.graceMinutes).toBe(shift?.graceMinutes ?? 0);
      }
    });

    it('filters by minimum late / early minutes and leaves out days off', async () => {
      const late30 = await query({ lateOnly: true, minLateMinutes: 30 });
      expect(late30.length).toBeGreaterThan(0);
      expect(late30.every((r) => r.lateMinutes >= 30)).toBe(true);
      expect(late30.length).toBeLessThan((await query({ lateOnly: true })).length);
      const early15 = await query({ earlyOnly: true, minEarlyMinutes: 15 });
      expect(early15.every((r) => r.earlyLeaveMinutes >= 15)).toBe(true);

      const all = await query({}, 100_000);
      expect(all.some((r) => r.status === 'Weekend')).toBe(true);
      const working = await query({ workingDaysOnly: true }, 100_000);
      expect(working.some((r) => r.status === 'Weekend' || r.status === 'Holiday')).toBe(false);
      expect(working.length).toBe(
        all.filter((r) => r.status !== 'Weekend' && r.status !== 'Holiday').length,
      );
    });

    it('keeps a source per time and filters by either of them', async () => {
      const all = await query({}, 100_000);
      // Generated punches: a source for each time there is, none for a time that is missing.
      expect(all.every((r) => (r.checkIn === null) === (r.checkInSource === null))).toBe(true);
      expect(all.every((r) => (r.checkOut === null) === (r.checkOutSource === null))).toBe(true);
      expect(all.some((r) => r.checkInSource === 'Fingerprint')).toBe(true);
      // Some check-outs came another way than their check-in.
      expect(all.some((r) => r.checkOutSource && r.checkOutSource !== r.checkInSource)).toBe(true);

      const mobile = await query({ source: 'Mobile' }, 100_000);
      expect(mobile.length).toBeGreaterThan(0);
      expect(mobile.length).toBe(
        all.filter((r) => r.checkInSource === 'Mobile' || r.checkOutSource === 'Mobile').length,
      );
    });

    it('summarises counts with the search and scope filters, ignoring status and exceptions', async () => {
      const dateFrom = addDays(todayIso(), -13);
      const dateTo = todayIso();
      const scope = { dateFrom, dateTo, departmentId: 4, workingDaysOnly: true };
      const rows = await query(scope, 5000);
      const summary = await firstValueFrom(
        records.summarize({
          search: '',
          filters: { ...scope, status: 'Absent', lateOnly: true, minLateMinutes: 60 },
        }),
      );
      expect(summary.total).toBe(rows.length);
      expect(summary.statusCounts.reduce((sum, c) => sum + c.count, 0)).toBe(rows.length);
      expect(summary.statusCounts.every((c) => c.count > 0)).toBe(true);
      expect(summary.statusCounts.some((c) => c.status === 'Weekend')).toBe(false);
      const late = rows.filter((r) => r.lateMinutes > 0);
      expect(summary.late).toBe(late.length);
      expect(summary.latePeople).toBe(new Set(late.map((r) => r.employeeId)).size);
      const early = rows.filter((r) => r.earlyLeaveMinutes > 0);
      expect(summary.early).toBe(early.length);
      expect(summary.earlyPeople).toBe(new Set(early.map((r) => r.employeeId)).size);

      const searched = await firstValueFrom(
        records.summarize({ search: 'emp003', filters: { dateFrom, dateTo } }),
      );
      expect(searched.total).toBe((await query({ dateFrom, dateTo }, 5000, 'emp003')).length);
      expect(searched.latePeople).toBeLessThanOrEqual(1);
    });
  });

  describe('check-in / check-out', () => {
    // A fixed historic Monday where no generated record exists.
    const DATE = '2026-01-05';

    it('checks in (late), then out, and applies the shift rules', async () => {
      const inRecord = await firstValueFrom(
        records.punch({ employeeId: 2, date: DATE, time: '09:30', kind: 'in' }),
      );
      expect(inRecord).toMatchObject({
        checkIn: '09:30',
        status: 'Late',
        lateMinutes: 30,
        checkInSource: 'Web',
        checkOutSource: null,
      });

      const outRecord = await firstValueFrom(
        records.punch({ employeeId: 2, date: DATE, time: '18:10', kind: 'out' }),
      );
      expect(outRecord).toMatchObject({
        checkOut: '18:10',
        checkInSource: 'Web',
        checkOutSource: 'Web',
        workedMinutes: 8 * 60 + 40 - 60, // 09:30–18:10 minus the 60 minute break
        status: 'Late',
      });
      expect(outRecord.overtimeMinutes).toBe(0);
    });

    it('rejects duplicate, out-of-order and invalid punches', async () => {
      await expectError(
        firstValueFrom(records.punch({ employeeId: 2, date: DATE, time: '17:00', kind: 'out' })),
        'Conflict',
      );
      await firstValueFrom(records.punch({ employeeId: 2, date: DATE, time: '09:00', kind: 'in' }));
      await expectError(
        firstValueFrom(records.punch({ employeeId: 2, date: DATE, time: '09:05', kind: 'in' })),
        'Conflict',
      );
      await expectError(
        firstValueFrom(records.punch({ employeeId: 2, date: DATE, time: '08:00', kind: 'out' })),
        'Validation',
      );
      await firstValueFrom(
        records.punch({ employeeId: 2, date: DATE, time: '18:00', kind: 'out' }),
      );
      await expectError(
        firstValueFrom(records.punch({ employeeId: 2, date: DATE, time: '18:30', kind: 'out' })),
        'Conflict',
      );
      await expectError(
        firstValueFrom(records.punch({ employeeId: 999, date: DATE, time: '09:00', kind: 'in' })),
        'NotFound',
      );
    });

    it('blocks punching on approved leave and keeps weekend work as Present', async () => {
      const onLeave = (await query({ status: 'On Leave' }, 5))[0];
      await expectError(
        firstValueFrom(
          records.punch({
            employeeId: onLeave.employeeId,
            date: onLeave.date,
            time: '09:00',
            kind: 'in',
          }),
        ),
        'Conflict',
      );

      const weekend = (await query({ status: 'Weekend', employeeId: 2 }, 1))[0];
      const worked = await firstValueFrom(
        records.punch({ employeeId: 2, date: weekend.date, time: '10:00', kind: 'in' }),
      );
      expect(worked.status).toBe('Present');
      expect(worked.remarks).toContain('weekend');
    });

    it('uses the holiday calendar and the shift days when the day has no record yet, as the API does', async () => {
      // A holiday added today on a working Tuesday: arriving at 11:59 is not late.
      await firstValueFrom(
        TestBed.inject(HolidayDataService).create({
          date: '2026-01-06',
          name: 'Test Holiday',
          type: 'Company',
          companyId: null,
        }),
      );
      const holiday = await firstValueFrom(
        records.punch({ employeeId: 2, date: '2026-01-06', time: '11:59', kind: 'in' }),
      );
      expect(holiday).toMatchObject({
        status: 'Present',
        lateMinutes: 0,
        remarks: 'Worked on a holiday',
      });

      // Saturday is not a day of the General Shift (Monday–Friday).
      const saturday = await firstValueFrom(
        records.punch({ employeeId: 2, date: '2026-01-10', time: '11:00', kind: 'in' }),
      );
      expect(saturday).toMatchObject({
        status: 'Present',
        lateMinutes: 0,
        remarks: 'Worked on a weekend',
      });

      // The same arrival on an ordinary working day is late.
      const workday = await firstValueFrom(
        records.punch({ employeeId: 2, date: '2026-01-07', time: '11:59', kind: 'in' }),
      );
      expect(workday).toMatchObject({ status: 'Late', lateMinutes: 179 });
    });
  });

  describe('adjustments', () => {
    const request = async (overrides: Partial<AttendanceAdjustment> = {}) => {
      const target = (await query({ employeeId: 2 }, 5)).find(
        (r) => r.status === 'Present' || r.status === 'Late',
      )!;
      return {
        target,
        model: {
          employeeId: 2,
          date: target.date,
          recordId: null,
          currentCheckIn: null,
          currentCheckOut: null,
          requestedCheckIn: '08:45',
          requestedCheckOut: '18:30',
          requestedStatus: null,
          reason: 'Biometric error',
          status: 'Pending' as const,
          requestedOn: '',
          decidedBy: null,
          decidedOn: null,
          remarks: '',
          ...overrides,
        },
      };
    };

    it('seeds pending, approved and rejected requests', async () => {
      const all = await firstValueFrom(adjustments.getAll());
      expect(all.length).toBeGreaterThanOrEqual(8);
      for (const status of ['Pending', 'Approved', 'Rejected']) {
        expect(all.some((a) => a.status === status)).toBe(true);
      }
      // Seeded approvals are already reflected in the attendance records.
      const approved = all.find((a) => a.status === 'Approved' && a.requestedCheckIn)!;
      const record = (await query({ employeeId: approved.employeeId }, 200)).find(
        (r) => r.id === approved.recordId,
      )!;
      expect(record.checkInSource).toBe('Manual');
      expect(record.isAdjusted).toBe(true);
      expect(record.checkIn).toBe(approved.requestedCheckIn);
    });

    it('creates a pending request that snapshots the current record and applies it on approval', async () => {
      const { target, model } = await request();
      const created = await firstValueFrom(adjustments.create(model));
      expect(created).toMatchObject({
        status: 'Pending',
        recordId: target.id,
        currentCheckIn: target.checkIn,
        currentCheckOut: target.checkOut,
      });

      const decided = await firstValueFrom(adjustments.decide(created.id, 'Approved', 'OK'));
      expect(decided).toMatchObject({
        status: 'Approved',
        decidedBy: 'Su Myat Noe',
        remarks: 'OK',
      });

      const updated = (await query({ employeeId: 2 }, 10)).find((r) => r.id === target.id)!;
      expect(updated).toMatchObject({
        checkIn: '08:45',
        checkOut: '18:30',
        checkInSource: 'Manual',
        checkOutSource: 'Manual',
        isAdjusted: true,
        status: 'Present',
      });
      expect(updated.remarks).toContain('Adjusted');
      expect(updated.overtimeMinutes).toBe(0);

      await expectError(firstValueFrom(adjustments.decide(created.id, 'Rejected', '')), 'Conflict');
      await expectError(firstValueFrom(adjustments.delete(created.id)), 'Conflict');
      await expectError(
        firstValueFrom(adjustments.update(created.id, { reason: 'changed' })),
        'Conflict',
      );
    });

    it('leaves the record unchanged when rejected', async () => {
      const { target, model } = await request({ requestedCheckIn: '07:00' });
      const created = await firstValueFrom(adjustments.create(model));
      await firstValueFrom(adjustments.decide(created.id, 'Rejected', 'No evidence'));
      const same = (await query({ employeeId: 2 }, 10)).find((r) => r.id === target.id)!;
      expect(same.checkIn).toBe(target.checkIn);
    });

    it('validates the request', async () => {
      const { model } = await request();
      // A day without a record needs both times; a day before joining is refused.
      const missingRecord = await expectError(
        firstValueFrom(
          adjustments.create({ ...model, date: '2020-01-01', requestedCheckOut: null }),
        ),
        'Validation',
      );
      expect(missingRecord.fieldErrors?.['requestedCheckOut']).toBeTruthy();
      const beforeJoining = await expectError(
        firstValueFrom(adjustments.create({ ...model, date: '2010-01-01' })),
        'Validation',
      );
      expect(beforeJoining.fieldErrors?.['date']).toBe(
        'Choose a date within the employment period.',
      );
      await expectError(
        firstValueFrom(
          adjustments.create({ ...model, requestedCheckIn: null, requestedCheckOut: null }),
        ),
        'Validation',
      );
      await expectError(
        firstValueFrom(
          adjustments.create({ ...model, requestedCheckIn: '18:00', requestedCheckOut: '09:00' }),
        ),
        'Validation',
      );
      await expectError(
        firstValueFrom(adjustments.create({ ...model, date: addDays(todayIso(), 2) })),
        'Validation',
      );

      await firstValueFrom(adjustments.create(model));
      const duplicate = await expectError(firstValueFrom(adjustments.create(model)), 'Validation');
      expect(duplicate.message).toContain('pending request already exists');
    });

    it('lets a pending request be edited and deleted', async () => {
      const { model } = await request();
      const created = await firstValueFrom(adjustments.create(model));
      const edited = await firstValueFrom(
        adjustments.update(created.id, { reason: 'Updated reason' }),
      );
      expect(edited.reason).toBe('Updated reason');
      await firstValueFrom(adjustments.delete(created.id));
      await expectError(firstValueFrom(adjustments.getById(created.id)), 'NotFound');
    });
  });

  describe('overtime', () => {
    const entry = (overrides: Partial<OvertimeRecord> = {}): Omit<OvertimeRecord, 'id'> => ({
      employeeId: 2,
      date: '2026-01-05',
      startTime: '18:00',
      endTime: '20:30',
      minutes: 0,
      reason: 'Month-end',
      status: 'Pending',
      requestedOn: '',
      decidedBy: null,
      decidedOn: null,
      remarks: '',
      ...overrides,
    });

    it('derives minutes, starts pending and can be approved once', async () => {
      const created = await firstValueFrom(overtime.create(entry()));
      expect(created).toMatchObject({ minutes: 150, status: 'Pending' });
      const approved = await firstValueFrom(overtime.decide(created.id, 'Approved', ''));
      expect(approved).toMatchObject({
        status: 'Approved',
        decidedBy: 'Su Myat Noe',
        remarks: 'Approved.',
      });
      await expectError(firstValueFrom(overtime.decide(created.id, 'Rejected', '')), 'Conflict');
      await expectError(firstValueFrom(overtime.delete(created.id)), 'Conflict');
    });

    it('validates duration, date and duplicates', async () => {
      await expectError(firstValueFrom(overtime.create(entry({ endTime: '18:05' }))), 'Validation');
      await expectError(
        firstValueFrom(overtime.create(entry({ startTime: '06:00', endTime: '20:00' }))),
        'Validation',
      );
      await expectError(
        firstValueFrom(overtime.create(entry({ date: addDays(todayIso(), 1) }))),
        'Validation',
      );
      await firstValueFrom(overtime.create(entry()));
      await expectError(firstValueFrom(overtime.create(entry())), 'Validation');
    });

    it('seeds a mix of statuses from real overtime records', async () => {
      const all = await firstValueFrom(overtime.getAll());
      expect(all.length).toBeGreaterThan(20);
      expect(all.every((o) => o.minutes >= 60)).toBe(true);
      for (const status of ['Pending', 'Approved', 'Rejected']) {
        expect(all.some((o) => o.status === status)).toBe(true);
      }
    });
  });

  describe('shifts', () => {
    const newShift = {
      code: 'EVE',
      name: 'Evening',
      startTime: '12:00',
      endTime: '20:00',
      breakMinutes: 30,
      graceMinutes: 10,
      workDays: [1, 2, 3],
      isNightShift: false,
      color: '#123456',
      status: 'Active' as const,
    };

    it('validates times, working days and unique codes', async () => {
      const times = await expectError(
        firstValueFrom(shifts.create({ ...newShift, endTime: '11:00' })),
        'Validation',
      );
      expect(times.fieldErrors?.['endTime']).toBeTruthy();
      await firstValueFrom(
        shifts.create({
          ...newShift,
          code: 'NIGHT2',
          startTime: '22:00',
          endTime: '06:00',
          isNightShift: true,
        }),
      );
      await expectError(firstValueFrom(shifts.create({ ...newShift, workDays: [] })), 'Validation');
      await expectError(firstValueFrom(shifts.create({ ...newShift, code: 'GEN' })), 'Validation');
    });

    it('protects shifts that are assigned to employees', async () => {
      const error = await expectError(firstValueFrom(shifts.delete(1)), 'Conflict');
      expect(error.message).toMatch(/assigned employee\(s\)/);
      const created = await firstValueFrom(shifts.create(newShift));
      await firstValueFrom(shifts.delete(created.id));
    });

    it('reflects shift assignment on employees', async () => {
      const employees = TestBed.inject(EmployeeDataService);
      await firstValueFrom(employees.update(2, { shiftId: 2 }));
      const list = await firstValueFrom(
        employees.query({ pageIndex: 0, pageSize: 5, filters: { shiftId: 2, departmentId: 2 } }),
      );
      expect(list.items.map((e) => e.id)).toContain(2);
      expect(list.items.find((e) => e.id === 2)?.shiftName).toBe('Warehouse Morning');
    });
  });

  describe('dashboard and schedule views', () => {
    it('summarises a working day consistently', async () => {
      // Newest Present record on a weekday before today, so the test depends on neither today's
      // weekday nor the clock: today is seeded only up to now, and the trend drops a day before
      // most check-ins are in.
      const isWeekday = (iso: string) => ![0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
      const day = (await query({ status: 'Present' })).find(
        (r) => isWeekday(r.date) && r.date < todayIso(),
      )!.date;
      const overview = await firstValueFrom(
        TestBed.inject(AttendanceOverviewDataService).getOverview(day, null),
      );
      const s = overview.summary;
      expect(s.present + s.late + s.halfDay + s.absent + s.onLeave).toBe(s.scheduled);
      expect(overview.byDepartment.reduce((sum, d) => sum + d.total, 0)).toBe(s.scheduled);
      // Trend: exactly the 14 calendar days ending on the date, zeros on days off.
      expect(overview.trend.map((t) => t.date)).toEqual(
        Array.from({ length: 14 }, (_, i) => addDays(day, i - 13)),
      );
      for (const t of overview.trend) {
        expect(t.present + t.late + t.halfDay + t.absent + t.onLeave).toBe(t.scheduled);
      }
      expect(overview.trend.some((t) => t.scheduled === 0)).toBe(true);
      // Half days are counted on their own, not in present.
      const last = overview.trend.at(-1)!;
      expect(last).toEqual({
        date: day,
        scheduled: s.scheduled,
        present: s.present,
        late: s.late,
        halfDay: s.halfDay,
        absent: s.absent,
        onLeave: s.onLeave,
      });
      expect(s.attendanceRate).toBeGreaterThan(70);

      const branch = await firstValueFrom(
        TestBed.inject(AttendanceOverviewDataService).getOverview(day, 4),
      );
      expect(branch.summary.scheduled).toBeLessThan(s.scheduled);

      // A past Sunday: no sample shift works Sundays (six-day shifts work Saturdays, so the newest
      // weekend record is not enough when today is a Sunday).
      const isSunday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;
      const weekend = await firstValueFrom(
        TestBed.inject(AttendanceOverviewDataService).getOverview(
          (await query({ status: 'Weekend' })).find((r) => r.date < todayIso() && isSunday(r.date))!
            .date,
          null,
        ),
      );
      expect(weekend.summary.scheduled).toBe(0);
    });

    it('lists late, absent and on-leave people with shift times, leave types and half days', async () => {
      const service = TestBed.inject(AttendanceOverviewDataService);
      // The newest past day with both someone on leave and a half day.
      const leaveDays = new Set(
        (await query({ status: 'On Leave' })).filter((r) => r.date < todayIso()).map((r) => r.date),
      );
      const day = (await query({ status: 'Half Day' })).find((r) => leaveDays.has(r.date))!.date;
      const overview = await firstValueFrom(service.getOverview(day, null));

      const kinds = overview.onLeave.map((p) => p.kind);
      expect(kinds).toContain('Leave');
      expect(kinds).toContain('HalfDay');
      // Leave first, then half days, each by name; at most 8.
      expect(kinds.indexOf('HalfDay')).toBeGreaterThan(kinds.lastIndexOf('Leave'));
      expect(overview.onLeave.length).toBeLessThanOrEqual(8);
      const leaveNames = overview.onLeave.filter((p) => p.kind === 'Leave').map((p) => p.name);
      expect(leaveNames).toEqual([...leaveNames].sort((a, b) => a.localeCompare(b)));
      for (const p of overview.onLeave) {
        expect(p.detail.trim()).not.toBe('');
        expect(p.department).not.toBe('');
      }

      for (const p of overview.late) {
        expect(p.lateMinutes).toBeGreaterThan(0);
        expect(p.checkIn).toMatch(/^\d\d:\d\d$/);
        expect(p.shiftStart).toMatch(/^\d\d:\d\d$/);
      }
      const delays = overview.late.map((p) => p.lateMinutes);
      expect(delays).toEqual([...delays].sort((a, b) => b - a));
      for (const p of overview.absent) {
        expect(p.checkIn).toBeNull();
        expect(p.lateMinutes).toBe(0);
        expect(p.shiftStart).toMatch(/^\d\d:\d\d$/);
        expect(p.shiftEnd).toMatch(/^\d\d:\d\d$/);
      }
    });

    it("shows a company's holiday only on rows of that company's employees", async () => {
      const schedule = TestBed.inject(WorkScheduleDataService);
      const employees = await firstValueFrom(TestBed.inject(EmployeeDataService).getAll());
      const companyOf = new Map(employees.map((e) => [e.id, e.companyId]));
      // Thursday 24 Dec 2026: a holiday for company 2 and another for company 1, both on one date.
      const week = await firstValueFrom(
        schedule.getWeek({ weekStart: '2026-12-21', departmentId: null, branchId: null }),
      );
      expect(week.holidays.filter((h) => h.date === '2026-12-24').map((h) => h.name)).toEqual([
        'Logistics Family Day',
        'Technologies Team Day',
      ]);
      const thursday = (companyId: number) =>
        week.rows.filter((r) => companyOf.get(r.employeeId) === companyId).map((r) => r.cells[3]);
      expect(thursday(2).length).toBeGreaterThan(0);
      expect(thursday(1).length).toBeGreaterThan(0);
      expect(
        thursday(2).every((c) => c.kind === 'Holiday' && c.label === 'Logistics Family Day'),
      ).toBe(true);
      expect(
        thursday(1).every((c) => c.kind === 'Holiday' && c.label === 'Technologies Team Day'),
      ).toBe(true);
      // Christmas (every company) is on every row.
      expect(week.rows.every((r) => r.cells[4].label === 'Christmas Day')).toBe(true);
    });

    it("ignores another company's holiday in the roster", async () => {
      const holidays = TestBed.inject(HolidayDataService);
      // Tuesday 2 Mar 2027 is a holiday for company 2 only.
      await firstValueFrom(
        holidays.create({
          date: '2027-03-02',
          name: 'Fictional Day',
          type: 'Company',
          companyId: 2,
        }),
      );
      const employees = await firstValueFrom(TestBed.inject(EmployeeDataService).getAll());
      const companyOf = new Map(employees.map((e) => [e.id, e.companyId]));
      const week = await firstValueFrom(
        TestBed.inject(WorkScheduleDataService).getWeek({
          weekStart: '2027-03-01',
          departmentId: null,
          branchId: null,
        }),
      );
      const others = week.rows.filter((r) => companyOf.get(r.employeeId) !== 2);
      expect(others.length).toBeGreaterThan(0);
      expect(others.every((r) => r.cells[1].kind !== 'Holiday')).toBe(true);
      expect(
        week.rows
          .filter((r) => companyOf.get(r.employeeId) === 2)
          .every((r) => r.cells[1].kind === 'Holiday'),
      ).toBe(true);
    });

    it('builds a weekly roster with holidays, days off and leave', async () => {
      const schedule = TestBed.inject(WorkScheduleDataService);
      // 16–22 Nov 2026 contains the company holiday on Friday 20 Nov.
      const week = await firstValueFrom(
        schedule.getWeek({ weekStart: '2026-11-16', departmentId: null, branchId: null }),
      );
      expect(week.days).toHaveLength(7);
      expect(week.rows.length).toBe(58);
      expect(
        week.rows.every(
          (r) => r.cells[4].kind === 'Holiday' && r.cells[4].label === 'Company Foundation Day',
        ),
      ).toBe(true);
      const shiftNamed = (name: string) => week.shifts.find((s) => s.name === name)!.id;
      const general = week.rows.find((r) => r.shiftIds[0] === shiftNamed('General Shift'));
      expect(general?.cells.slice(5).map((c) => c.kind)).toEqual(['Off', 'Off']);
      expect(general?.cells[5].shiftId).toBe(shiftNamed('General Shift'));
      expect(
        week.rows.find((r) => r.shiftIds[0] === shiftNamed('Warehouse Morning'))?.cells[5].kind,
      ).toBe('Shift');
      expect(week.holidays).toEqual([
        { date: '2026-11-20', name: 'Company Foundation Day', type: expect.any(String) },
      ]);
      expect(week.rows.every((r) => r.branch !== '—' && r.branchId > 0)).toBe(true);
      // Every shift a cell names is in the legend.
      const legend = new Set(week.shifts.map((s) => s.id));
      expect(
        week.rows.every((r) => r.cells.every((c) => c.shiftId === null || legend.has(c.shiftId))),
      ).toBe(true);

      const thisWeek = await firstValueFrom(
        schedule.getWeek({ weekStart: mondayOf(todayIso()), departmentId: null, branchId: null }),
      );
      expect(thisWeek.rows.some((r) => r.cells.some((c) => c.kind === 'Leave'))).toBe(true);

      const hr = await firstValueFrom(
        schedule.getWeek({ weekStart: '2026-11-16', departmentId: 2, branchId: null }),
      );
      expect(hr.rows.every((r) => r.department === 'Human Resources')).toBe(true);

      const firstCompany = (await firstValueFrom(TestBed.inject(EmployeeDataService).getById(1)))
        .companyId;
      const company = await firstValueFrom(
        schedule.getWeek({
          weekStart: '2026-11-16',
          companyId: firstCompany,
          departmentId: null,
          branchId: null,
        }),
      );
      expect(company.rows.length).toBeGreaterThan(0);
      expect(company.rows.length).toBeLessThanOrEqual(week.rows.length);
      const none = await firstValueFrom(
        schedule.getWeek({
          weekStart: '2026-11-16',
          companyId: 9999,
          departmentId: null,
          branchId: null,
        }),
      );
      expect(none.rows).toEqual([]);
    });

    it('looks the shift up day by day, so a move during the week shows both shifts', async () => {
      const schedule = TestBed.inject(WorkScheduleDataService);
      const nextMonday = addDays(mondayOf(todayIso()), 7);
      const before = await firstValueFrom(
        schedule.getWeek({ weekStart: nextMonday, departmentId: null, branchId: null }),
      );
      // Holiday and leave cells still carry the shift in force, so every cell names one.
      const row = before.rows.find(
        (r) => r.shiftIds.length === 1 && r.cells.every((c) => c.shiftId === r.shiftIds[0]),
      )!;
      const from = row.shiftIds[0];
      const other = (await firstValueFrom(TestBed.inject(ShiftLookupDataService).getLookup())).find(
        (s) => s.id !== from && s.status === 'Active',
      )!;

      await firstValueFrom(
        TestBed.inject(ShiftAssignmentDataService).assign({
          employeeIds: [row.employeeId],
          shiftId: other.id,
          effectiveFrom: addDays(nextMonday, 2),
        }),
      );
      const after = await firstValueFrom(
        schedule.getWeek({ weekStart: nextMonday, departmentId: null, branchId: null }),
      );
      const moved = after.rows.find((r) => r.employeeId === row.employeeId)!;
      expect(moved.cells.map((c) => c.shiftId)).toEqual([
        from,
        from,
        other.id,
        other.id,
        other.id,
        other.id,
        other.id,
      ]);
      expect(after.shifts.some((s) => s.id === other.id)).toBe(true);
    });

    it('groups roster rows by department or branch', () => {
      const row = (id: number, departmentId: number, branchId: number) => ({
        employeeId: id,
        employeeCode: `E${id}`,
        employeeName: `Person ${id}`,
        departmentId,
        department: `Dept ${departmentId}`,
        branchId,
        branch: `Branch ${branchId}`,
        shiftIds: [],
        cells: [],
      });
      const rows = [row(1, 2, 1), row(2, 1, 1), row(3, 2, 2)];
      expect(groupScheduleRows(rows, 'department').map((g) => [g.title, g.rows.length])).toEqual([
        ['Dept 1', 1],
        ['Dept 2', 2],
      ]);
      expect(groupScheduleRows(rows, 'branch').map((g) => g.rows.map((r) => r.employeeId))).toEqual(
        [[1, 2], [3]],
      );
      expect(groupScheduleRows(rows, 'none')).toEqual([{ key: 'all', title: null, rows }]);
    });
  });
});

describe('shift time validator', () => {
  const group = (night: boolean, start: string, end: string) =>
    new FormGroup(
      {
        startTime: new FormControl(start),
        endTime: new FormControl(end),
        isNightShift: new FormControl(night),
      },
      { validators: HrmsValidators.timeOrder('startTime', 'endTime', 'isNightShift') },
    );

  it('requires end after start for day shifts only', () => {
    const day = group(false, '18:00', '09:00');
    expect(day.controls.endTime.errors).toHaveProperty('timeOrder');
    day.controls.endTime.setValue('19:00');
    expect(day.controls.endTime.errors).toBeNull();
    expect(group(true, '22:00', '06:00').controls.endTime.errors).toBeNull();
  });
});
