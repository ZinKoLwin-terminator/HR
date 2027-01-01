import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { PayrollRun, SalaryAssignment } from '../../core/models/payroll.models';
import { OvertimeDataService } from '../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { EmployeeSalaryDataService } from '../../core/services/data/employee-extras-data.services';
import { LeaveApplicationDataService } from '../../core/services/data/leave-data.services';
import {
  PayrollRunDataService,
  PayslipDataService,
  SalaryAssignmentDataService,
  SalaryComponentDataService,
  SalaryStructureDataService,
  SalaryStructureSummaryDataService,
} from '../../core/services/data/payroll-data.services';
import { HolidayDataService } from '../../core/services/data/attendance-data.services';
import { DashboardDataService } from '../../core/services/data/dashboard-data.service';
import { MOCK_HOLIDAYS } from '../../mock-data/attendance/holidays.mock';
import { MOCK_EMPLOYEES } from '../../mock-data/employees/employees.mock';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import {
  countWorkingDays,
  addMonths,
  endOfMonth,
  startOfMonth,
  todayIso,
  addDays,
  addMonths,
  dayOfWeek,
} from '../../shared/utilities/date.util';

async function expectError(promise: Promise<unknown>, code: AppError['code']): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect((error as AppError).code).toBe(code);
    return error as AppError;
  }
  throw new Error(`Expected ${code}`);
}

describe('payroll data', () => {
  let components: SalaryComponentDataService;
  let structures: SalaryStructureDataService;
  let assignments: SalaryAssignmentDataService;
  let runs: PayrollRunDataService;
  let payslips: PayslipDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    components = TestBed.inject(SalaryComponentDataService);
    structures = TestBed.inject(SalaryStructureDataService);
    assignments = TestBed.inject(SalaryAssignmentDataService);
    runs = TestBed.inject(PayrollRunDataService);
    payslips = TestBed.inject(PayslipDataService);
  });

  const today = todayIso();
  const monthStart = startOfMonth(today);
  const currentDraft = async (): Promise<PayrollRun> =>
    (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
  const slipsOf = async (runId: number, extra: object = {}) =>
    (
      await firstValueFrom(
        payslips.query({ pageIndex: 0, pageSize: 500, filters: { runId, ...extra } }),
      )
    ).items;

  describe('components and structures', () => {
    const newComponent = {
      code: 'BONUS',
      name: 'Bonus',
      type: 'Earning' as const,
      calculation: 'Fixed' as const,
      value: 100,
      description: '',
      status: 'Active' as const,
    };

    it('validates components and protects those used by a structure', async () => {
      await expectError(
        firstValueFrom(components.create({ ...newComponent, code: 'TAX' })),
        'Validation',
      );
      await expectError(
        firstValueFrom(components.create({ ...newComponent, value: 0 })),
        'Validation',
      );
      const percent = await expectError(
        firstValueFrom(
          components.create({ ...newComponent, calculation: 'PercentOfBasic', value: 150 }),
        ),
        'Validation',
      );
      expect(percent.fieldErrors?.['value']).toBeTruthy();

      const used = await expectError(firstValueFrom(components.delete(1)), 'Conflict'); // Housing allowance
      expect(used.message).toContain('salary structure(s)');
      const created = await firstValueFrom(components.create(newComponent));
      await firstValueFrom(components.delete(created.id));
    });

    it('validates structures and protects those assigned to employees', async () => {
      const base = { code: 'SALES', name: 'Sales', description: '', status: 'Active' as const };
      await expectError(
        firstValueFrom(structures.create({ ...base, componentIds: [] })),
        'Validation',
      );
      const noEarning = await expectError(
        firstValueFrom(structures.create({ ...base, componentIds: [6, 7] })),
        'Validation',
      );
      expect(noEarning.fieldErrors?.['componentIds']).toBeTruthy();
      await expectError(
        firstValueFrom(structures.create({ ...base, componentIds: [1, 999] })),
        'Validation',
      );
      await expectError(
        firstValueFrom(structures.create({ ...base, code: 'STAFF', componentIds: [1] })),
        'Validation',
      );

      const created = await firstValueFrom(structures.create({ ...base, componentIds: [1, 2, 6] }));
      await firstValueFrom(structures.delete(created.id));
      const inUse = await expectError(firstValueFrom(structures.delete(1)), 'Conflict');
      expect(inUse.message).toContain('salary assignment(s)');
    });

    it('summarises who is on each structure today and stamps every save', async () => {
      const summary = TestBed.inject(SalaryStructureSummaryDataService);
      const employees = await firstValueFrom(TestBed.inject(EmployeeDataService).getAll());
      const all = await firstValueFrom(assignments.getAll());
      // The rule of the API: the latest assignment effective today, for employees who have not left.
      const expected = new Map<number, number[]>();
      for (const employee of employees.filter((e) => !e.exitDate || e.exitDate >= today)) {
        const current = all
          .filter((a) => a.employeeId === employee.id && a.effectiveFrom <= today)
          .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
        if (current) {
          expected.set(current.structureId, [
            ...(expected.get(current.structureId) ?? []),
            employee.id,
          ]);
        }
      }

      const rows = await firstValueFrom(summary.getSummary());
      const list = await firstValueFrom(structures.getAll());
      expect(rows.map((r) => r.structureId)).toEqual(list.map((s) => s.id).sort((a, b) => a - b));
      for (const row of rows) {
        const ids = (expected.get(row.structureId) ?? []).sort((a, b) => a - b);
        expect(row.employeeCount).toBe(ids.length);
        expect(row.employeeIds).toEqual(ids.slice(0, 5));
      }
      expect(rows.some((r) => r.employeeCount > 5)).toBe(true);

      const before = Date.now();
      const created = await firstValueFrom(
        structures.create({
          code: 'SALES',
          name: 'Sales',
          description: '',
          componentIds: [1],
          status: 'Active',
        }),
      );
      expect(Date.parse(created.modifiedAt!)).toBeGreaterThanOrEqual(before);
      const fresh = (await firstValueFrom(summary.getSummary())).find(
        (r) => r.structureId === created.id,
      )!;
      expect(fresh.employeeCount).toBe(0);
      expect(fresh.employeeIds).toEqual([]);
      expect(fresh.modifiedBy).toBeTruthy();
    });
  });

  describe('salary assignments', () => {
    const model = (overrides: Partial<SalaryAssignment> = {}): Omit<SalaryAssignment, 'id'> => ({
      employeeId: 15, // grade G3: band 900,000 – 1,500,000 MMK
      structureId: 1,
      basicSalary: 1_200_000,
      effectiveFrom: today,
      remarks: 'Revision',
      ...overrides,
    });
    /** Tomorrow, as today: on 1 January today already holds the sample revision of the year. */
    const tomorrow = addDays(today, 1);
    const moveToTomorrow = () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${tomorrow}T12:00:00`));
    };
    afterEach(() => vi.useRealTimers());

    // The seeded annual revision starts on 1 January: on that day a new assignment dated today would clash with it.
    const freeStartDate = async (): Promise<void> => {
      const all = await firstValueFrom(assignments.getAll());
      for (const a of all.filter((x) => x.employeeId === 15 && x.effectiveFrom === today)) {
        await firstValueFrom(assignments.delete(a.id));
      }
    };

    it('enforces the grade band, joining date and one assignment per start date', async () => {
      await freeStartDate();
      const band = await expectError(
        firstValueFrom(assignments.create(model({ basicSalary: 5_000_000 }))),
        'Validation',
      );
      expect(band.fieldErrors?.['basicSalary']).toMatch(/G3 band/);
      await expectError(
        firstValueFrom(assignments.create(model({ basicSalary: 100_000 }))),
        'Validation',
      );
      await expectError(
        firstValueFrom(assignments.create(model({ effectiveFrom: '2000-01-01' }))),
        'Validation',
      );
      await expectError(
        firstValueFrom(assignments.create(model({ employeeId: 999 }))),
        'Validation',
      );
      await expectError(
        firstValueFrom(assignments.create(model({ structureId: 999 }))),
        'Validation',
      );

      moveToTomorrow();
      await firstValueFrom(assignments.create(model({ effectiveFrom: tomorrow })));
      const clash = await expectError(
        firstValueFrom(
          assignments.create(model({ basicSalary: 1_250_000, effectiveFrom: tomorrow })),
        ),
        'Validation',
      );
      expect(clash.fieldErrors?.['effectiveFrom']).toBeTruthy();
    });

    it('keeps at least one assignment per employee and uses the latest one in force', async () => {
      const all = await firstValueFrom(assignments.getAll());
      const mine = all
        .filter((a) => a.employeeId === 15)
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
      expect(mine.length).toBe(2); // starting salary + this year's revision

      await firstValueFrom(assignments.delete(mine[0].id)); // the earlier one can go
      const error = await expectError(firstValueFrom(assignments.delete(mine[1].id)), 'Conflict');
      expect(error.message).toMatch(/at least one salary assignment/);
    });

    it('drives the salary summary shown on the employee profile', async () => {
      await freeStartDate();
      const summary = TestBed.inject(EmployeeSalaryDataService);
      moveToTomorrow();
      const before = await firstValueFrom(summary.getSummary(15));
      await firstValueFrom(
        assignments.create(model({ basicSalary: 1_400_000, effectiveFrom: tomorrow })),
      );
      const after = await firstValueFrom(summary.getSummary(15));
      expect(after.basic).toBe(1_400_000);
      expect(after.basic).not.toBe(before.basic);
      expect(after.gross).toBeCloseTo(after.basic + after.allowances, 2);
      expect(after.net).toBeCloseTo(after.gross - after.deductions, 2);
      expect(after.assumptions.join(' ')).toMatch(/Staff structure/);
      expect(after.assumptions.join(' ')).toMatch(/not real tax/i);
    });

    it('previews a revision against the salary in force before it, saving nothing', async () => {
      const count = (await firstValueFrom(assignments.getAll())).length;
      const mine = (await firstValueFrom(assignments.getAll()))
        .filter((a) => a.employeeId === 15)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
      const date = addDays(mine[0].effectiveFrom, 1);
      const basic = mine[0].basicSalary + 100_000;

      const preview = await firstValueFrom(
        assignments.preview({
          employeeId: 15,
          structureId: 1,
          basicSalary: basic,
          effectiveFrom: date,
        }),
      );

      expect(preview.previous?.id).toBe(mine[0].id);
      expect(preview.previousEndsOn).toBe(mine[0].effectiveFrom);
      expect(preview.changePercent).toBeCloseTo(
        ((basic - mine[0].basicSalary) / mine[0].basicSalary) * 100,
        1,
      );
      expect(preview.gradeCode).toBe('G3');
      expect(preview.basic).toBe(basic);
      expect(preview.net).toBeCloseTo(preview.gross - preview.totalDeductions, 2);
      expect(preview.issues).toEqual([]);
      expect((await firstValueFrom(assignments.getAll())).length).toBe(count);
    });

    it('lists every broken rule in the preview, and editing a row leaves it out', async () => {
      const first = (await firstValueFrom(assignments.getAll()))
        .filter((a) => a.employeeId === 15)
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];

      const broken = await firstValueFrom(
        assignments.preview({
          employeeId: 15,
          structureId: 1,
          basicSalary: 5_000_000,
          effectiveFrom: first.effectiveFrom,
        }),
      );
      expect(broken.inBand).toBe(false);
      expect(broken.bandPosition).toBe(100);
      expect(broken.issues.map((i) => i.field)).toEqual(['basicSalary', 'effectiveFrom']);
      expect(broken.issues[0].message).toMatch(/G3 band/);

      const edit = await firstValueFrom(
        assignments.preview({
          employeeId: 15,
          structureId: 1,
          basicSalary: first.basicSalary,
          effectiveFrom: first.effectiveFrom,
          assignmentId: first.id,
        }),
      );
      expect(edit.previous).toBeNull();
      expect(edit.changePercent).toBeNull();
      expect(edit.nextEffectiveFrom).not.toBeNull();
      expect(edit.issues).toEqual([]);

      await expectError(
        firstValueFrom(
          assignments.preview({
            employeeId: 999,
            structureId: 1,
            basicSalary: 1,
            effectiveFrom: today,
          }),
        ),
        'NotFound',
      );
    });
  });

  describe('payroll periods', () => {
    const period = (year: number, month: number, overrides: Partial<PayrollRun> = {}) =>
      ({
        year,
        month,
        payDate: '',
        periodName: '',
        startDate: '',
        endDate: '',
        status: 'Draft',
        employeeCount: 0,
        totalBasic: 0,
        totalAllowances: 0,
        totalGross: 0,
        totalDeductions: 0,
        totalNet: 0,
        warnings: [],
        processedOn: null,
        approvedBy: null,
        approvedOn: null,
        paidOn: null,
        ...overrides,
      }) as Omit<PayrollRun, 'id'>;

    /** A month before the seeded periods (this month and the six before it). */
    const freeMonth = (monthsAgo: 7 | 8) => {
      const start = addMonths(monthStart, -monthsAgo);
      const [year, month] = start.split('-').map(Number);
      const name = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long' });
      return { start, year, month, name: `${name} ${year}` };
    };

    it('seeds six paid periods with payslips and one draft', async () => {
      const all = await firstValueFrom(runs.getAll());
      expect(all).toHaveLength(7);
      expect(all.filter((r) => r.status === 'Paid')).toHaveLength(6);
      const draft = await currentDraft();
      expect(draft).toMatchObject({ startDate: monthStart, employeeCount: 0, totalNet: 0 });
      expect(await slipsOf(draft.id)).toHaveLength(0);
      const paid = all.find((r) => r.status === 'Paid')!;
      expect((await slipsOf(paid.id)).length).toBe(paid.employeeCount);
    });

    it('creates a period from a year and month, rejecting future, duplicate and invalid ones', async () => {
      const year = new Date().getFullYear();
      const first = freeMonth(8);
      const second = freeMonth(7);
      const created = await firstValueFrom(runs.create(period(first.year, first.month)));
      expect(created).toMatchObject({
        periodName: first.name,
        startDate: first.start,
        endDate: endOfMonth(first.start),
        payDate: endOfMonth(first.start),
        status: 'Draft',
      });

      const dup = await expectError(
        firstValueFrom(runs.create(period(first.year, first.month))),
        'Validation',
      );
      expect(dup.fieldErrors?.['month']).toBeTruthy();
      await expectError(firstValueFrom(runs.create(period(year + 1, 1))), 'Validation'); // future
      await expectError(firstValueFrom(runs.create(period(target.year, 13))), 'Validation');
      await expectError(
        firstValueFrom(
          runs.create(period(second.year, second.month, { payDate: `${second.year - 1}-01-01` })),
        ),
        'Validation',
      );

      const edited = await firstValueFrom(
        runs.update(created.id, { month: second.month, year: second.year, payDate: '' }),
      );
      expect(edited.periodName).toBe(second.name);
      await firstValueFrom(runs.delete(created.id));
    });

    it('processes a period into payslips whose totals match, and snapshots the setup', async () => {
      const draft = await currentDraft();
      const processed = await firstValueFrom(runs.process(draft.id));
      expect(processed.status).toBe('Pending Approval');
      expect(processed.processedOn).toBe(today);
      expect(processed.employeeCount).toBeGreaterThan(55);

      const slips = await slipsOf(draft.id);
      expect(slips).toHaveLength(processed.employeeCount);
      const cents = (n: number) => Math.round(n * 100);
      expect(cents(slips.reduce((s, p) => s + p.netSalary, 0))).toBe(cents(processed.totalNet));
      expect(cents(processed.totalGross)).toBe(
        cents(processed.totalBasic + processed.totalAllowances),
      );
      for (const p of slips) {
        expect(cents(p.netSalary)).toBe(cents(p.grossSalary - p.totalDeductions));
        expect(p.periodName).toBe(draft.periodName);
        expect(p.earnings.some((l) => l.code === 'HOUSING')).toBe(true);
        expect(p.deductions.some((l) => l.code === 'TAX')).toBe(true);
      }

      // Later setup changes do not alter an issued payslip.
      const before = slips.find((p) => p.employeeCode === 'EMP001')!;
      await firstValueFrom(components.update(1, { value: 50 })); // housing 10% → 50%
      const same = await firstValueFrom(payslips.getById(before.id));
      expect(same.earnings.find((l) => l.code === 'HOUSING')?.amount).toBe(
        before.earnings.find((l) => l.code === 'HOUSING')?.amount,
      );
    });

    it('pays a salary changed in the month by the days of each salary', async () => {
      const year = Number(today.slice(0, 4)) - 2; // a whole month in the past, without a period
      const raised = `${year}-03-16`;
      const own = (await firstValueFrom(assignments.getAll())).filter((a) => a.employeeId === 15);
      const old = own.filter((a) => a.effectiveFrom <= raised).at(-1);
      const joined = (await firstValueFrom(TestBed.inject(EmployeeDataService).getById(15)))
        .joiningDate;
      expect(joined <= `${year}-03-01`).toBe(true);
      const basic = old!.basicSalary === 1_200_000 ? 1_300_000 : 1_200_000;
      await firstValueFrom(
        assignments.create({
          employeeId: 15,
          structureId: 1,
          basicSalary: basic,
          effectiveFrom: raised,
          remarks: '',
        }),
      );
      const march = await firstValueFrom(runs.create(period(year, 3)));
      await firstValueFrom(runs.process(march.id));

      const [slip] = await slipsOf(march.id, { employeeId: 15 });
      const expected = (old!.basicSalary * 15 + basic * 16) / 31;
      expect(slip.basicSalary).toBeCloseTo(expected, 2);
      expect(slip.basicNote).toBe(`15/31 days × ${old!.basicSalary} + 16/31 days × ${basic}`);
      expect(slip.earnings.find((l) => l.code === 'HOUSING')?.amount).toBeCloseTo(
        slip.basicSalary / 10,
        1,
      );
      const others = (await slipsOf(march.id)).filter((p) => p.employeeId !== 15);
      expect(others.every((p) => !p.basicNote)).toBe(true);
    });

    it('moves through approval and payment and can be reopened until paid', async () => {
      const draft = await currentDraft();
      await expectError(firstValueFrom(runs.approve(draft.id)), 'Conflict'); // not processed yet
      await expectError(firstValueFrom(runs.markPaid(draft.id)), 'Conflict');
      await expectError(firstValueFrom(runs.returnToDraft(draft.id, '')), 'Conflict');

      await firstValueFrom(runs.process(draft.id));
      await expectError(firstValueFrom(runs.process(draft.id)), 'Conflict');
      await expectError(firstValueFrom(runs.delete(draft.id)), 'Conflict');
      await expectError(firstValueFrom(runs.update(draft.id, { month: 1 })), 'Conflict');
      await expectError(firstValueFrom(runs.markPaid(draft.id)), 'Conflict'); // must be approved first

      const approved = await firstValueFrom(runs.approve(draft.id));
      expect(approved).toMatchObject({
        status: 'Approved',
        approvedBy: 'Su Myat Noe',
        approvedOn: today,
      });

      const reopened = await firstValueFrom(runs.returnToDraft(draft.id, 'Wrong allowance'));
      expect(reopened).toMatchObject({
        status: 'Draft',
        employeeCount: 0,
        totalNet: 0,
        approvedBy: null,
      });
      expect(await slipsOf(draft.id)).toHaveLength(0);

      await firstValueFrom(runs.process(draft.id));
      await firstValueFrom(runs.approve(draft.id));
      const paid = await firstValueFrom(runs.markPaid(draft.id));
      expect(paid).toMatchObject({ status: 'Paid', paidOn: today });
      await expectError(firstValueFrom(runs.returnToDraft(draft.id, '')), 'Conflict');
    });

    it('makes earlier periods finish first', async () => {
      const { year, month, name } = freeMonth(7);
      const early = await firstValueFrom(runs.create(period(year, month)));
      const draft = await currentDraft();
      const blocked = await expectError(firstValueFrom(runs.process(draft.id)), 'Conflict');
      expect(blocked.message).toContain(`Finish ${name} (Draft)`);
      await firstValueFrom(runs.delete(early.id));
      await firstValueFrom(runs.process(draft.id));
    });

    it('warns about employees without a salary assignment and skips them', async () => {
      const employees = TestBed.inject(EmployeeDataService);
      const template = await firstValueFrom(employees.getById(60));
      const { id: _id, ...model } = template;
      void _id;
      const created = await firstValueFrom(
        employees.create({
          ...model,
          employeeCode: 'EMP061',
          workEmail: 'nobody@apexhorizon.example',
          joiningDate: monthStart,
          managerId: null,
        }),
      );
      const draft = await currentDraft();
      const processed = await firstValueFrom(runs.process(draft.id));
      // The sample data pays two fictional employees in cash (Cash method): only noted.
      expect(processed.warnings).toEqual([
        expect.stringContaining('EMP061'),
        '2 payslips are paid in cash (payment method Cash, or no usable bank account).',
      ]);
      expect(await slipsOf(draft.id, { employeeId: created.id })).toHaveLength(0);
    });

    it('pays by the payment method, and Bank without a usable account in cash', async () => {
      const employees = TestBed.inject(EmployeeDataService);
      const noBank = await firstValueFrom(employees.getById(60));
      const badNumber = await firstValueFrom(employees.getById(59));
      // Fictional sample employees paid in cash: one keeps an account on file, one has none.
      const cashKeepsAccount = MOCK_EMPLOYEES.find((e) => e.firstName === 'Bo Bo')!;
      const cashNoAccount = MOCK_EMPLOYEES.find((e) => e.firstName === 'Ingyin')!;
      expect(cashKeepsAccount).toMatchObject({ paymentMethod: 'Cash' });
      expect(cashKeepsAccount.bank.accountNumber).not.toBe('');
      expect(cashNoAccount).toMatchObject({ paymentMethod: 'Cash' });
      expect(cashNoAccount.bank.accountNumber).toBe('');
      expect(noBank.paymentMethod).toBe('Bank');
      const empty = { bankName: '', branchName: '', accountName: '', accountNumber: '' };
      await firstValueFrom(employees.update(noBank.id, { bank: empty }));
      await firstValueFrom(
        employees.update(badNumber.id, { bank: { ...badNumber.bank, accountNumber: '12' } }),
      );
      const draft = await currentDraft();

      const processed = await firstValueFrom(runs.process(draft.id));

      const cash = { paymentMethod: 'Cash', bankName: null, accountMasked: null };
      const [paidInCash] = await slipsOf(draft.id, { employeeId: noBank.id });
      expect(paidInCash).toMatchObject(cash);
      const [unusable] = await slipsOf(draft.id, { employeeId: badNumber.id });
      expect(unusable).toMatchObject({
        paymentMethod: 'Cash',
        bankName: null,
        accountMasked: null,
      });
      expect(processed.warnings).toContain(
        `${badNumber.employeeCode}: the bank account number is not usable; the payslip is marked Cash.`,
      );
      expect(processed.warnings).toContain(
        `${noBank.employeeCode}: the payment method is Bank but there is no bank account; the payslip is marked Cash.`,
      );
      for (const e of [cashKeepsAccount, cashNoAccount]) {
        const [slip] = await slipsOf(draft.id, { employeeId: e.id });
        expect(slip, e.employeeCode).toMatchObject(cash);
        expect(processed.warnings.join(' ')).not.toContain(e.employeeCode);
      }
      expect(processed.warnings).toContain(
        '4 payslips are paid in cash (payment method Cash, or no usable bank account).',
      );
      const all = await slipsOf(draft.id);
      expect(all).toHaveLength(processed.employeeCount);
      expect(all.filter((p) => p.paymentMethod === 'Bank').length).toBe(all.length - 4);
    });

    it('includes approved overtime and unpaid leave from the other modules', async () => {
      const overtime = TestBed.inject(OvertimeDataService);
      const leave = TestBed.inject(LeaveApplicationDataService);
      const employeeId = 5;
      const taken = new Set(
        (await firstValueFrom(overtime.getAll()))
          .filter((o) => o.employeeId === employeeId)
          .map((o) => o.date),
      );
      const otDate = Array.from({ length: Number(today.slice(8)) }, (_, i) =>
        addDays(monthStart, i),
      ).find((d) => !taken.has(d))!;
      const ot = await firstValueFrom(
        overtime.create({
          employeeId,
          date: otDate,
          startTime: '18:00',
          endTime: '20:00',
          minutes: 0,
          reason: 'Release',
          status: 'Pending',
          requestedOn: '',
          decidedBy: null,
          decidedOn: null,
          remarks: '',
        }),
      );
      await firstValueFrom(overtime.decide(ot.id, 'Approved', ''));

      // Unpaid leave (type 6) on the first working day(s) of the month for another employee
      const holidays = new Set(
        (await firstValueFrom(TestBed.inject(HolidayDataService).getAll())).map((h) => h.date),
      );
      let start = monthStart;
      const holidays = new Set(MOCK_HOLIDAYS.map((h) => h.date));
      while ([0, 6].includes(dayOfWeek(start)) || holidays.has(start)) start = addDays(start, 1);
      const end = addDays(start, 1);
      const unpaidId = 15;
      const application = await firstValueFrom(
        leave.create({
          applicationNo: '',
          employeeId: unpaidId,
          leaveTypeId: 6,
          startDate: start,
          endDate: end,
          days: 0,
          halfDay: false,
          halfDayPeriod: null,
          reason: 'Personal',
          documentName: null,
          status: 'Draft',
          appliedOn: '',
          approverId: null,
          actionedOn: null,
          approverRemarks: null,
        }),
      );
      await firstValueFrom(leave.submit(application.id));
      await firstValueFrom(leave.decide(application.id, 'Approved', ''));
      const expectedDays = countWorkingDays(start, end, [0, 6], holidays);

      const draft = await currentDraft();
      await firstValueFrom(runs.process(draft.id));
      const overtimeSlip = (await slipsOf(draft.id, { employeeId }))[0];
      const line = overtimeSlip.earnings.find((l) => l.code === 'OT')!;
      expect(overtimeSlip.overtimeMinutes).toBeGreaterThanOrEqual(120);
      expect(line.amount).toBeGreaterThan(0);

      const unpaidSlip = (await slipsOf(draft.id, { employeeId: unpaidId }))[0];
      expect(unpaidSlip.unpaidLeaveDays).toBeGreaterThanOrEqual(expectedDays - 0.01);
      expect(unpaidSlip.deductions.find((l) => l.code === 'UL')!.amount).toBeGreaterThan(0);
    });
  });

  describe('payslips', () => {
    it('filters by period, employee and department and searches by name', async () => {
      const all = await firstValueFrom(runs.getAll());
      const latestPaid = all
        .filter((r) => r.status === 'Paid')
        .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
      const mine = await slipsOf(latestPaid.id, { employeeId: 3 });
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        employeeCode: 'EMP003',
        departmentName: 'Engineering',
        periodName: latestPaid.periodName,
      });

      const eng = await slipsOf(latestPaid.id, { departmentId: 4 });
      expect(eng.every((p) => p.departmentName === 'Engineering')).toBe(true);
      const found = (
        await firstValueFrom(
          payslips.query({
            pageIndex: 0,
            pageSize: 20,
            search: 'carter',
            filters: { runId: latestPaid.id },
          }),
        )
      ).items;
      expect(found.map((p) => p.employeeCode)).toEqual(['EMP005']);
      await expectError(firstValueFrom(payslips.getById(99999)), 'NotFound');
    });

    it('feeds the dashboard with the latest processed (not draft) period', async () => {
      const summary = (await firstValueFrom(TestBed.inject(DashboardDataService).getSummary()))
        .payroll!;
      expect(summary.status).toBe('Paid');
      const draft = await currentDraft();
      expect(summary.periodName).not.toBe(draft.periodName);
      expect(summary.totalNet).toBeGreaterThan(0);
    });
  });

  it('ends a month at the right date', () => {
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28');
  });
});
