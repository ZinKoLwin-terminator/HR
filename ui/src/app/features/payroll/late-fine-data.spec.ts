import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { AttendanceRecord } from '../../core/models/attendance.models';
import { LeaveApplication } from '../../core/models/leave.models';
import { LateFinePolicy } from '../../core/models/late-fine.models';
import { PayrollRun, Payslip } from '../../core/models/payroll.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { LateFineDataService } from '../../core/services/data/late-fine-data.services';
import { PayrollRunDataService } from '../../core/services/data/payroll-data.services';
import { LATE_FINE_CODE } from '../../core/utilities/late-fine';
import { round2 } from '../../core/utilities/payroll-calc';
import {
  AttendanceRecordMockService,
  ShiftMockService,
} from '../../mock-services/attendance/attendance-mock.services';
import { AttendanceAdjustmentMockService } from '../../mock-services/attendance/attendance-workflow-mock.services';
import { EmployeeMockService } from '../../mock-services/employees/employee-mock.service';
import { LeaveApplicationMockService } from '../../mock-services/leave/leave-mock.services';
import { PayslipMockService } from '../../mock-services/payroll/payroll-mock.services';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { addDays, dayOfWeek, eachDay, todayIso } from '../../shared/utilities/date.util';

async function failure(promise: Promise<unknown>): Promise<AppError> {
  return promise.then(
    () => {
      throw new Error('Expected an error');
    },
    (error: unknown) => error as AppError,
  );
}

/** The protected store of a mock service, to set up records the rules would not let a test create. */
const storeOf = (service: object) =>
  (service as { store: { update(change: (items: object[]) => object[]): void } }).store;

describe('late fines in payroll', () => {
  let fines: LateFineDataService;
  let runs: PayrollRunDataService;
  let payslips: PayslipMockService;
  let attendance: AttendanceRecordMockService;
  let run: PayrollRun;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    fines = TestBed.inject(LateFineDataService);
    runs = TestBed.inject(PayrollRunDataService);
    payslips = TestBed.inject(PayslipMockService);
    attendance = TestBed.inject(AttendanceRecordMockService);
    run = (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
  });

  const setPolicy = async (changes: Partial<LateFinePolicy>) => {
    const [policy] = await firstValueFrom(fines.getPolicies());
    return firstValueFrom(
      fines.updatePolicy(policy.id, { ...policy, effectiveFrom: run.startDate, ...changes }),
    );
  };
  const turnOn = (changes: Partial<LateFinePolicy> = {}) =>
    setPolicy({
      mode: 'On',
      capPercent: 50,
      approvalReference: 'LD-1',
      approvalDate: run.startDate,
      ...changes,
    });
  const process = () => firstValueFrom(runs.process(run.id));
  const slips = () => payslips.records().filter((p) => p.runId === run.id);

  /** One late day of one employee in the period, and none for anybody else (on any date of a month). */
  function onlyOneLateDay(lateMinutes = 20): { employeeId: number; date: string; id: number } {
    const employee = TestBed.inject(EmployeeMockService)
      .records()
      .find((e) => e.id > 5 && e.employmentStatus === 'Active' && e.joiningDate < run.startDate)!;
    const shift = TestBed.inject(ShiftMockService).findById(employee.shiftId!)!;
    const date = eachDay(run.startDate, run.endDate).find(
      (d) => !attendance.dayOffOf({ employeeId: employee.id, date: d, shiftId: shift.id }),
    )!;
    const record: AttendanceRecord = {
      id: 999999,
      employeeId: employee.id,
      date,
      shiftId: shift.id,
      checkIn: shift.startTime,
      checkOut: shift.endTime,
      workedMinutes: 400,
      lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      status: 'Late',
      source: 'Web',
      remarks: '',
    };
    storeOf(attendance).update(() => [record]);
    storeOf(TestBed.inject(LeaveApplicationMockService)).update((items) =>
      items.filter((l) => (l as LeaveApplication).employeeId !== employee.id),
    );
    storeOf(TestBed.inject(AttendanceAdjustmentMockService)).update(() => []);
    return { employeeId: employee.id, date, id: record.id };
  }
  const slipOf = (employeeId: number): Payslip => slips().find((p) => p.employeeId === employeeId)!;

  it('is off at first: payslips carry no fines', async () => {
    await process();
    expect(slips().length).toBeGreaterThan(0);
    expect(slips().every((p) => p.fines === undefined)).toBe(true);
  });

  it('deducts an On rule as one line and keeps the totals in step', async () => {
    const late = onlyOneLateDay();
    await turnOn();
    const processed = await process();
    const slip = slipOf(late.employeeId);
    expect(slip.deductions.find((l) => l.code === LATE_FINE_CODE)).toMatchObject({
      amount: 2000,
      basis: '1 late day(s), 20 min',
    });
    expect(slip.netSalary).toBe(round2(slip.grossSalary - slip.totalDeductions));
    expect(slips().filter((p) => p.fines!.charged > 0)).toHaveLength(1);
    expect(processed.totalNet).toBe(round2(slips().reduce((sum, p) => sum + p.netSalary, 0)));
  });

  it('shows a Preview rule without deducting or blocking', async () => {
    const late = onlyOneLateDay();
    await setPolicy({ mode: 'Preview' });
    await process();
    const slip = slipOf(late.employeeId);
    expect(slip.fines).toMatchObject({ mode: 'Preview', total: 2000, charged: 0 });
    expect(slip.deductions.some((l) => l.code === LATE_FINE_CODE)).toBe(false);
    attendance.patchRecord(late.id, { lateMinutes: 40 });
    expect((await firstValueFrom(runs.approve(run.id))).status).toBe('Approved');
  });

  it('does not fine days before the effective date', async () => {
    const late = onlyOneLateDay();
    await turnOn({ effectiveFrom: addDays(late.date, 1) });
    await process();
    expect(slips().every((p) => (p.fines?.days.length ?? 0) === 0)).toBe(true);
  });

  it('uses the rule of the company when it has its own', async () => {
    const late = onlyOneLateDay();
    const policy = await turnOn();
    const { companyId } = TestBed.inject(EmployeeMockService).findById(late.employeeId)!;
    const own: Omit<LateFinePolicy, 'id'> = { ...policy, companyId, mode: 'Off' };
    await firstValueFrom(fines.createPolicy(own));
    await process();
    expect(slipOf(late.employeeId).fines).toBeUndefined();
    expect((await failure(firstValueFrom(fines.createPolicy(own)))).code).toBe('Validation');
    expect((await failure(firstValueFrom(fines.deletePolicy(policy.id)))).code).toBe('Conflict');
  });

  it('refuses to turn on without a limit and an approval', async () => {
    const error = await failure(setPolicy({ mode: 'On' }));
    expect(Object.keys(error.fieldErrors!).sort()).toEqual([
      'approvalDate',
      'approvalReference',
      'capPercent',
    ]);
  });

  it('waives with a reason, recalculates, and keeps the waiver when processed again', async () => {
    const late = onlyOneLateDay();
    await turnOn();
    const before = await process();
    const slip = slipOf(late.employeeId);
    const noReason = await failure(firstValueFrom(fines.waive(slip.id, late.date, '  ')));
    expect(noReason.code).toBe('Validation');

    const waived = await firstValueFrom(fines.waive(slip.id, late.date, 'Flooded road'));
    expect(waived.fines!.charged).toBe(0);
    expect(waived.netSalary).toBe(round2(slip.netSalary + 2000));
    const after = (await firstValueFrom(runs.getAll())).find((r) => r.id === run.id)!;
    expect(after.totalNet).toBe(round2(before.totalNet + 2000));
    expect(after.totalDeductions).toBe(round2(before.totalDeductions - 2000));

    await firstValueFrom(runs.returnToDraft(run.id, ''));
    await process();
    expect(slipOf(late.employeeId).fines!.charged).toBe(0);
    const again = slipOf(late.employeeId);
    expect((await firstValueFrom(fines.restore(again.id, late.date))).fines!.charged).toBe(2000);

    await firstValueFrom(runs.approve(run.id));
    const locked = await failure(firstValueFrom(fines.waive(again.id, late.date, 'Too late')));
    expect(locked.code).toBe('Conflict');
  });

  it('does not let people change their own fines', async () => {
    const late = onlyOneLateDay();
    await turnOn();
    await process();
    const user = TestBed.inject(CurrentUserService);
    vi.spyOn(user, 'current').mockReturnValue({
      ...user.current(),
      employeeId: late.employeeId,
    });
    const error = await failure(
      firstValueFrom(fines.waive(slipOf(late.employeeId).id, late.date, 'Please')),
    );
    expect(error.code).toBe('Conflict');
  });

  it('blocks approval while an adjustment of a fined day is undecided', async () => {
    const late = onlyOneLateDay();
    const pending = { id: 1, employeeId: late.employeeId, date: late.date, status: 'Pending' };
    storeOf(TestBed.inject(AttendanceAdjustmentMockService)).update(() => [pending]);
    await turnOn();
    await process();
    expect(await firstValueFrom(fines.issues(run.id))).toMatchObject([
      { date: late.date, kind: 'Pending' },
    ]);
    expect((await failure(firstValueFrom(runs.approve(run.id)))).code).toBe('Conflict');
    await firstValueFrom(fines.waive(slipOf(late.employeeId).id, late.date, 'Client visit'));
    expect((await firstValueFrom(runs.approve(run.id))).status).toBe('Approved');
  });

  it('blocks approval when attendance changed after processing', async () => {
    const late = onlyOneLateDay();
    await turnOn();
    await process();
    attendance.patchRecord(late.id, { lateMinutes: 0, status: 'Present' });
    expect(await firstValueFrom(fines.issues(run.id))).toMatchObject([
      { date: late.date, kind: 'Changed' },
    ]);
    expect((await failure(firstValueFrom(runs.approve(run.id)))).code).toBe('Conflict');
    await firstValueFrom(runs.returnToDraft(run.id, ''));
    await process();
    expect(await firstValueFrom(fines.issues(run.id))).toEqual([]);
  });

  describe('leave', () => {
    const approve = (employeeId: number, date: string, changes: object) => {
      const leaves = TestBed.inject(LeaveApplicationMockService);
      storeOf(leaves).update((items) => [
        ...items,
        {
          applicationNo: 'LV-1',
          leaveTypeId: 1,
          id: 9999,
          employeeId,
          startDate: date,
          endDate: date,
          status: 'Approved',
          ...changes,
        },
      ]);
    };

    it('never fines a day of approved full-day leave', async () => {
      const late = onlyOneLateDay();
      approve(late.employeeId, late.date, { halfDay: false, halfDayPeriod: null });
      await turnOn();
      await process();
      expect(slipOf(late.employeeId).fines!.days).toEqual([]);
    });

    it('counts morning leave from the second half, and notes leave without a half', async () => {
      const late = onlyOneLateDay(260);
      const record = attendance.findById(late.id)!;
      const shift = TestBed.inject(ShiftMockService).findById(record.shiftId!)!;
      attendance.patchRecord(late.id, { checkIn: shift.startTime });
      approve(late.employeeId, late.date, { halfDay: true, halfDayPeriod: 'Morning' });
      await turnOn();
      await process();
      expect(slipOf(late.employeeId).fines!.days).toEqual([]);

      await firstValueFrom(runs.returnToDraft(run.id, ''));
      const leaves = TestBed.inject(LeaveApplicationMockService);
      storeOf(leaves).update((items) =>
        items.map((l) => ((l as { id: number }).id === 9999 ? { ...l, halfDayPeriod: null } : l)),
      );
      await process();
      const fine = slipOf(late.employeeId).fines!;
      expect(fine.days).toEqual([]);
      expect(fine.notes).toHaveLength(1);
    });
  });
});

describe('overnight punches', () => {
  const NIGHT_SHIFT = 5;
  let attendance: AttendanceRecordMockService;
  let employeeId: number;
  /** A Wednesday after the sample records, so no record or weekend gets in the way. */
  let day: string;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    attendance = TestBed.inject(AttendanceRecordMockService);
    const employees = TestBed.inject(EmployeeMockService);
    const employee = employees.records().find((e) => e.employmentStatus === 'Active')!;
    employeeId = employee.id;
    storeOf(employees).update((items) =>
      items.map((e) =>
        (e as { id: number }).id === employeeId ? { ...e, shiftId: NIGHT_SHIFT } : e,
      ),
    );
    day = addDays(todayIso(), 60);
    while (dayOfWeek(day) !== 3) day = addDays(day, 1);
  });

  const punch = (kind: 'in' | 'out', date: string, time: string) =>
    firstValueFrom(attendance.punch({ employeeId, date, time, kind }));

  it('dates a check-in after midnight to the night before and leaves the next night free', async () => {
    const late = await punch('in', day, '00:30');
    expect(late).toMatchObject({ date: addDays(day, -1), status: 'Late', lateMinutes: 150 });
    expect(await punch('out', day, '06:00')).toMatchObject({ id: late.id, checkOut: '06:00' });
    expect(await punch('in', day, '22:00')).toMatchObject({ date: day, lateMinutes: 0 });
  });

  it('closes the night before with a check-out in the morning', async () => {
    const started = await punch('in', day, '21:45');
    expect(started).toMatchObject({ date: day, status: 'Present' });
    expect(await punch('out', addDays(day, 1), '06:05')).toMatchObject({
      id: started.id,
      date: day,
      checkOut: '06:05',
    });
  });
});
