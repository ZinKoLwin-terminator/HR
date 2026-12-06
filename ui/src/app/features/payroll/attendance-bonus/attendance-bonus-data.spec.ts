import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AppError } from '../../../core/models/common.models';
import { AttendanceBonusPolicy, PayrollRun } from '../../../core/models/payroll.models';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  AttendanceBonusPolicyDataService,
  PayItemDataService,
  PayrollRunDataService,
  SalaryComponentDataService,
} from '../../../core/services/data/payroll-data.services';
import { bonusAmountFor } from '../../../core/utilities/attendance-bonus';
import { EmployeeMockService } from '../../../mock-services/employees/employee-mock.service';
import { AttendanceBonusPolicyMockService } from '../../../mock-services/payroll/attendance-bonus-mock.service';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { addMonths } from '../../../shared/utilities/date.util';

async function failure(promise: Promise<unknown>): Promise<AppError> {
  return promise.then(
    () => {
      throw new Error('Expected an error');
    },
    (error: unknown) => error as AppError,
  );
}

describe('attendance bonus in the demo', () => {
  let items: PayItemDataService;
  let policies: AttendanceBonusPolicyDataService;
  let run: PayrollRun;
  let policy: AttendanceBonusPolicy;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    items = TestBed.inject(PayItemDataService);
    policies = TestBed.inject(AttendanceBonusPolicyDataService);
    // The current month: its payroll period is the open draft.
    run = (await firstValueFrom(TestBed.inject(PayrollRunDataService).getAll())).find(
      (r) => r.status === 'Draft',
    )!;
    policy = (await firstValueFrom(policies.getAll()))[0];
  });

  const generate = (save: boolean, year = run.year, month = run.month) =>
    firstValueFrom(items.generateAttendanceBonus(year, month, save));
  const bonusItems = async () =>
    (
      await firstValueFrom(
        items.query({
          pageIndex: 0,
          pageSize: 1000,
          filters: { year: run.year, month: run.month, componentId: policy.salaryComponentId },
        }),
      )
    ).items;

  it('starts with one fictional rule for every company, paid as an earning', async () => {
    expect(policy).toMatchObject({ companyId: null, isActive: true });
    expect(policy.tiers.map((t) => t.fromDays)).toEqual([0, 0.5, 1.5]);
    const components = await firstValueFrom(TestBed.inject(SalaryComponentDataService).getAll());
    expect(components.find((c) => c.id === policy.salaryComponentId)).toMatchObject({
      code: 'ATT-BONUS',
      type: 'Earning',
    });
  });

  it('previews the current month as provisional without saving anything', async () => {
    const preview = await generate(false);
    expect(preview.saved).toBe(false);
    expect(preview.provisional).toBe(true);
    expect(preview.rows.length).toBeGreaterThan(0);
    expect(preview.notes.some((n) => n.includes('provisional'))).toBe(true);
    for (const row of preview.rows) {
      expect(row.count).toBe(row.leave + row.absent + row.notEmployed);
      if (row.action !== 'Excluded') {
        expect(row.amount).toBe(bonusAmountFor(policy.tiers, row.count));
      }
    }
    expect(await bonusItems()).toHaveLength(0);
  });

  it('saves generated items, then finds nothing to change', async () => {
    const preview = await generate(false);
    const paid = preview.rows.filter((r) => r.action === 'New');
    expect(paid.length).toBeGreaterThan(0);

    const saved = await generate(true);
    expect(saved.saved).toBe(true);
    const generated = await bonusItems();
    expect(generated).toHaveLength(paid.length);
    const first = generated.find((i) => i.employeeId === paid[0].employeeId)!;
    expect(first).toMatchObject({
      source: 'AttendanceBonus',
      countedDays: paid[0].count,
      amount: paid[0].amount,
      note: `Attendance bonus: ${paid[0].count} day(s)`,
    });

    const again = await generate(false);
    expect(again.rows.filter((r) => ['New', 'Updated', 'Removed'].includes(r.action))).toEqual([]);
  });

  it('turns an edited generated item into a manual one that is kept', async () => {
    await generate(true);
    const item = (await bonusItems())[0];
    const edited = await firstValueFrom(
      items.update(item.id, {
        employeeId: item.employeeId,
        year: item.year,
        month: item.month,
        componentId: item.componentId,
        amount: item.amount + 1,
        note: 'Changed by HR',
      }),
    );
    expect(edited).toMatchObject({ source: 'Manual', countedDays: null });

    const again = await generate(true);
    expect(again.rows.find((r) => r.employeeId === item.employeeId)?.action).toBe('KeptManual');
    expect((await firstValueFrom(items.getById(item.id))).amount).toBe(item.amount + 1);
  });

  it('removes the generated item of an excluded job grade', async () => {
    await generate(true);
    const item = (await bonusItems())[0];
    const grade = TestBed.inject(EmployeeMockService).findById(item.employeeId)!.jobGradeId;
    await firstValueFrom(policies.update(policy.id, { ...policy, excludedJobGradeIds: [grade] }));

    const preview = await generate(false);
    const row = preview.rows.find((r) => r.employeeId === item.employeeId)!;
    expect(row).toMatchObject({ action: 'Excluded', amount: 0 });
    await generate(true);
    expect((await bonusItems()).some((i) => i.employeeId === item.employeeId)).toBe(false);
  });

  it('never changes your own item', async () => {
    const preview = await generate(false);
    const someone = preview.rows.find((r) => r.action === 'New')!;
    const user = TestBed.inject(CurrentUserService);
    vi.spyOn(user, 'current').mockReturnValue({
      ...user.current(),
      employeeId: someone.employeeId,
    });

    const saved = await generate(true);
    expect(saved.rows.find((r) => r.employeeId === someone.employeeId)?.action).toBe('Own');
    expect((await bonusItems()).some((i) => i.employeeId === someone.employeeId)).toBe(false);
  });

  it('saves only while the month is open, and never for a future month', async () => {
    await firstValueFrom(TestBed.inject(PayrollRunDataService).process(run.id));
    expect((await generate(false)).rows.length).toBeGreaterThan(0);
    const locked = await failure(generate(true));
    expect(locked.code).toBe('Conflict');
    expect(locked.message).toContain('locked');

    const next = addMonths(run.startDate, 1);
    const future = await failure(
      generate(false, Number(next.slice(0, 4)), Number(next.slice(5, 7))),
    );
    expect(future.code).toBe('Validation');
  });

  it('pays nobody while the rule is inactive or not yet effective', async () => {
    await firstValueFrom(policies.update(policy.id, { ...policy, isActive: false }));
    const inactive = await generate(false);
    expect(inactive.rows).toEqual([]);
    expect(inactive.notes[0]).toContain('No active attendance bonus rule');

    const later = addMonths(run.startDate, 1);
    await firstValueFrom(policies.update(policy.id, { ...policy, effectiveFrom: later }));
    expect((await generate(false)).rows).toEqual([]);
  });

  it('checks the rules and keeps the rule for every company', async () => {
    expect(TestBed.inject(AttendanceBonusPolicyDataService)).toBeInstanceOf(
      AttendanceBonusPolicyMockService,
    );
    const shared = await failure(firstValueFrom(policies.delete(policy.id)));
    expect(shared.code).toBe('Conflict');

    const duplicate = await failure(firstValueFrom(policies.create({ ...policy })));
    expect(duplicate.message).toContain('already exists');

    const deduction = (
      await firstValueFrom(TestBed.inject(SalaryComponentDataService).getAll())
    ).find((c) => c.type === 'Deduction')!;
    const wrong = await failure(
      firstValueFrom(policies.update(policy.id, { ...policy, salaryComponentId: deduction.id })),
    );
    expect(wrong.fieldErrors?.['salaryComponentId']).toBe('Choose an active earning component.');

    const tiers = await failure(
      firstValueFrom(
        policies.update(policy.id, { ...policy, tiers: [{ fromDays: 1, amount: 5 }] }),
      ),
    );
    expect(tiers.fieldErrors?.['tiers.0.fromDays']).toBe('The first tier starts at 0 days.');

    const own = await firstValueFrom(policies.create({ ...policy, companyId: 1 }));
    await firstValueFrom(policies.delete(own.id));
    expect(await firstValueFrom(policies.getAll())).toHaveLength(1);
  });
});
