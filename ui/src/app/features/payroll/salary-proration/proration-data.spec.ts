import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AppError } from '../../../core/models/common.models';
import { Employee } from '../../../core/models/employee.models';
import { PayrollRun, ProrationPolicy } from '../../../core/models/payroll.models';
import {
  PayrollRunDataService,
  ProrationPolicyDataService,
} from '../../../core/services/data/payroll-data.services';
import { round2 } from '../../../core/utilities/payroll-calc';
import { EmployeeMockService } from '../../../mock-services/employees/employee-mock.service';
import { SalaryAssignmentMockService } from '../../../mock-services/payroll/payroll-setup-mock.services';
import { PayslipMockService } from '../../../mock-services/payroll/payroll-mock.services';
import { ProrationPolicyMockService } from '../../../mock-services/payroll/proration-mock.service';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import {
  addDays,
  addMonths,
  diffInDays,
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

describe('salary proration in the demo', () => {
  const start = startOfMonth(todayIso());
  let policies: ProrationPolicyDataService;
  let policy: ProrationPolicy;
  let run: PayrollRun;
  let joinerId: number;
  let fullId: number;
  let periodDays: number;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    policies = TestBed.inject(ProrationPolicyDataService);
    policy = (await firstValueFrom(policies.getAll()))[0];
    run = (await firstValueFrom(TestBed.inject(PayrollRunDataService).getAll())).find(
      (r) => r.status === 'Draft',
    )!;
    periodDays = diffInDays(run.startDate, run.endDate) + 1;
    const assignments = TestBed.inject(SalaryAssignmentMockService);
    const [joiner, full] = TestBed.inject(EmployeeMockService)
      .records()
      .filter(
        (e) =>
          e.id > 5 &&
          e.employmentStatus === 'Active' &&
          e.joiningDate < run.startDate &&
          !e.exitDate &&
          !!assignments.currentFor(e.id, run.endDate),
      );
    joinerId = joiner.id;
    fullId = full.id;
    // The joiner starts on the fifth day from the end of the month: 5 days employed.
    storeOf(TestBed.inject(EmployeeMockService)).update((items) =>
      items.map((e) =>
        (e as Employee).id === joinerId ? { ...e, joiningDate: addDays(run.endDate, -4) } : e,
      ),
    );
  });

  const process = () => firstValueFrom(TestBed.inject(PayrollRunDataService).process(run.id));
  const payslipOf = (employeeId: number) =>
    TestBed.inject(PayslipMockService)
      .records()
      .find((p) => p.runId === run.id && p.employeeId === employeeId)!;
  const basicOf = (employeeId: number) =>
    TestBed.inject(SalaryAssignmentMockService).currentFor(employeeId, run.endDate)!.basicSalary;
  const turnOn = (changes: Partial<ProrationPolicy> = {}) =>
    firstValueFrom(policies.update(policy.id, { ...policy, effectiveFrom: start, ...changes }));

  it('starts with one fictional rule for every company that begins next month', () => {
    expect(TestBed.inject(ProrationPolicyDataService)).toBeInstanceOf(ProrationPolicyMockService);
    expect(policy).toMatchObject({
      companyId: null,
      isActive: true,
      effectiveFrom: addMonths(start, 1),
      method: 'FixedDays',
      fixedDays: 30,
    });
  });

  it('prorates by calendar days before the rule starts', async () => {
    await process();
    const slip = payslipOf(joinerId);
    expect(slip.daysEmployed).toBe(5);
    expect(slip.basicSalary).toBe(round2(basicOf(joinerId) * (5 / periodDays)));
    expect(slip.earnings.some((l) => l.basis.includes('not employed'))).toBe(false);
  });

  it('prorates a part month on the fixed month once the rule applies, as the API does', async () => {
    await turnOn();
    await process();
    const notEmployed = periodDays - 5;
    const slip = payslipOf(joinerId);
    expect(slip.basicSalary).toBe(round2((basicOf(joinerId) * (30 - notEmployed)) / 30));
    expect(slip.periodDays).toBe(periodDays);
    for (const line of slip.earnings.filter((l) => l.basis.startsWith('Fixed '))) {
      expect(line.basis).toMatch(new RegExp(`, ${notEmployed} of 30 days not employed$`));
    }
    // A full month is the full basic, whatever the length of the month.
    expect(payslipOf(fullId).basicSalary).toBe(basicOf(fullId));
  });

  it('follows the company rule over the rule for every company', async () => {
    await turnOn();
    const companyId = TestBed.inject(EmployeeMockService).findById(joinerId)!.companyId;
    await firstValueFrom(
      policies.create({ ...policy, companyId, method: 'CalendarDays', effectiveFrom: start }),
    );
    await process();
    expect(payslipOf(joinerId).basicSalary).toBe(round2(basicOf(joinerId) * (5 / periodDays)));
  });

  it('checks the rules and keeps the rule for every company', async () => {
    const shared = await failure(firstValueFrom(policies.delete(policy.id)));
    expect(shared.code).toBe('Conflict');
    const duplicate = await failure(firstValueFrom(policies.create({ ...policy })));
    expect(duplicate.message).toContain('already exists');
    const days = await failure(turnOn({ fixedDays: 27 }));
    expect(days.fieldErrors?.['fixedDays']).toBe('Enter the days from 28 to 31.');

    const calendar = await turnOn({ method: 'CalendarDays', fixedDays: 30 });
    expect(calendar.fixedDays).toBeNull();
    const own = await firstValueFrom(policies.create({ ...policy, companyId: 1 }));
    await firstValueFrom(policies.delete(own.id));
    expect(await firstValueFrom(policies.getAll())).toHaveLength(1);
  });
});
