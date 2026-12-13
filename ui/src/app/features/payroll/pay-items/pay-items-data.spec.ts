import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AppError } from '../../../core/models/common.models';
import { PayItemInput, PayrollRun } from '../../../core/models/payroll.models';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  PayItemDataService,
  PayrollRunDataService,
  SalaryComponentDataService,
} from '../../../core/services/data/payroll-data.services';
import { MOCK_PAY_ITEMS } from '../../../mock-data/payroll/pay-items.mock';
import { ActivityMockService } from '../../../mock-services/activity/activity-mock.service';
import { EmployeeMockService } from '../../../mock-services/employees/employee-mock.service';
import { PayItemMockService } from '../../../mock-services/payroll/pay-item-mock.service';
import {
  PayslipMockService,
  deductionWarnings,
} from '../../../mock-services/payroll/payroll-mock.services';
import { SalaryAssignmentMockService } from '../../../mock-services/payroll/payroll-setup-mock.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';

async function failure(promise: Promise<unknown>): Promise<AppError> {
  return promise.then(
    () => {
      throw new Error('Expected an error');
    },
    (error: unknown) => error as AppError,
  );
}

describe('monthly pay items in the demo', () => {
  let items: PayItemDataService;
  let runs: PayrollRunDataService;
  let run: PayrollRun;
  let employeeId: number;
  let plus: number;
  let minus: number;
  let meal: number;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    items = TestBed.inject(PayItemDataService);
    runs = TestBed.inject(PayrollRunDataService);
    run = (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
    const components = await firstValueFrom(TestBed.inject(SalaryComponentDataService).getAll());
    plus = components.find((c) => c.code === 'DIFF-PLUS')!.id;
    minus = components.find((c) => c.code === 'DIFF-MINUS')!.id;
    meal = components.find((c) => c.code === 'MEAL')!.id;
    const withItems = new Set(MOCK_PAY_ITEMS.map((i) => i.employeeId));
    const assignments = TestBed.inject(SalaryAssignmentMockService);
    employeeId = TestBed.inject(EmployeeMockService)
      .records()
      .find(
        (e) =>
          e.id > 20 &&
          e.employmentStatus === 'Active' &&
          !e.exitDate &&
          e.joiningDate < run.startDate &&
          !withItems.has(e.id) &&
          assignments.currentFor(e.id, run.endDate),
      )!.id;
  });

  const input = (changes: Partial<PayItemInput> = {}): PayItemInput => ({
    employeeId,
    year: run.year,
    month: run.month,
    componentId: plus,
    amount: 1000,
    note: '',
    ...changes,
  });
  const add = (changes: Partial<PayItemInput> = {}) => firstValueFrom(items.create(input(changes)));

  it('starts with fictional sample items of the draft month', async () => {
    const page = await firstValueFrom(
      items.query({ pageIndex: 0, pageSize: 50, filters: { year: run.year, month: run.month } }),
    );
    expect(page.total).toBe(MOCK_PAY_ITEMS.length);
    expect(page.items.every((i) => !i.locked)).toBe(true);
  });

  it('adds an item with the component type and keeps one per employee, month and component', async () => {
    const item = await add({ amount: 1234.5, note: '  Back pay ' });
    expect(item).toMatchObject({ componentType: 'Earning', note: 'Back pay', locked: false });

    const duplicate = await failure(add({ amount: 1 }));
    expect(duplicate).toMatchObject({
      code: 'Validation',
      fieldErrors: { componentId: expect.stringContaining('already has an item') },
    });
    // Another component of the same month is fine.
    expect((await add({ componentId: minus })).componentType).toBe('Deduction');
  });

  it('checks the amount, the note, the component and the employment', async () => {
    expect((await failure(add({ amount: 0 }))).fieldErrors).toHaveProperty('amount');
    expect((await failure(add({ amount: 1.005 }))).fieldErrors).toHaveProperty('amount');
    expect((await failure(add({ amount: 1_000_000_001 }))).fieldErrors).toHaveProperty('amount');
    expect((await failure(add({ note: 'x'.repeat(201) }))).fieldErrors).toHaveProperty('note');
    expect((await failure(add({ componentId: 999 }))).fieldErrors).toHaveProperty('componentId');
    expect((await failure(add({ employeeId: 99999 }))).fieldErrors).toHaveProperty('employeeId');
    // Before joining.
    expect((await failure(add({ year: 2001, month: 1 }))).fieldErrors).toHaveProperty('month');
  });

  it('never lets the employee of an item change and refuses your own items', async () => {
    const item = await add();
    const other = TestBed.inject(EmployeeMockService)
      .records()
      .find((e) => e.id !== employeeId)!.id;
    expect(
      (await failure(firstValueFrom(items.update(item.id, input({ employeeId: other }))))).code,
    ).toBe('Validation');

    const user = TestBed.inject(CurrentUserService);
    vi.spyOn(user, 'current').mockReturnValue({ ...user.current(), employeeId });
    expect((await failure(firstValueFrom(items.delete(item.id)))).message).toBe(
      'You cannot change your own pay items.',
    );
    expect((await failure(add({ componentId: minus }))).code).toBe('Conflict');
  });

  it('keeps amounts out of the activity feed', async () => {
    const activity = TestBed.inject(ActivityMockService);
    const spy = vi.spyOn(activity, 'record');
    await add({ amount: 4321 });
    expect(spy).toHaveBeenCalledWith('payroll', expect.stringContaining('Pay item'));
    expect(JSON.stringify(spy.mock.calls)).not.toContain('4321');
  });

  it('puts items on the payslip, locks the month once processed and opens it on return to draft', async () => {
    await add({ amount: 5000, note: 'Back pay' });
    await add({ componentId: minus, amount: 700 });
    await firstValueFrom(runs.process(run.id));

    const payslip = TestBed.inject(PayslipMockService)
      .records()
      .find((p) => p.runId === run.id && p.employeeId === employeeId)!;
    expect(payslip.earnings.find((l) => l.code === 'DIFF-PLUS')).toMatchObject({
      amount: 5000,
      basis: 'Monthly item',
    });
    expect(payslip.deductions.at(-1)).toMatchObject({ code: 'DIFF-MINUS', amount: 700 });
    expect(JSON.stringify(payslip)).not.toContain('Back pay');

    const summary = await firstValueFrom(items.summary(run.year, run.month));
    expect(summary).toMatchObject({ runStatus: 'Pending Approval', locked: true });
    expect(summary.components.find((c) => c.componentId === plus)?.amount).toBeGreaterThanOrEqual(
      5000,
    );

    const page = await firstValueFrom(
      items.query({
        pageIndex: 0,
        pageSize: 50,
        filters: { year: run.year, month: run.month, employeeId },
      }),
    );
    expect(page.items.every((i) => i.locked)).toBe(true);
    const locked = await failure(add({ componentId: meal, amount: 1 }));
    expect(locked.code).toBe('Conflict');
    expect(locked.message).toContain(
      'are locked (Pending Approval). Return the period to draft first.',
    );
    expect((await failure(firstValueFrom(items.delete(page.items[0].id)))).code).toBe('Conflict');

    await firstValueFrom(runs.returnToDraft(run.id, ''));
    await firstValueFrom(items.delete(page.items[0].id));
    expect((await firstValueFrom(items.summary(run.year, run.month))).locked).toBe(false);
  });

  it('warns about items of an employee who gets no payslip, and about heavy deductions', async () => {
    await add({ componentId: minus, amount: 900_000_000 });
    const assignments = TestBed.inject(SalaryAssignmentMockService);
    const other = TestBed.inject(EmployeeMockService)
      .records()
      .find(
        (e) =>
          e.id !== employeeId &&
          e.employmentStatus === 'Active' &&
          !e.exitDate &&
          e.joiningDate < run.startDate &&
          !assignments.currentFor(e.id, run.endDate),
      );
    if (other) await add({ employeeId: other.id });

    const processed = await firstValueFrom(runs.process(run.id));
    const code = TestBed.inject(EmployeeMockService).findById(employeeId)!.employeeCode;
    expect(
      processed.warnings.some((w) => w.startsWith(code) && w.includes('net pay is negative')),
    ).toBe(true);
    if (other) {
      expect(
        processed.warnings.some(
          (w) => w.startsWith(other.employeeCode) && w.includes('gets no payslip'),
        ),
      ).toBe(true);
    }
  });

  it('words the deduction warnings', () => {
    expect(deductionWarnings('E1 A B', 1000, 400)).toEqual([]);
    expect(deductionWarnings('E1 A B', 1000, 600)[0]).toContain('more than half of gross pay');
    expect(deductionWarnings('E1 A B', 1000, 1200)[0]).toContain('net pay is negative (-200)');
  });

  it('is the service the demo binds', () => {
    expect(items).toBeInstanceOf(PayItemMockService);
  });
});
