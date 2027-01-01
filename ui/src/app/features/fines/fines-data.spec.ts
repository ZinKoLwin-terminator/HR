import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AttendanceRecord } from '../../core/models/attendance.models';
import { AppError } from '../../core/models/common.models';
import { Fine, FinePolicy, FineType } from '../../core/models/fine.models';
import { LeaveApplication } from '../../core/models/leave.models';
import { PayrollRun, Payslip } from '../../core/models/payroll.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  FineDataService,
  FinePolicyDataService,
  FineTypeDataService,
  MyFineDataService,
} from '../../core/services/data/fine-data.services';
import { PayrollRunDataService } from '../../core/services/data/payroll-data.services';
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
import {
  addDays,
  dayOfWeek,
  eachDay,
  endOfMonth,
  startOfMonth,
  todayIso,
} from '../../shared/utilities/date.util';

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

const PROVIDERS = () => [
  provideMockDataServices(),
  { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
];

describe('fines in the demo', () => {
  // The current month's 15th or today, so late days can be dated in the month on any day of it.
  const start = startOfMonth(todayIso());
  let fines: FineDataService;
  let types: FineTypeDataService;
  let runs: PayrollRunDataService;
  let payslips: PayslipMockService;
  let attendance: AttendanceRecordMockService;
  let run: PayrollRun;
  let employeeId: number;
  let uniform: FineType;

  beforeEach(async () => {
    // The last day of the month, so every day of it has passed.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${endOfMonth(start)}T12:00:00`));
    TestBed.configureTestingModule({ providers: PROVIDERS() });
    fines = TestBed.inject(FineDataService);
    types = TestBed.inject(FineTypeDataService);
    runs = TestBed.inject(PayrollRunDataService);
    payslips = TestBed.inject(PayslipMockService);
    attendance = TestBed.inject(AttendanceRecordMockService);
    run = (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
    employeeId = TestBed.inject(EmployeeMockService)
      .records()
      .find(
        (e) => e.id > 5 && e.employmentStatus === 'Active' && e.joiningDate < run.startDate,
      )!.id;
    storeOf(attendance).update(() => []);
    storeOf(TestBed.inject(AttendanceAdjustmentMockService)).update(() => []);
    storeOf(TestBed.inject(LeaveApplicationMockService)).update((items) =>
      items.filter((l) => (l as LeaveApplication).employeeId !== employeeId),
    );
    uniform = await firstValueFrom(
      types.create({
        code: 'UNIFORM',
        name: 'Uniform',
        kind: 'Manual',
        defaultAmount: 2000,
        carryOver: false,
        approvalReference: 'LD-2',
        approvalDate: run.startDate,
        description: '',
        status: 'Active',
      }),
    );
  });

  afterEach(() => vi.useRealTimers());

  const turnOn = async (changes: Partial<FinePolicy> = {}) => {
    const api = TestBed.inject(FinePolicyDataService);
    const [policy] = await firstValueFrom(api.getAll());
    return firstValueFrom(
      api.update(policy.id, {
        ...policy,
        mode: 'On',
        capPercent: 50,
        effectiveFrom: run.startDate,
        ...changes,
      }),
    );
  };
  const approveType = async (id: number) => {
    const type = (await firstValueFrom(types.getAll())).find((t) => t.id === id)!;
    await firstValueFrom(
      types.update(id, { ...type, approvalReference: 'LD-1', approvalDate: run.startDate }),
    );
  };

  /** A late record of the employee on the n-th working day of the period. */
  function late(nth = 0, lateMinutes = 20): AttendanceRecord {
    const employee = TestBed.inject(EmployeeMockService).findById(employeeId)!;
    const shift = TestBed.inject(ShiftMockService).findById(employee.shiftId!)!;
    const date = eachDay(run.startDate, run.endDate).filter(
      (d) => !attendance.dayOffOf({ employeeId, date: d, shiftId: shift.id }),
    )[nth];
    const record: AttendanceRecord = {
      id: 900000 + nth,
      employeeId,
      date,
      shiftId: shift.id,
      checkIn: shift.startTime,
      checkOut: shift.endTime,
      workedMinutes: 400,
      lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      status: 'Late',
      checkInSource: 'Web',
      checkOutSource: 'Web',
      isAdjusted: false,
      remarks: '',
    };
    storeOf(attendance).update((items) => [...items, record]);
    return record;
  }

  const generate = (save = true) => firstValueFrom(fines.generate(run.year, run.month, save));
  const list = async () =>
    (
      await firstValueFrom(
        fines.query({
          pageIndex: 0,
          pageSize: 100,
          filters: {},
          sort: { active: 'date', direction: 'asc' },
        }),
      )
    ).items;
  const add = async (amount: number, approve = true): Promise<Fine> => {
    const fine = await firstValueFrom(
      fines.create({
        employeeId,
        fineTypeId: uniform.id,
        date: run.startDate,
        amount,
        reason: 'No uniform',
      }),
    );
    if (approve) await firstValueFrom(fines.approve([fine.id]));
    return fine;
  };
  const get = async (id: number) => (await list()).find((f) => f.id === id)!;
  const process = () => firstValueFrom(runs.process(run.id));
  const slip = (): Payslip =>
    payslips.records().find((p) => p.runId === run.id && p.employeeId === employeeId)!;
  const fineLines = () => slip().deductions.filter((l) => l.code.startsWith('FINE-'));

  it('shows first, then makes pending fines, and never doubles them', async () => {
    late();
    await turnOn();
    expect((await generate(false)).rows.map((r) => r.action)).toEqual(['New']);
    expect(await list()).toEqual([]);

    await generate();
    expect(await list()).toMatchObject([
      { state: 'Pending', amount: 2000, lateMinutes: 20, typeCode: 'LATE' },
    ]);
    expect((await generate()).rows.map((r) => r.action)).toEqual(['Unchanged']);
    expect(await list()).toHaveLength(1);
  });

  it('keeps nothing in Preview and makes nothing when Off', async () => {
    late();
    expect((await generate()).rows).toEqual([]);
    await turnOn({ mode: 'Preview' });
    expect((await generate()).rows.map((r) => r.action)).toEqual(['Preview']);
    expect(await list()).toEqual([]);
  });

  it('gives free days to the earliest days, and none to a waived one', async () => {
    late(0);
    late(1);
    late(2);
    await turnOn({ freeOccurrences: 1 });
    expect((await generate()).rows.map((r) => r.action)).toEqual(['Free', 'New', 'New']);
    const [first] = await list();
    await firstValueFrom(fines.waive(first.id, 'Flood'));
    expect((await generate()).rows.map((r) => r.action)).toEqual([
      'Free',
      'Unchanged',
      'Unchanged',
    ]);
  });

  it('brings pending fines up to date and only reports decided ones', async () => {
    const record = late();
    await turnOn();
    await generate();
    attendance.patchRecord(record.id, { lateMinutes: 40 });
    expect((await generate()).rows.map((r) => r.action)).toEqual(['Updated']);
    const [fine] = await list();
    expect(fine).toMatchObject({ amount: 5000, lateMinutes: 40 });

    await firstValueFrom(fines.approve([fine.id]));
    attendance.patchRecord(record.id, { lateMinutes: 0, status: 'Present' });
    expect((await generate()).rows.map((r) => r.action)).toEqual(['Differs']);
    await firstValueFrom(fines.reopen(fine.id));
    expect((await generate()).rows.map((r) => r.action)).toEqual(['Removed']);
    expect(await list()).toEqual([]);
  });

  it('never fines approved leave, and notes half-day leave without its half', async () => {
    const full = late(0);
    const half = late(1);
    const leave = (date: string, halfDay: boolean) => ({
      id: 9000 + (halfDay ? 1 : 0),
      applicationNo: 'LV-1',
      leaveTypeId: 1,
      employeeId,
      startDate: date,
      endDate: date,
      status: 'Approved',
      halfDay,
      halfDayPeriod: null,
    });
    storeOf(TestBed.inject(LeaveApplicationMockService)).update((items) => [
      ...items,
      leave(full.date, false),
      leave(half.date, true),
    ]);
    await turnOn();
    const result = await generate();
    expect(result.rows).toEqual([]);
    expect(result.notes).toHaveLength(1);
  });

  it('lets one person enter and approve, but never their own, and wants a reason', async () => {
    const fine = await add(3000);
    expect(await get(fine.id)).toMatchObject({ state: 'Approved' });
    const pending = await add(1000, false);
    expect((await failure(firstValueFrom(fines.reject(pending.id, ' ')))).code).toBe('Validation');

    const user = TestBed.inject(CurrentUserService);
    vi.spyOn(user, 'current').mockReturnValue({ ...user.current(), employeeId });
    expect((await failure(firstValueFrom(fines.waive(pending.id, 'Please')))).code).toBe(
      'Conflict',
    );
    expect(await firstValueFrom(fines.approve([pending.id]))).toMatchObject({
      approved: 0,
      skipped: [{ reason: 'Your own fine.' }],
    });
  });

  it('leaves disputed days and decided fines out of a bulk approval', async () => {
    const record = late();
    await turnOn();
    await generate();
    const [disputed] = await list();
    storeOf(TestBed.inject(AttendanceAdjustmentMockService)).update(() => [
      { id: 1, employeeId, date: record.date, status: 'Pending' },
    ]);
    const done = await add(1000);
    const open = await add(2000, false);
    const result = await firstValueFrom(fines.approve([disputed.id, done.id, open.id]));
    expect(result.approved).toBe(1);
    expect(result.skipped.map((s) => s.id).sort()).toEqual([disputed.id, done.id].sort());
  });

  it('refuses bad fines, deleting the attendance type and deleting a used type', async () => {
    const bad = await failure(
      firstValueFrom(
        fines.create({
          employeeId,
          fineTypeId: 1,
          date: addDays(todayIso(), 1),
          amount: 0,
          reason: '',
        }),
      ),
    );
    expect(Object.keys(bad.fieldErrors!).sort()).toEqual([
      'amount',
      'date',
      'fineTypeId',
      'reason',
    ]);
    await add(1000);
    expect((await failure(firstValueFrom(types.delete(1)))).code).toBe('Conflict');
    expect((await failure(firstValueFrom(types.delete(uniform.id)))).code).toBe('Conflict');
  });

  it('deducts approved fines only, one line per type, and gives them back with the draft', async () => {
    late();
    await turnOn();
    await generate();
    const [attendanceFine] = await list();
    await firstValueFrom(fines.approve([attendanceFine.id]));
    await approveType(1);
    await add(3000);
    const second = await add(4000);
    await add(9000, false);

    const processed = await process();
    // The lines follow the dates of the fines, which follow the calendar: compare them by type.
    const byCode = fineLines()
      .map((l) => [l.code, l.amount, l.basis] as const)
      .sort(([a], [b]) => a.localeCompare(b));
    expect(byCode).toEqual([
      ['FINE-LATE', 2000, '1 fine(s)'],
      ['FINE-UNIFORM', 7000, '2 fine(s)'],
    ]);
    expect(slip().netSalary).toBe(round2(slip().grossSalary - slip().totalDeductions));
    expect(processed.totalNet).toBe(
      round2(
        payslips
          .records()
          .filter((p) => p.runId === run.id)
          .reduce((sum, p) => sum + p.netSalary, 0),
      ),
    );
    expect(processed.warnings[0]).toContain('1 fine(s) of this period are still pending');
    expect(await get(second.id)).toMatchObject({ state: 'In payroll', charged: 4000 });
    expect((await failure(firstValueFrom(fines.waive(second.id, 'Late')))).code).toBe('Conflict');

    await firstValueFrom(runs.returnToDraft(run.id, ''));
    expect(await get(second.id)).toMatchObject({ state: 'Approved', charged: 0 });
    await firstValueFrom(fines.waive(second.id, 'Agreed'));
    await process();
    expect(fineLines().find((l) => l.code === 'FINE-UNIFORM')!.amount).toBe(3000);
  });

  it('does not deduct a type without an approval and says so', async () => {
    late();
    await turnOn();
    await generate();
    await firstValueFrom(fines.approve([(await list())[0].id]));
    const processed = await process();
    expect(fineLines()).toEqual([]);
    expect(processed.warnings[0]).toContain('type LATE were not deducted');
  });

  it.each([
    [true, 'Approved'],
    [false, 'Deducted'],
  ])('carries over (%s) what the limit leaves, or drops it', async (carryOver, state) => {
    await firstValueFrom(types.update(uniform.id, { ...uniform, carryOver }));
    await turnOn({ capPercent: 1 });
    const fine = await add(10_000_000);
    await process();
    const limit = round2(slip().basicSalary / 100);
    expect(fineLines()[0].amount).toBe(limit);
    await firstValueFrom(runs.approve(run.id));
    await firstValueFrom(runs.markPaid(run.id));
    expect(await get(fine.id)).toMatchObject({
      state,
      charged: limit,
      remaining: carryOver ? 10_000_000 - limit : 0,
    });
  });

  it('blocks approving the period when attendance is disputed or changed', async () => {
    const record = late();
    await turnOn();
    await generate();
    await firstValueFrom(fines.approve([(await list())[0].id]));
    await approveType(1);
    await process();
    storeOf(TestBed.inject(AttendanceAdjustmentMockService)).update(() => [
      { id: 1, employeeId, date: record.date, status: 'Pending' },
    ]);
    expect(await firstValueFrom(fines.issues(run.id))).toMatchObject([{ kind: 'Pending' }]);
    expect((await failure(firstValueFrom(runs.approve(run.id)))).message).toContain('undecided');
    attendance.patchRecord(record.id, { lateMinutes: 0, status: 'Present' });
    expect((await failure(firstValueFrom(runs.approve(run.id)))).message).toContain('changed');
  });

  it('shows employees only their own fines, and a period only once it is approved', async () => {
    const mine = TestBed.inject(MyFineDataService);
    const own = async () =>
      (await firstValueFrom(mine.query({ pageIndex: 0, pageSize: 12 }))).items;
    const fine = await add(3000);
    await add(1000, false);
    const rejected = await add(500, false);
    await firstValueFrom(fines.reject(rejected.id, 'Mistake'));
    const user = TestBed.inject(CurrentUserService);
    const asEmployee = () => {
      const current = user.current();
      return vi.spyOn(user, 'current').mockReturnValue({ ...current, employeeId });
    };

    expect(await own()).toEqual([]);
    let spy = asEmployee();
    expect((await own()).map((f) => f.state).sort()).toEqual(['Approved', 'Pending']);
    expect(await firstValueFrom(mine.totals())).toEqual({
      pending: 1000,
      toDeduct: 3000,
      deducted: 0,
    });
    spy.mockRestore();

    await process();
    spy = asEmployee();
    expect((await own()).find((f) => f.id === fine.id)).toMatchObject({
      state: 'Approved',
      deducted: 0,
    });
    spy.mockRestore();
    await firstValueFrom(runs.approve(run.id));
    asEmployee();
    expect((await own()).find((f) => f.id === fine.id)).toMatchObject({
      state: 'In payroll',
      deducted: 3000,
      remaining: 0,
    });
  });

  it('sums by state and by employee', async () => {
    await add(3000);
    await add(1000, false);
    expect(
      (await firstValueFrom(fines.summary('', {}))).filter((t) => t.count).map((t) => t.amount),
    ).toEqual([1000, 3000]);
    expect(await firstValueFrom(fines.byEmployee('', {}))).toMatchObject([
      { employeeId, count: 2, pending: 1, amount: 4000, remaining: 4000 },
    ]);
  });
});

describe('overnight punches', () => {
  const NIGHT_SHIFT = 5;
  let attendance: AttendanceRecordMockService;
  let employeeId: number;
  /** A Wednesday after the sample records, so no record or weekend gets in the way. */
  let day: string;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: PROVIDERS() });
    attendance = TestBed.inject(AttendanceRecordMockService);
    const employees = TestBed.inject(EmployeeMockService);
    employeeId = employees.records().find((e) => e.employmentStatus === 'Active')!.id;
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
    expect(late).toMatchObject({ date: addDays(day, -1), checkIn: '00:30' });
    expect(await punch('out', day, '06:00')).toMatchObject({ id: late.id, checkOut: '06:00' });
    expect(await punch('in', day, '22:00')).toMatchObject({ date: day, lateMinutes: 0 });
  });

  it('closes the night before with a check-out in the morning', async () => {
    const started = await punch('in', day, '21:45');
    expect(await punch('out', addDays(day, 1), '06:05')).toMatchObject({
      id: started.id,
      date: day,
      checkOut: '06:05',
    });
  });
});
