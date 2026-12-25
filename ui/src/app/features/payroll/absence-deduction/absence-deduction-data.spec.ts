import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AttendanceRecord } from '../../../core/models/attendance.models';
import { AppError } from '../../../core/models/common.models';
import { LeaveApplication } from '../../../core/models/leave.models';
import { AbsenceDeductionPolicy, PayrollRun } from '../../../core/models/payroll.models';
import {
  AbsenceDeductionPolicyDataService,
  PayrollRunDataService,
} from '../../../core/services/data/payroll-data.services';
import { round2 } from '../../../core/utilities/payroll-calc';
import {
  AttendanceRecordMockService,
  ShiftMockService,
} from '../../../mock-services/attendance/attendance-mock.services';
import { AttendanceAdjustmentMockService } from '../../../mock-services/attendance/attendance-workflow-mock.services';
import { EmployeeMockService } from '../../../mock-services/employees/employee-mock.service';
import { LeaveApplicationMockService } from '../../../mock-services/leave/leave-mock.services';
import { AbsenceDeductionPolicyMockService } from '../../../mock-services/payroll/absence-deduction-mock.service';
import { SalaryAssignmentMockService } from '../../../mock-services/payroll/payroll-setup-mock.services';
import {
  PayslipMockService,
  missingCheckOutWarning,
} from '../../../mock-services/payroll/payroll-mock.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import {
  addMonths,
  eachDay,
  endOfMonth,
  startOfMonth,
  todayIso,
} from '../../../shared/utilities/date.util';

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

describe('absence deduction in the demo', () => {
  const start = startOfMonth(todayIso());
  let policies: AbsenceDeductionPolicyDataService;
  let policy: AbsenceDeductionPolicy;
  let run: PayrollRun;
  let employeeId: number;
  let workDays: string[];
  let yesterday: string;

  beforeEach(async () => {
    // The last day of the month at noon: every day up to yesterday is counted.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${endOfMonth(start)}T12:00:00`));
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    policies = TestBed.inject(AbsenceDeductionPolicyDataService);
    policy = (await firstValueFrom(policies.getAll()))[0];
    run = (await firstValueFrom(TestBed.inject(PayrollRunDataService).getAll())).find(
      (r) => r.status === 'Draft',
    )!;
    const employees = TestBed.inject(EmployeeMockService);
    const assignments = TestBed.inject(SalaryAssignmentMockService);
    const employee = employees
      .records()
      .find(
        (e) =>
          e.id > 5 &&
          e.employmentStatus === 'Active' &&
          e.joiningDate < run.startDate &&
          e.shiftId != null &&
          !!assignments.currentFor(e.id, run.endDate),
      )!;
    employeeId = employee.id;
    const attendance = TestBed.inject(AttendanceRecordMockService);
    const shift = TestBed.inject(ShiftMockService).findById(employee.shiftId!)!;
    yesterday = eachDay(run.startDate, endOfMonth(start)).slice(-2)[0];
    workDays = eachDay(run.startDate, yesterday).filter(
      (d) => !attendance.dayOffOf({ employeeId, date: d, shiftId: shift.id }),
    );
    // The employee checked in on every working day but the first two; nobody has requests.
    storeOf(TestBed.inject(AttendanceAdjustmentMockService)).update(() => []);
    storeOf(TestBed.inject(LeaveApplicationMockService)).update((items) =>
      items.filter((l) => (l as LeaveApplication).employeeId !== employeeId),
    );
    storeOf(attendance).update((items) => [
      ...items.filter((r) => (r as AttendanceRecord).employeeId !== employeeId),
      ...workDays.slice(2).map((date, i): AttendanceRecord => ({
        id: 900000 + i,
        employeeId,
        date,
        shiftId: shift.id,
        checkIn: shift.startTime,
        checkOut: shift.endTime,
        workedMinutes: 480,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        status: 'Present',
        checkInSource: 'Web',
        checkOutSource: 'Web',
        isAdjusted: false,
        remarks: '',
      })),
    ]);
  });

  afterEach(() => vi.useRealTimers());

  const process = () => firstValueFrom(TestBed.inject(PayrollRunDataService).process(run.id));
  const payslip = () =>
    TestBed.inject(PayslipMockService)
      .records()
      .find((p) => p.runId === run.id && p.employeeId === employeeId)!;
  const basic = () =>
    TestBed.inject(SalaryAssignmentMockService).currentFor(employeeId, run.endDate)!.basicSalary;
  const turnOn = (changes: Partial<AbsenceDeductionPolicy> = {}) =>
    firstValueFrom(policies.update(policy.id, { ...policy, effectiveFrom: start, ...changes }));

  it('starts with one fictional rule for every company that begins next month', () => {
    expect(TestBed.inject(AbsenceDeductionPolicyDataService)).toBeInstanceOf(
      AbsenceDeductionPolicyMockService,
    );
    expect(policy).toMatchObject({
      companyId: null,
      isActive: true,
      effectiveFrom: addMonths(start, 1),
      divisorMethod: 'FixedDays',
      divisorDays: 30,
    });
  });

  it('deducts nothing before the rule starts', async () => {
    const processed = await process();
    expect(payslip().deductions.some((l) => l.code === 'ABS')).toBe(false);
    expect(processed.warnings.some((w) => w.includes('absences are counted'))).toBe(false);
  });

  it('deducts the absent days at basic ÷ divisor once the rule applies, as the API does', async () => {
    await turnOn();
    const processed = await process();
    const line = payslip().deductions.find((l) => l.code === 'ABS')!;
    expect(line).toEqual({
      code: 'ABS',
      name: 'Absence',
      amount: round2((2 * basic()) / 30),
      basis: `2 day(s) × ${round2(basic() / 30)}`,
    });
    expect(processed.warnings).toContain(
      `${run.periodName} is not over: absences are counted up to ${yesterday} only.`,
    );
  });

  it('can divide by the working days of the month', async () => {
    await turnOn({ divisorMethod: 'WorkingDays', divisorDays: null });
    await process();
    const slip = payslip();
    expect(slip.deductions.find((l) => l.code === 'ABS')?.basis).toBe(
      `2 day(s) × ${round2(basic() / slip.workingDays)}`,
    );
  });

  it('never deducts approved leave, and warns about an absence with a pending request', async () => {
    await turnOn();
    const leave = (status: LeaveApplication['status'], date: string, id: number) =>
      ({
        id,
        employeeId,
        leaveTypeId: 1,
        startDate: date,
        endDate: date,
        halfDay: false,
        days: 1,
        status,
        reason: 'Family matter',
      }) as unknown as LeaveApplication;
    storeOf(TestBed.inject(LeaveApplicationMockService)).update((items) => [
      ...items,
      leave('Approved', workDays[0], 990001),
      leave('Submitted', workDays[1], 990002),
    ]);

    const processed = await process();
    expect(payslip().deductions.find((l) => l.code === 'ABS')?.basis).toMatch(/^1 day\(s\)/);
    const code = TestBed.inject(EmployeeMockService).findById(employeeId)!.employeeCode;
    expect(processed.warnings).toContain(
      `${code}: absence on ${workDays[1]} has a pending request.`,
    );
  });

  it('pays a day without a check-out as worked, and warns about it but not about today', async () => {
    await turnOn();
    const today = todayIso();
    const open = workDays[2];
    storeOf(TestBed.inject(AttendanceRecordMockService)).update((items) => {
      const own = (items as AttendanceRecord[]).find(
        (r) => r.employeeId === employeeId && r.date === open,
      )!;
      return [
        ...items.map((r) => (r === own ? { ...own, checkOut: null } : r)),
        { ...own, id: 990003, date: today, checkOut: null },
      ];
    });

    const processed = await process();
    expect(payslip().deductions.find((l) => l.code === 'ABS')?.basis).toMatch(/^2 day\(s\)/);
    const code = TestBed.inject(EmployeeMockService).findById(employeeId)!.employeeCode;
    expect(processed.warnings).toContain(
      `${code}: no check-out on ${open}. Paid as worked; check the attendance before approving.`,
    );
  });

  it('names at most ten days without a check-out', () => {
    expect(missingCheckOutWarning('EMP001', [])).toBeNull();
    const month = eachDay('2026-10-01', '2026-10-31');
    expect(missingCheckOutWarning('EMP001', month)).toContain('2026-10-10 and 21 more day(s).');
  });

  it('follows the company rule over the rule for every company', async () => {
    await turnOn();
    const companyId = TestBed.inject(EmployeeMockService).findById(employeeId)!.companyId;
    await firstValueFrom(
      policies.create({ ...policy, companyId, isActive: false, effectiveFrom: start }),
    );
    await process();
    expect(payslip().deductions.some((l) => l.code === 'ABS')).toBe(false);
  });

  it('checks the rules and keeps the rule for every company', async () => {
    const shared = await failure(firstValueFrom(policies.delete(policy.id)));
    expect(shared.code).toBe('Conflict');
    const duplicate = await failure(firstValueFrom(policies.create({ ...policy })));
    expect(duplicate.message).toContain('already exists');
    const days = await failure(turnOn({ divisorDays: 0 }));
    expect(days.fieldErrors?.['divisorDays']).toBe('Enter the days from 1 to 31.');

    const calendar = await turnOn({ divisorMethod: 'CalendarDays', divisorDays: 30 });
    expect(calendar.divisorDays).toBeNull();
    const own = await firstValueFrom(policies.create({ ...policy, companyId: 1 }));
    await firstValueFrom(policies.delete(own.id));
    expect(await firstValueFrom(policies.getAll())).toHaveLength(1);
  });
});
