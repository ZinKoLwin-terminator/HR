import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { OvertimeRecord } from '../../core/models/attendance.models';
import { AppError } from '../../core/models/common.models';
import { Employee } from '../../core/models/employee.models';
import { OvertimePolicy, OvertimePolicyInput } from '../../core/models/overtime-policy.models';
import { PayrollRun } from '../../core/models/payroll.models';
import {
  AttendanceRecordDataService,
  OvertimeDataService,
} from '../../core/services/data/attendance-data.services';
import { OvertimePolicyDataService } from '../../core/services/data/overtime-policy-data.service';
import {
  CompanyDataService,
  JobGradeDataService,
} from '../../core/services/data/organization-data.services';
import {
  MyPayslipDataService,
  PayrollRunDataService,
  PayslipDataService,
  SalaryComponentDataService,
} from '../../core/services/data/payroll-data.services';
import { EmployeeMockService } from '../../mock-services/employees/employee-mock.service';
import { OvertimeMockService } from '../../mock-services/attendance/attendance-workflow-mock.services';
import { AttendanceRecordMockService } from '../../mock-services/attendance/attendance-mock.services';
import { StoredOvertimePolicy, everyDay } from '../../mock-data/payroll/overtime-policies.mock';
import {
  OvertimeContextMockService,
  OvertimePolicyMockService,
} from '../../mock-services/payroll/overtime-policy-mock.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { addDays, addMonths, startOfMonth, todayIso } from '../../shared/utilities/date.util';
import { newPolicyInput } from './overtime-policies/overtime-policy-utils';

async function refused(promise: Promise<unknown>, code: AppError['code']): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect((error as AppError).code).toBe(code);
    return error as AppError;
  }
  throw new Error(`Expected ${code}`);
}

const today = todayIso();
const monthStart = startOfMonth(today);

describe('overtime policies (demo data)', () => {
  let api: OvertimePolicyDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    api = TestBed.inject(OvertimePolicyDataService);
  });

  const all = () => firstValueFrom(api.getAll());
  const create = (input: OvertimePolicyInput) => firstValueFrom(api.create(input));
  const fixed = (changes: Partial<OvertimePolicyInput> = {}): OvertimePolicyInput => ({
    ...newPolicyInput(monthStart),
    name: 'Fixed',
    companyId: 1,
    divisorMethod: null,
    rates: everyDay('FixedPerHour', 1700),
    ...changes,
  });
  const theDefault = async () => (await all()).find((p) => p.isDefault)!;
  const revise = (p: OvertimePolicy, effectiveFrom: string) =>
    firstValueFrom(api.revise(p.id, { ...p, name: 'Revised', effectiveFrom }));

  it('starts with the default policy, in use by the sample payslips', async () => {
    const policy = await theDefault();
    expect(policy).toMatchObject({
      name: 'Default',
      effectiveFrom: '2000-01-01',
      effectiveTo: null,
      status: 'Current',
      isUsed: true,
    });
    expect(policy.lastUsedOn).toBeTruthy();
    const ended = (await all()).find((p) => !p.isDefault)!;
    expect(ended).toMatchObject({ status: 'Ended', isUsed: false });
  });

  it('creates a policy and refuses a second one for the same group and days', async () => {
    const created = await create(fixed({ effectiveTo: addDays(monthStart, 40) }));
    expect(created).toMatchObject({ isDefault: false, isUsed: false, lastUsedOn: null });

    const clash = await refused(
      create(fixed({ effectiveFrom: addDays(monthStart, 40) })),
      'Validation',
    );
    expect(clash).toMatchObject({
      message: 'Another version of this group is in force in that period. Revise it instead.',
      fieldErrors: {
        effectiveFrom: 'Another version of this group is in force in that period.',
      },
    });
    await create(fixed({ effectiveFrom: addDays(monthStart, 41) }));
    await create(fixed({ companyId: 1, employmentType: 'Contract' }));
  });

  it('checks the fields, the organization and the earnings', async () => {
    const error = await refused(
      create(fixed({ name: '', rates: everyDay('Multiplier', 2), companyId: 999 })),
      'Validation',
    );
    // Like the API: the rules first, then the records it points at.
    expect(error).toMatchObject({
      message: 'One or more validation errors occurred.',
      fieldErrors: {
        name: 'Policy name is required.',
        divisorMethod: 'Choose how the hourly rate is worked out: a rate is a multiple of it.',
      },
    });
    expect(await refused(create(fixed({ companyId: 999 })), 'Validation')).toMatchObject({
      message: 'Company #999 was not found.',
      fieldErrors: { companyId: 'Choose an existing company.' },
    });
    const components = await firstValueFrom(TestBed.inject(SalaryComponentDataService).getAll());
    const deduction = components.find((c) => c.type === 'Deduction')!;
    const wrong = await refused(
      create(
        fixed({
          divisorMethod: 'ActualWorkingDays',
          baseType: 'BasicPlusComponents',
          componentIds: [deduction.id],
        }),
      ),
      'Validation',
    );
    expect(wrong).toMatchObject({
      message: 'Every chosen component must be an earning.',
      fieldErrors: { componentIds: 'Choose earnings only.' },
    });
  });

  it('never edits or deletes a policy a payslip used', async () => {
    const policy = await theDefault();
    const used = await refused(firstValueFrom(api.update(policy.id, policy)), 'Conflict');
    expect(used.message).toBe(
      'This policy is used by a payslip. Revise it from a later date instead.',
    );
    await refused(firstValueFrom(api.delete(policy.id)), 'Conflict');
  });

  it('revises a used policy from a day after its last use; the old one ends the day before', async () => {
    const policy = await theDefault();
    const early = await refused(revise(policy, policy.lastUsedOn!), 'Validation');
    expect(early).toMatchObject({
      message: `A payslip uses this policy up to ${policy.lastUsedOn}. Choose a later date, or return that payroll period to draft first.`,
      fieldErrors: { effectiveFrom: `Must be after ${policy.lastUsedOn}.` },
    });
    await refused(revise(policy, policy.effectiveFrom), 'Validation');

    const from = addMonths(monthStart, 1);
    const next = await revise(policy, from);
    expect(next).toMatchObject({
      name: 'Revised',
      effectiveFrom: from,
      effectiveTo: null,
      isDefault: true,
      status: 'Upcoming',
      isUsed: false,
    });
    expect(await firstValueFrom(api.getById(policy.id))).toMatchObject({
      effectiveTo: addDays(from, -1),
    });
    // A revision must lie inside the version it revises.
    await refused(revise({ ...policy }, addDays(from, 1)), 'Validation');
  });

  it('gives the end date back when a version is deleted', async () => {
    const policy = await theDefault();
    const next = await revise(policy, addMonths(monthStart, 1));
    await firstValueFrom(api.delete(next.id));
    expect(await firstValueFrom(api.getById(policy.id))).toMatchObject({ effectiveTo: null });
  });

  it('keeps the group for everyone in force: no end, no gap, no other group', async () => {
    const policy = await theDefault();
    const ended = await refused(firstValueFrom(api.end(policy.id, today)), 'Conflict');
    expect(ended.message).toBe(
      'The policy for everyone cannot end. Revise it from a later date instead.',
    );
    await refused(
      create(fixed({ companyId: null, effectiveFrom: '1990-01-01', effectiveTo: '1995-12-31' })),
      'Validation',
    );
    const next = await revise(policy, addMonths(monthStart, 1));
    const gap = addDays(next.effectiveFrom, 1);
    const gapError = await refused(
      firstValueFrom(api.update(next.id, { ...next, effectiveFrom: gap })),
      'Validation',
    );
    expect(gapError).toMatchObject({
      message: 'The policy for everyone must always be in force.',
      fieldErrors: {
        effectiveFrom:
          'The policy for everyone must always be in force. Its versions must follow each other without a gap.',
      },
    });
    await refused(
      firstValueFrom(api.update(next.id, { ...next, effectiveTo: addDays(gap, 30) })),
      'Validation',
    );
    await refused(firstValueFrom(api.update(next.id, { ...next, companyId: 1 })), 'Validation');
    expect(await firstValueFrom(api.update(next.id, { ...next, name: 'Renamed' }))).toMatchObject({
      name: 'Renamed',
    });
  });

  it('ends a policy, not before its first day or after its end', async () => {
    const created = await create(fixed({ effectiveTo: addDays(monthStart, 60) }));
    await refused(firstValueFrom(api.end(created.id, addDays(monthStart, -1))), 'Validation');
    await refused(firstValueFrom(api.end(created.id, addDays(monthStart, 61))), 'Validation');
    expect(await firstValueFrom(api.end(created.id, addDays(monthStart, 10)))).toMatchObject({
      effectiveTo: addDays(monthStart, 10),
    });
  });

  it('previews without saving', async () => {
    const before = (await all()).length;
    const preview = await firstValueFrom(
      api.preview({
        policy: fixed(),
        basicSalary: 500000,
        workingDays: 22,
        dayType: 'Normal',
        startTime: '18:00',
        endTime: '20:30',
      }),
    );
    expect(preview).toMatchObject({ total: 4250, payableMinutes: 150, hourlyRate: null });
    expect(await all()).toHaveLength(before);
    await refused(
      firstValueFrom(
        api.preview({
          policy: fixed({ rates: [] }),
          basicSalary: 1,
          workingDays: 22,
          dayType: 'Normal',
          startTime: '18:00',
          endTime: '18:00',
        }),
      ),
      'Validation',
    );
  });

  it('previews an entry of at most 12 hours', async () => {
    const example = (startTime: string, endTime: string) =>
      firstValueFrom(
        api.preview({
          policy: fixed(),
          basicSalary: 500000,
          workingDays: 22,
          dayType: 'Normal',
          startTime,
          endTime,
        }),
      );
    expect(await example('18:00', '06:00')).toMatchObject({ approvedMinutes: 720 });
    for (const times of [
      ['18:00', '06:01'],
      ['18:00', '18:00'],
    ]) {
      expect(await refused(example(times[0], times[1]), 'Validation')).toMatchObject({
        fieldErrors: { endTime: 'Duration must be between 1 minute and 12 hours.' },
      });
    }
  });

  it('protects what a policy refers to', async () => {
    const components = TestBed.inject(SalaryComponentDataService);
    const bonus = await firstValueFrom(
      components.create({
        code: 'BONUS',
        name: 'Bonus',
        type: 'Earning',
        calculation: 'Fixed',
        value: 1000,
        description: '',
        status: 'Active',
      }),
    );
    await create(
      fixed({
        divisorMethod: 'ActualWorkingDays',
        baseType: 'BasicPlusComponents',
        componentIds: [bonus.id],
        rates: everyDay('Multiplier', 2),
      }),
    );
    const used = await refused(firstValueFrom(components.delete(bonus.id)), 'Conflict');
    expect(used.message).toContain('overtime policies');
    await create(fixed({ companyId: null, jobGradeId: 1 }));
    const company = await refused(
      firstValueFrom(TestBed.inject(CompanyDataService).delete(1)),
      'Conflict',
    );
    expect(company.message).toContain('overtime policies');
    const grade = await refused(
      firstValueFrom(TestBed.inject(JobGradeDataService).delete(1)),
      'Conflict',
    );
    expect(grade.message).toContain('overtime policies');
  });

  // ---- Attendance -----------------------------------------------------------------------------

  describe('attendance', () => {
    const employeeId = 5;
    const employee = () => TestBed.inject(EmployeeMockService).findById(employeeId)!;
    const context = () => TestBed.inject(OvertimeContextMockService);

    /** A working day of the employee before today without an overtime entry. */
    const freeWorkingDay = () => {
      const taken = new Set(
        TestBed.inject(OvertimeMockService)
          .records()
          .filter((o) => o.employeeId === employeeId)
          .map((o) => o.date),
      );
      let date = addDays(today, -1);
      while (taken.has(date) || context().dayOf(employee(), date).dayType !== 'Normal') {
        date = addDays(date, -1);
      }
      return date;
    };
    const file = (date: string, startTime: string, endTime: string) =>
      firstValueFrom(
        TestBed.inject(OvertimeDataService).create({
          employeeId,
          date,
          startTime,
          endTime,
          reason: 'Test',
        } as OvertimeRecord),
      );
    const plus = (time: string, minutes: number) => {
      const [h, m] = time.split(':').map(Number);
      const total = (h * 60 + m + minutes + 1440) % 1440;
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    };

    it('takes the limits of a request from the policy of its date', async () => {
      const overtime = TestBed.inject(OvertimeDataService);
      const date = freeWorkingDay();
      expect(await firstValueFrom(overtime.limits(employeeId, date))).toEqual({
        minMinutes: 15,
        maxMinutes: 720,
        isEligible: true,
        promptAfterCheckOut: true,
        showMissingRequest: true,
        promptMinMinutes: 15,
      });
      const shift = context().shiftOn(employee(), date)!;
      const usual = await refused(file(date, shift.endTime, plus(shift.endTime, 10)), 'Validation');
      expect(usual).toMatchObject({
        message: 'Overtime must be between 15 minutes and 12 hours.',
        fieldErrors: { endTime: 'Duration must be between 15 minutes and 12 hours.' },
      });

      await create(
        fixed({
          companyId: employee().companyId,
          effectiveFrom: date,
          minMinutes: 30,
          maxMinutes: 240,
          isEligible: false,
          promptAfterCheckOut: false,
        }),
      );
      expect(await firstValueFrom(overtime.limits(employeeId, date))).toEqual({
        minMinutes: 30,
        maxMinutes: 240,
        isEligible: false,
        promptAfterCheckOut: false,
        showMissingRequest: true,
        promptMinMinutes: 30,
      });
      const strict = await refused(
        file(date, shift.endTime, plus(shift.endTime, 20)),
        'Validation',
      );
      expect(strict).toMatchObject({
        message: 'Overtime must be between 30 and 240 minutes.',
        fieldErrors: { endTime: 'Duration must be between 30 and 240 minutes.' },
      });
      // Not eligible: it may still be filed.
      expect(await file(date, shift.endTime, plus(shift.endTime, 30))).toMatchObject({
        status: 'Pending',
        minutes: 30,
      });
    });

    it('refuses overtime that overlaps a shift the employee works', async () => {
      const date = freeWorkingDay();
      const shift = context().shiftOn(employee(), date)!;
      const error = await refused(
        file(date, plus(shift.endTime, -30), plus(shift.endTime, 60)),
        'Validation',
      );
      expect(error.fieldErrors?.['startTime']).toBe(
        `Overtime cannot overlap the shift (${shift.startTime} to ${shift.endTime}).`,
      );
      await file(date, shift.endTime, plus(shift.endTime, 60));
    });

    it('shows overtime on punches after the minutes of the policy', async () => {
      const punches = TestBed.inject(AttendanceRecordDataService);
      const records = TestBed.inject(AttendanceRecordMockService);
      const row = records.records().find((r) => r.employeeId === employeeId && r.date === today);
      if (row) await firstValueFrom(records.delete(row.id));
      const shift = TestBed.inject(OvertimeContextMockService).shiftOn(employee(), today)!;
      await create(
        fixed({
          companyId: employee().companyId,
          effectiveFrom: today,
          punchThresholdMinutes: 5,
        }),
      );
      const base = { employeeId, date: today };
      await firstValueFrom(punches.punch({ ...base, kind: 'in', time: shift.startTime }));
      const out = await firstValueFrom(
        punches.punch({ ...base, kind: 'out', time: plus(shift.endTime, 10) }),
      );
      expect(out.overtimeMinutes).toBe(10);
    });
  });

  // ---- Payroll ----------------------------------------------------------------------------------

  describe('payroll', () => {
    const employeeId = 5;
    const runs = () => TestBed.inject(PayrollRunDataService);
    const overtime = () => TestBed.inject(OvertimeMockService);
    const draftRun = async (): Promise<PayrollRun> =>
      (await firstValueFrom(runs().getAll())).find((r) => r.status === 'Draft')!;
    const slipOf = async (runId: number) =>
      (
        await firstValueFrom(
          TestBed.inject(PayslipDataService).query({
            pageIndex: 0,
            pageSize: 10,
            filters: { runId, employeeId },
          }),
        )
      ).items[0];

    /** An approved entry on any date, whatever today is (requests cannot be in the future). */
    const approve = async (date: string, minutes = 120) => {
      const entry = overtime().createNow(
        {
          employeeId,
          date: addDays(today, -400 - overtime().records().length),
          startTime: '18:00',
          endTime: '20:00',
          reason: 'Test',
        } as OvertimeRecord,
        false,
      );
      await firstValueFrom(overtime().decide(entry.id, 'Approved', ''));
      // Moved onto the wanted date: the seed may already use any day of the employee.
      patch(entry.id, { date, minutes, endTime: minutes === 120 ? '20:00' : '20:30' });
      return entry.id;
    };
    const patch = (id: number, changes: Partial<OvertimeRecord>) => {
      const service = overtime() as unknown as {
        store: { update: (f: (items: OvertimeRecord[]) => OvertimeRecord[]) => void };
      };
      service.store.update((items) => items.map((o) => (o.id === id ? { ...o, ...changes } : o)));
    };
    /** Only the entries of the test count. */
    const clearOwnOvertime = () => {
      const service = overtime() as unknown as {
        store: { update: (f: (items: OvertimeRecord[]) => OvertimeRecord[]) => void };
      };
      service.store.update((items) => items.filter((o) => o.employeeId !== employeeId));
    };
    const companyPolicy = (changes: Partial<OvertimePolicyInput> = {}) =>
      create(
        fixed({
          companyId: TestBed.inject(EmployeeMockService).findById(employeeId)!.companyId,
          ...changes,
        }),
      );

    it('pays 1,700 an hour, keeps a snapshot and locks the policy', async () => {
      clearOwnOvertime();
      const policy = await companyPolicy();
      const id = await approve(monthStart, 150);
      const run = await draftRun();
      await firstValueFrom(runs().process(run.id));
      const slip = await slipOf(run.id);
      expect(slip.earnings.find((l) => l.code === 'OT')).toEqual({
        code: 'OT',
        name: 'Overtime pay',
        amount: 4250,
        basis: '2.5 h × 1700',
      });
      expect(slip.overtimeMinutes).toBe(150);
      expect(slip).not.toHaveProperty('overtime');
      const rows = await firstValueFrom(TestBed.inject(PayslipDataService).overtime(slip.id));
      expect(rows).toEqual([
        expect.objectContaining({
          overtimeRecordId: id,
          policyName: 'Fixed',
          date: monthStart,
          kind: 'Overtime',
          minutes: 150,
          approvedMinutes: 150,
          rateType: 'FixedPerHour',
          rateValue: 1700,
          hourlyRate: null,
          amount: 4250,
        }),
      ]);
      expect(rows[0]).not.toHaveProperty('policyId');
      // The last overtime day the policy paid this month: the seed may have later days than this entry.
      const used = await firstValueFrom(api.getById(policy.id));
      expect(used.isUsed).toBe(true);
      expect(used.lastUsedOn! >= monthStart && used.lastUsedOn! <= today).toBe(true);
      // Pending Approval counts as used too, until the run returns to draft.
      const early = await refused(revise(policy, monthStart), 'Validation');
      expect(early.fieldErrors?.['effectiveFrom']).toBeTruthy();
      await firstValueFrom(runs().returnToDraft(run.id, 'Wrong rate'));
      expect(await firstValueFrom(api.getById(policy.id))).toMatchObject({ isUsed: false });
    });

    it('shows the details to the employee only once the run is released', async () => {
      const run = await draftRun();
      await firstValueFrom(runs().process(run.id));
      const mine = TestBed.inject(MyPayslipDataService);
      const slip = (
        await firstValueFrom(
          TestBed.inject(PayslipDataService).query({
            pageIndex: 0,
            pageSize: 1,
            filters: { runId: run.id, employeeId: 2 },
          }),
        )
      ).items[0];
      await refused(firstValueFrom(mine.overtime(slip.id)), 'NotFound');
      await firstValueFrom(runs().approve(run.id));
      expect(Array.isArray(await firstValueFrom(mine.overtime(slip.id)))).toBe(true);
    });

    it('warns about a late approval, or pays it in the next run and then holds the period', async () => {
      clearOwnOvertime();
      const previous = addMonths(monthStart, -1);
      await approve(addDays(previous, 2));
      const run = await draftRun();
      const processed = await firstValueFrom(runs().process(run.id));
      const left = processed.warnings.find((w) => w.includes('approved after their period'));
      expect(left).toContain('1 overtime entries');
      expect((await slipOf(run.id)).earnings.some((l) => l.code === 'OT')).toBe(false);
      await firstValueFrom(runs().returnToDraft(run.id, ''));

      await companyPolicy({ effectiveFrom: previous, lateApproval: 'NextPeriod' });
      const again = await firstValueFrom(runs().process(run.id));
      expect(again.warnings.some((w) => w.includes('1 overtime entries of earlier periods'))).toBe(
        true,
      );
      expect((await slipOf(run.id)).earnings.find((l) => l.code === 'OT')?.amount).toBe(3400);
    });

    it('mentions overtime of people without a payslip in the run', async () => {
      clearOwnOvertime();
      const employees = TestBed.inject(EmployeeMockService) as unknown as {
        store: { update: (f: (items: Employee[]) => Employee[]) => void };
      };
      const setDates = (changes: Partial<Employee>) =>
        employees.store.update((items) =>
          items.map((e) => (e.id === employeeId ? { ...e, ...changes } : e)),
        );
      await approve(monthStart);
      const run = await draftRun();
      setDates({ exitDate: addDays(monthStart, -1) });
      const left = await firstValueFrom(runs().process(run.id));
      const code = TestBed.inject(EmployeeMockService).findById(employeeId)!.employeeCode;
      const text = `${code}: 1 overtime entries outside the employment dates were left out.`;
      expect(left.warnings).toContain(text);
      await firstValueFrom(runs().returnToDraft(run.id, ''));

      setDates({ exitDate: null, joiningDate: addMonths(monthStart, 1) });
      expect((await firstValueFrom(runs().process(run.id))).warnings).toContain(text);
    });

    it('does not return a period to draft while a later run pays overtime of it', async () => {
      clearOwnOvertime();
      const runsMock = runs() as unknown as {
        store: { update: (f: (items: PayrollRun[]) => PayrollRun[]) => void };
      };
      const list = await firstValueFrom(runs().getAll());
      const earlier = list.filter((r) => r.status === 'Paid').at(-1)!;
      runsMock.store.update((items) =>
        items.map((r) => (r.id === earlier.id ? { ...r, status: 'Approved' } : r)),
      );
      const inside = addDays(earlier.startDate, 2);
      await companyPolicy({ effectiveFrom: earlier.startDate, lateApproval: 'NextPeriod' });
      await approve(inside);
      const run = await draftRun();
      await firstValueFrom(runs().process(run.id));
      const held = await refused(
        firstValueFrom(runs().returnToDraft(earlier.id, 'Fix')),
        'Conflict',
      );
      expect(held.message).toBe(
        `${run.periodName} holds overtime of ${earlier.periodName}. Return ${run.periodName} to draft first.`,
      );
      await firstValueFrom(runs().returnToDraft(run.id, ''));
      await firstValueFrom(runs().returnToDraft(earlier.id, 'Fix'));
    });

    it('can no longer return a period once the later run is paid', async () => {
      clearOwnOvertime();
      const runsMock = runs() as unknown as {
        store: { update: (f: (items: PayrollRun[]) => PayrollRun[]) => void };
      };
      const list = await firstValueFrom(runs().getAll());
      const earlier = list.filter((r) => r.status === 'Paid').at(-1)!;
      runsMock.store.update((items) =>
        items.map((r) => (r.id === earlier.id ? { ...r, status: 'Approved' } : r)),
      );
      await companyPolicy({ effectiveFrom: earlier.startDate, lateApproval: 'NextPeriod' });
      await approve(addDays(earlier.startDate, 2));
      const run = await draftRun();
      await firstValueFrom(runs().process(run.id));
      await firstValueFrom(runs().approve(run.id));
      await firstValueFrom(runs().markPaid(run.id));
      const held = await refused(
        firstValueFrom(runs().returnToDraft(earlier.id, 'Fix')),
        'Conflict',
      );
      expect(held.message).toBe(
        `${run.periodName} is paid and holds overtime of ${earlier.periodName}, so ${earlier.periodName} cannot return to draft any more.`,
      );
    });

    it('does not process without a policy for everyone', async () => {
      const policies = TestBed.inject(OvertimePolicyMockService) as unknown as {
        store: { update: (f: (items: StoredOvertimePolicy[]) => StoredOvertimePolicy[]) => void };
      };
      clearOwnOvertime();
      await approve(monthStart);
      const run = await draftRun();
      // Not possible on the screens: the policy for everyone is always in force.
      policies.store.update((items) =>
        items.map((p) => (p.id === 1 ? { ...p, effectiveTo: addDays(monthStart, -1) } : p)),
      );
      const onDate = await refused(firstValueFrom(runs().process(run.id)), 'Conflict');
      // The first entry of the run without a policy: depending on today, demo overtime of another
      // employee can come before the test's own entry, so any date of the month is right.
      const date =
        /^No overtime policy for everyone is in force on (\d{4}-\d{2}-\d{2})\. Add one first\.$/.exec(
          onDate.message,
        )?.[1];
      expect(date && date >= monthStart && date.slice(0, 7) === monthStart.slice(0, 7)).toBe(true);
      policies.store.update((items) => items.filter((p) => p.id !== 1));
      const none = await refused(firstValueFrom(runs().process(run.id)), 'Conflict');
      expect(none.message).toBe('There is no overtime policy for everyone. Add one first.');
      expect((await firstValueFrom(runs().getById(run.id))).status).toBe('Draft');
    });
  });
});
