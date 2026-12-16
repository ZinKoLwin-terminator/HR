import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import {
  AdjustmentBulkRequest,
  AttendanceAdjustment,
  AttendanceRecord,
} from '../../core/models/attendance.models';
import { AppError } from '../../core/models/common.models';
import { Employee } from '../../core/models/employee.models';
import { LeaveApplication } from '../../core/models/leave.models';
import { AttendanceAdjustmentDataService } from '../../core/services/data/attendance-data.services';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { LeaveApplicationMockService } from '../leave/leave-mock.services';
import { provideMockDataServices } from '../provide-mock-data-services';
import { AttendanceRecordMockService } from './attendance-mock.services';
import { AttendanceAdjustmentMockService } from './attendance-workflow-mock.services';

/** A Wednesday in the past (no holiday), and the Saturday after it. */
const DAY = '2026-11-04';
const SATURDAY = '2026-11-07';
/** Employees the tests control: General Shift (09:00–18:00, Mon–Fri), joined 2020. */
const IDS = [2, 3, 4, 5, 6];
const NIGHT = 6;

interface Store<T> {
  update(change: (items: T[]) => T[]): void;
}
const storeOf = <T>(service: object) => (service as { store: Store<T> }).store;

async function failure(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected the call to fail.');
}

describe('AttendanceAdjustmentMockService', () => {
  let service: AttendanceAdjustmentDataService;
  let attendance: AttendanceRecordMockService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    service = TestBed.inject(AttendanceAdjustmentDataService);
    attendance = TestBed.inject(AttendanceRecordMockService);
    storeOf<Employee>(TestBed.inject(EmployeeMockService)).update((items) =>
      items.map((e) =>
        IDS.includes(e.id)
          ? {
              ...e,
              joiningDate: '2020-01-01',
              exitDate: null,
              employmentStatus: 'Active',
              shiftId: e.id === NIGHT ? 5 : 1,
            }
          : e,
      ),
    );
    const mine = (x: { employeeId: number }) => IDS.includes(x.employeeId);
    storeOf<AttendanceRecord>(attendance).update((items) => items.filter((r) => !mine(r)));
    storeOf<AttendanceAdjustment>(TestBed.inject(AttendanceAdjustmentMockService)).update((items) =>
      items.filter((a) => !mine(a)),
    );
    storeOf<LeaveApplication>(TestBed.inject(LeaveApplicationMockService)).update((items) =>
      items.filter((l) => !mine(l)),
    );
  });

  const addRecord = (employeeId: number, changes: Partial<AttendanceRecord> = {}) =>
    attendance.addRecord({
      employeeId,
      date: DAY,
      shiftId: employeeId === NIGHT ? 5 : 1,
      checkIn: '09:40',
      checkOut: null,
      workedMinutes: 0,
      lateMinutes: 40,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      status: 'Late',
      checkInSource: 'Fingerprint',
      checkOutSource: null,
      isAdjusted: false,
      remarks: '',
      ...changes,
    });

  const addLeave = (employeeId: number, halfDay = false) =>
    storeOf<LeaveApplication>(TestBed.inject(LeaveApplicationMockService)).update((items) => [
      ...items,
      {
        id: 990000 + employeeId,
        applicationNo: `LV-T${employeeId}`,
        employeeId,
        leaveTypeId: 1,
        startDate: addDays(DAY, -1),
        endDate: addDays(DAY, 1),
        days: halfDay ? 0.5 : 3,
        halfDay,
        halfDayPeriod: halfDay ? 'Morning' : null,
        reason: 'Family',
        documentName: null,
        status: 'Approved',
        appliedOn: '2026-10-20',
        approverId: null,
        actionedOn: '2026-10-21',
        approverRemarks: null,
      },
    ]);

  const model = (overrides: Partial<AttendanceAdjustment> = {}) => ({
    employeeId: 2,
    date: DAY,
    recordId: null,
    currentCheckIn: null,
    currentCheckOut: null,
    requestedCheckIn: '09:00' as string | null,
    requestedCheckOut: '18:00' as string | null,
    requestedStatus: null,
    reason: 'Forgot to punch',
    status: 'Pending' as const,
    requestedOn: '',
    decidedBy: null,
    decidedOn: null,
    remarks: '',
    ...overrides,
  });

  describe('a day without a record', () => {
    it('accepts a request with both times and creates the record on approval', async () => {
      const created = await firstValueFrom(service.create(model()));
      expect(created).toMatchObject({
        status: 'Pending',
        recordId: null,
        currentCheckIn: null,
        currentCheckOut: null,
      });
      expect(attendance.recordOn(2, DAY)).toBeUndefined();

      const decided = await firstValueFrom(service.decide(created.id, 'Approved', ''));
      const record = attendance.recordOn(2, DAY)!;
      expect(decided.recordId).toBe(record.id);
      expect(record).toMatchObject({
        checkIn: '09:00',
        checkOut: '18:00',
        shiftId: 1,
        status: 'Present',
        checkInSource: 'Manual',
        checkOutSource: 'Manual',
        isAdjusted: true,
        remarks: `Adjusted (ADJ-${String(created.id).padStart(4, '0')})`,
      });
      expect(record.workedMinutes).toBe(480);
    });

    it('derives the status by the shared rules (late, half day)', async () => {
      const late = await firstValueFrom(service.create(model({ requestedCheckIn: '09:40' })));
      await firstValueFrom(service.decide(late.id, 'Approved', ''));
      expect(attendance.recordOn(2, DAY)).toMatchObject({ status: 'Late', lateMinutes: 40 });

      const half = await firstValueFrom(
        service.create(model({ employeeId: 3, requestedStatus: 'Half Day' })),
      );
      await firstValueFrom(service.decide(half.id, 'Approved', ''));
      expect(attendance.recordOn(3, DAY)?.status).toBe('Half Day');
    });

    it('records a day off worked as Present', async () => {
      const created = await firstValueFrom(
        service.create(model({ date: SATURDAY, requestedCheckIn: '10:00' })),
      );
      await firstValueFrom(service.decide(created.id, 'Approved', ''));
      expect(attendance.recordOn(2, SATURDAY)).toMatchObject({
        status: 'Present',
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
      });
    });

    it('needs both times', async () => {
      const error = await failure(
        firstValueFrom(service.create(model({ requestedCheckOut: null }))),
      );
      expect(error).toEqual({
        code: 'Validation',
        message: 'A day without an attendance record needs both a check-in and a check-out time.',
        fieldErrors: {
          requestedCheckOut: 'Enter the check-out time: this date has no attendance record.',
        },
      });
      const both = await failure(
        firstValueFrom(
          service.create(
            model({ requestedCheckIn: null, requestedCheckOut: null, requestedStatus: 'Present' }),
          ),
        ),
      );
      expect(both.fieldErrors).toEqual({
        requestedCheckIn: 'Enter the check-in time: this date has no attendance record.',
        requestedCheckOut: 'Enter the check-out time: this date has no attendance record.',
      });
    });

    it('lets today leave the check-out to the punch, but not the check-in', async () => {
      const today = todayIso();
      const created = await firstValueFrom(
        service.create(model({ date: today, requestedCheckOut: null })),
      );
      expect(created).toMatchObject({ requestedCheckIn: '09:00', requestedCheckOut: null });
      await firstValueFrom(service.decide(created.id, 'Approved', ''));
      expect(attendance.recordOn(2, today)).toMatchObject({ checkIn: '09:00', checkOut: null });

      const noCheckIn = await failure(
        firstValueFrom(
          service.create(model({ employeeId: 3, date: today, requestedCheckIn: null })),
        ),
      );
      expect(noCheckIn).toEqual({
        code: 'Validation',
        message: 'Today has no attendance record yet: enter the check-in time.',
        fieldErrors: {
          requestedCheckIn: 'Enter the check-in time: this date has no attendance record.',
        },
      });
    });

    it('keeps the missing-day message when other fields fail too, and lists every field', async () => {
      const error = await failure(
        firstValueFrom(service.create(model({ requestedCheckIn: null, reason: ' ' }))),
      );
      expect(error).toEqual({
        code: 'Validation',
        message: 'A day without an attendance record needs both a check-in and a check-out time.',
        fieldErrors: {
          reason: 'Reason is required.',
          requestedCheckIn: 'Enter the check-in time: this date has no attendance record.',
        },
      });
    });

    it('checks leave before the times, and the employee and date first', async () => {
      addLeave(2);
      const leave = await failure(
        firstValueFrom(service.create(model({ requestedCheckOut: null }))),
      );
      expect(leave.message).toBe('The employee is on approved leave on this date.');
      const unknown = await failure(
        firstValueFrom(service.create(model({ employeeId: 999999, date: addDays(todayIso(), 3) }))),
      );
      expect(unknown).toEqual({
        code: 'Validation',
        message: 'The selected employee does not exist.',
        fieldErrors: { employeeId: 'Choose an employee.' },
      });
      const future = await failure(
        firstValueFrom(service.create(model({ date: addDays(todayIso(), 3) }))),
      );
      expect(future.message).toBe('The date cannot be in the future.');
    });

    it('refuses a date of approved full-day leave, not of half-day leave', async () => {
      addLeave(2);
      const error = await failure(firstValueFrom(service.create(model())));
      expect(error).toEqual({
        code: 'Validation',
        message: 'The employee is on approved leave on this date.',
        fieldErrors: { date: 'This date is approved leave.' },
      });
      addLeave(3, true);
      await expect(firstValueFrom(service.create(model({ employeeId: 3 })))).resolves.toBeTruthy();
    });

    it('refuses a check-out before the check-in, except on a night shift', async () => {
      const error = await failure(
        firstValueFrom(
          service.create(model({ requestedCheckIn: '18:00', requestedCheckOut: '09:00' })),
        ),
      );
      expect(error.fieldErrors).toEqual({ requestedCheckOut: 'Must be after the check-in time.' });
      await expect(
        firstValueFrom(
          service.create(
            model({ employeeId: NIGHT, requestedCheckIn: '22:00', requestedCheckOut: '06:00' }),
          ),
        ),
      ).resolves.toBeTruthy();
    });

    it('refuses approval when the leave was approved since', async () => {
      const created = await firstValueFrom(service.create(model()));
      addLeave(2);
      const error = await failure(firstValueFrom(service.decide(created.id, 'Approved', '')));
      expect(error).toMatchObject({
        code: 'Conflict',
        message: 'The employee is on approved leave on this date.',
      });
      expect(attendance.recordOn(2, DAY)).toBeUndefined();
    });

    it('refuses approval when the record it was made for is gone and no check-in was asked', async () => {
      const record = addRecord(2);
      const created = await firstValueFrom(
        service.create(model({ requestedCheckIn: null, requestedCheckOut: '18:00' })),
      );
      expect(created.recordId).toBe(record.id);
      storeOf<AttendanceRecord>(attendance).update((items) =>
        items.filter((r) => r.id !== record.id),
      );
      const error = await failure(firstValueFrom(service.decide(created.id, 'Approved', '')));
      expect(error).toMatchObject({
        code: 'Conflict',
        message: 'The attendance record of this request no longer exists.',
      });
    });

    it('applies to a record made since the request, where a punch wins over a missing time', async () => {
      const created = await firstValueFrom(service.create(model({ requestedCheckIn: '08:55' })));
      const record = addRecord(2, { checkIn: '09:30' });
      const decided = await firstValueFrom(service.decide(created.id, 'Approved', ''));
      expect(decided.recordId).toBe(record.id);
      // The check-in was missing when filed and is punched now: the punch stays. The check-out is
      // still missing, so the requested one applies.
      expect(attendance.findById(record.id)).toMatchObject({
        checkIn: '09:30',
        checkOut: '18:00',
        // Only the time the adjustment set is Manual.
        checkInSource: 'Fingerprint',
        checkOutSource: 'Manual',
        isAdjusted: true,
      });
    });

    it('refuses approval when the date is no longer within the employment', async () => {
      const created = await firstValueFrom(service.create(model()));
      storeOf<Employee>(TestBed.inject(EmployeeMockService)).update((items) =>
        items.map((e) => (e.id === 2 ? { ...e, exitDate: addDays(DAY, -1) } : e)),
      );
      const error = await failure(firstValueFrom(service.decide(created.id, 'Approved', '')));
      expect(error).toMatchObject({
        code: 'Conflict',
        message: 'The employee was not employed on this date.',
      });
      expect(attendance.recordOn(2, DAY)).toBeUndefined();
    });
  });

  describe('approving against a record that changed since filing', () => {
    it('keeps a check-out punched since, and applies the corrected check-in', async () => {
      const record = addRecord(2, { checkIn: '09:40', checkOut: null });
      const created = await firstValueFrom(
        service.create(model({ requestedCheckIn: '09:00', requestedCheckOut: '18:30' })),
      );
      expect(created).toMatchObject({ currentCheckIn: '09:40', currentCheckOut: null });
      attendance.patchRecord(record.id, { checkIn: '09:45', checkOut: '17:55' });
      await firstValueFrom(service.decide(created.id, 'Approved', ''));
      expect(attendance.findById(record.id)).toMatchObject({ checkIn: '09:00', checkOut: '17:55' });
    });

    it('approves but leaves the record as it is when punches filled every requested time', async () => {
      const created = await firstValueFrom(service.create(model()));
      const record = addRecord(2, {
        checkIn: '09:05',
        checkOut: '18:02',
        status: 'Present',
        lateMinutes: 0,
        remarks: 'From the device',
      });
      const before = { ...attendance.findById(record.id)! };
      const decided = await firstValueFrom(service.decide(created.id, 'Approved', ''));
      expect(decided).toMatchObject({ status: 'Approved', recordId: record.id });
      expect(attendance.findById(record.id)).toEqual(before);
      expect(before).toMatchObject({
        checkInSource: 'Fingerprint',
        isAdjusted: false,
        remarks: 'From the device',
      });
    });
  });

  it('refuses any date outside the employment period', async () => {
    storeOf<Employee>(TestBed.inject(EmployeeMockService)).update((items) =>
      items.map((e) =>
        e.id === 2
          ? { ...e, joiningDate: addDays(DAY, 1) }
          : e.id === 3
            ? { ...e, exitDate: addDays(DAY, -1) }
            : e,
      ),
    );
    addRecord(3);
    for (const employeeId of [2, 3]) {
      const error = await failure(firstValueFrom(service.create(model({ employeeId }))));
      expect(error).toEqual({
        code: 'Validation',
        message: 'The employee was not employed on this date.',
        fieldErrors: { date: 'Choose a date within the employment period.' },
      });
    }
  });

  describe('createMany', () => {
    const bulk = (overrides: Partial<AdjustmentBulkRequest> = {}): AdjustmentBulkRequest => ({
      employeeIds: [2, 3],
      date: DAY,
      requestedCheckIn: '09:00',
      requestedCheckOut: '18:00',
      requestedStatus: null,
      reason: 'Device was offline',
      ...overrides,
    });
    const pending = () =>
      TestBed.inject(AttendanceAdjustmentMockService)
        .records()
        .filter((a) => IDS.includes(a.employeeId) && a.status === 'Pending');

    it('leaves the check-out out only for today, filling only missing check-ins', async () => {
      const past = await failure(
        firstValueFrom(service.createMany(bulk({ requestedCheckOut: null }))),
      );
      expect(past).toEqual({
        code: 'Validation',
        message: 'The check-out time can be left empty only for today.',
        fieldErrors: { requestedCheckOut: 'Enter the check-out time.' },
      });

      const today = todayIso();
      addRecord(3, { date: today });
      const result = await firstValueFrom(
        service.createMany(bulk({ date: today, requestedCheckOut: null })),
      );
      expect(result.employees.map((e) => [e.employeeId, e.outcome, e.message])).toEqual([
        [2, 'Created', null],
        [3, 'Skipped', 'Already has a check-in on this date.'],
      ]);
      expect(pending()).toEqual([
        expect.objectContaining({
          employeeId: 2,
          requestedCheckIn: '09:00',
          requestedCheckOut: null,
        }),
      ]);
    });

    it('refuses the whole request when a rule fails, and saves nothing', async () => {
      const cases: [Partial<AdjustmentBulkRequest>, string, string][] = [
        [{ employeeIds: [] }, 'employeeIds', 'Choose at least one employee.'],
        [
          { employeeIds: Array.from({ length: 201 }, (_, i) => i + 1) },
          'employeeIds',
          'Choose at most 200 employees at a time.',
        ],
        [{ employeeIds: [2, 999999] }, 'employeeIds', '1 of the selected employees was not found.'],
        [
          { employeeIds: [2, 999998, 999999] },
          'employeeIds',
          '2 of the selected employees were not found.',
        ],
        [{ date: addDays(todayIso(), 1) }, 'date', 'Choose today or an earlier date.'],
        [{ requestedCheckIn: '' }, 'requestedCheckIn', 'Enter the check-in time.'],
        [{ requestedCheckOut: '' }, 'requestedCheckOut', 'Enter the check-out time.'],
        [
          { requestedCheckOut: '09:00' },
          'requestedCheckOut',
          'Must be different from the check-in time.',
        ],
        [{ reason: '  ' }, 'reason', 'Reason is required.'],
        [{ reason: 'x'.repeat(251) }, 'reason', 'Reason must be at most 250 characters.'],
      ];
      for (const [overrides, field, message] of cases) {
        const error = await failure(firstValueFrom(service.createMany(bulk(overrides))));
        expect(error.code).toBe('Validation');
        expect(error.fieldErrors).toEqual({ [field]: message });
      }
      const future = await failure(
        firstValueFrom(service.createMany(bulk({ date: addDays(todayIso(), 1) }))),
      );
      expect(future.message).toBe('The date cannot be in the future.');
      const several = await failure(
        firstValueFrom(service.createMany(bulk({ employeeIds: [], reason: '' }))),
      );
      expect(several.message).toBe('One or more validation errors occurred.');
      expect(Object.keys(several.fieldErrors ?? {})).toEqual(['employeeIds', 'reason']);
      // Like the API, unknown employees and a future date are checked once the shape is right.
      const shapeFirst = await failure(
        firstValueFrom(
          service.createMany(
            bulk({ employeeIds: [999999], date: addDays(todayIso(), 1), reason: '' }),
          ),
        ),
      );
      expect(shapeFirst.fieldErrors).toEqual({ reason: 'Reason is required.' });
      const status = await failure(
        firstValueFrom(service.createMany(bulk({ requestedStatus: 'Sick' as never }))),
      );
      expect(status.fieldErrors?.['requestedStatus']).toBe(
        'Requested status must be Present, Absent, Late, Half Day, On Leave, Holiday or Weekend.',
      );
      expect(pending()).toEqual([]);
    });

    it('fills only the missing times, skips with a reason, and orders by employee', async () => {
      const activity = TestBed.inject(ActivityMockService);
      const log = vi.spyOn(activity, 'record');
      addRecord(3, { checkIn: '09:40', checkOut: null }); // check-in kept, check-out filled
      addRecord(4, { checkIn: '09:00', checkOut: '18:00', status: 'Present', lateMinutes: 0 });
      addLeave(5);
      storeOf<Employee>(TestBed.inject(EmployeeMockService)).update((items) =>
        items.map((e) => (e.id === NIGHT ? { ...e, joiningDate: addDays(DAY, 3) } : e)),
      );
      const result = await firstValueFrom(
        service.createMany(bulk({ employeeIds: [6, 5, 4, 3, 2], requestedStatus: 'Half Day' })),
      );
      expect(result.date).toBe(DAY);
      expect(result.created).toBe(2);
      expect(result.skipped).toBe(3);
      expect(result.employees.map((e) => [e.employeeId, e.outcome, e.message])).toEqual([
        [2, 'Created', null],
        [3, 'Created', null],
        [4, 'Skipped', 'Already has a check-in and a check-out on this date.'],
        [5, 'Skipped', 'On approved leave on this date.'],
        [6, 'Skipped', 'Not employed on this date.'],
      ]);
      const [two, three] = result.employees;
      const made = pending();
      expect(made.find((a) => a.id === two.adjustmentId)).toMatchObject({
        employeeId: 2,
        requestedCheckIn: '09:00',
        requestedCheckOut: '18:00',
        requestedStatus: 'Half Day',
        reason: 'Device was offline',
        status: 'Pending',
        recordId: null,
      });
      expect(made.find((a) => a.id === three.adjustmentId)).toMatchObject({
        employeeId: 3,
        requestedCheckIn: null,
        requestedCheckOut: '18:00',
        currentCheckIn: '09:40',
      });
      expect(
        log.mock.calls.filter(([, text]) => text.includes('adjustment requests filed')),
      ).toEqual([['attendance', `2 adjustment requests filed for ${DAY}`]]);
    });

    it('skips a pending request and a check-out before the check-in of a day shift', async () => {
      await firstValueFrom(service.create(model({ employeeId: 2 })));
      addRecord(3, { checkIn: '19:00', checkOut: null }); // 19:00 → 18:00 on a day shift
      addRecord(NIGHT, { checkIn: '22:00', checkOut: null }); // night shift: 22:00 → 18:00 is fine
      const result = await firstValueFrom(service.createMany(bulk({ employeeIds: [2, 3, NIGHT] })));
      expect(result.employees.map((e) => [e.employeeId, e.outcome, e.message])).toEqual([
        [2, 'Skipped', 'A pending request already exists for this date.'],
        [3, 'Skipped', "Check-out must be after check-in for this employee's shift."],
        [NIGHT, 'Created', null],
      ]);
    });

    it('stores a blank status as none', async () => {
      const result = await firstValueFrom(
        service.createMany(bulk({ employeeIds: [2], requestedStatus: '' as never })),
      );
      const made = pending().find((a) => a.id === result.employees[0].adjustmentId)!;
      expect(made.requestedStatus).toBeNull();
    });

    it('logs nothing when every employee is skipped', async () => {
      const log = vi.spyOn(TestBed.inject(ActivityMockService), 'record');
      addRecord(2, { checkIn: '09:00', checkOut: '18:00' });
      const result = await firstValueFrom(service.createMany(bulk({ employeeIds: [2] })));
      expect(result).toMatchObject({ created: 0, skipped: 1 });
      expect(log).not.toHaveBeenCalled();
    });
  });
});
