import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { Entity, PagedResult, PageRequest } from '../../core/models/common.models';
import { Employee, fullName } from '../../core/models/employee.models';
import {
  Fine,
  FINE_STATES,
  FineApproval,
  FineFilter,
  FineGeneration,
  FineGenerationAction,
  FineGenerationRow,
  FineInput,
  FineIssue,
  FinePolicy,
  FineStaffRow,
  FineState,
  FineStateTotal,
  FineType,
  MyFine,
  MyFineTotals,
} from '../../core/models/fine.models';
import { hasDates } from '../../core/models/leave.models';
import { PayLine, PayrollRun } from '../../core/models/payroll.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  FineDataService,
  FinePolicyDataService,
  FineTypeDataService,
  MyFineDataService,
} from '../../core/services/data/fine-data.services';
import { lateMinutesFor } from '../../core/utilities/attendance-calc';
import {
  FineCharge,
  LateDay,
  fineForDay,
  fineLimit,
  fineRoom,
  policyErrors,
  policyFor,
  settleFines,
} from '../../core/utilities/fines';
import { holidayDatesByCompany } from '../../core/utilities/holiday-scope';
import { periodWorkingDays, round2 } from '../../core/utilities/payroll-calc';
import { salaryOn } from '../../core/utilities/salary-timeline';
import { MOCK_FINE_POLICIES, MOCK_FINE_TYPES } from '../../mock-data/payroll/fines.mock';
import { endOfMonth, todayIso } from '../../shared/utilities/date.util';
import { paginate } from '../../shared/utilities/query.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import {
  AttendanceRecordMockService,
  HolidayMockService,
  ShiftMockService,
} from '../attendance/attendance-mock.services';
import { AttendanceAdjustmentMockService } from '../attendance/attendance-workflow-mock.services';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { LeaveApplicationMockService } from '../leave/leave-mock.services';
import { mockError, mockResponse } from '../mock-response';
import {
  CompanyMockService,
  DepartmentMockService,
} from '../organization/organization-mock.services';
import { persistedSignal } from '../persistence';
import { PayrollRunMockService } from './payroll-mock.services';
import { SalaryAssignmentMockService } from './payroll-setup-mock.services';

const REASON_MAX_LENGTH = 200;
const MAX_BULK = 1000;

type StoredStatus = 'Pending' | 'Approved' | 'Rejected' | 'Waived';

/** A fine as kept; the names and the state of {@link Fine} are worked out when it is read. */
interface StoredFine extends Entity {
  employeeId: number;
  fineTypeId: number;
  date: string;
  amount: number;
  reason: string;
  lateMinutes: number | null;
  ruleText: string;
  status: StoredStatus;
  decidedBy: string | null;
  decidedOn: string | null;
  decisionReason: string | null;
  /** What payroll periods took of it. */
  charges: (FineCharge & { runId: number })[];
}

const UNDECIDED = { decidedBy: null, decidedOn: null, decisionReason: null } as const;

const remainingOf = (f: StoredFine) =>
  round2(f.amount - f.charges.reduce((sum, c) => sum + c.amount + c.dropped, 0));

@Injectable({ providedIn: 'root' })
export class FineTypeMockService
  extends InMemoryCrudService<FineType>
  implements FineTypeDataService
{
  private readonly injector = inject(Injector);
  protected readonly entityLabel = 'Fine type';
  protected readonly activityCategory = 'payroll';
  protected override readonly searchFields = ['code', 'name'] as const;
  protected override readonly codeFields = ['code'] as const;

  constructor() {
    // Also there in empty-data mode: the attendance type is built in.
    super(MOCK_FINE_TYPES, 'fine_types', MOCK_FINE_TYPES);
  }

  protected override describe(entity: FineType): string {
    return entity.name;
  }

  protected override prepare(candidate: FineType, isNew: boolean): void {
    candidate.kind = isNew ? 'Manual' : this.require(candidate.id).kind;
    candidate.approvalReference = candidate.approvalReference?.trim() ?? '';
    candidate.approvalDate ||= null;
    candidate.defaultAmount ??= null;
  }

  protected override validate(candidate: FineType): void {
    this.ensureUnique(candidate, 'code', 'Fine code');
    if (candidate.defaultAmount !== null && !(candidate.defaultAmount > 0)) {
      this.validationError('Must be greater than 0.', { defaultAmount: 'Must be greater than 0.' });
    }
    if (candidate.approvalReference && !candidate.approvalDate) {
      this.validationError('Enter the approval date as well.', {
        approvalDate: 'Enter the approval date as well.',
      });
    }
    if (!candidate.approvalReference && candidate.approvalDate) {
      this.validationError('Enter the approval number as well.', {
        approvalReference: 'Enter the approval number as well.',
      });
    }
  }

  protected override beforeDelete(entity: FineType): void {
    if (entity.kind === 'Attendance') {
      this.conflictError('The attendance fine type cannot be deleted. Deactivate it instead.');
    }
    const used = this.injector.get(FineMockService).countOfType(entity.id);
    this.ensureNotReferenced(entity.name, [['fine(s)', used]]);
  }
}

@Injectable({ providedIn: 'root' })
export class FinePolicyMockService
  extends InMemoryCrudService<FinePolicy>
  implements FinePolicyDataService
{
  private readonly companies = inject(CompanyMockService);
  protected readonly entityLabel = 'Attendance fine rule';
  protected readonly activityCategory = 'payroll';

  constructor() {
    super(MOCK_FINE_POLICIES, 'fine_policies', MOCK_FINE_POLICIES);
  }

  forCompany(companyId: number): FinePolicy | null {
    return policyFor(this.store(), companyId);
  }

  protected override describe(entity: FinePolicy): string {
    const company = entity.companyId === null ? null : this.companies.findById(entity.companyId);
    return `${company?.name ?? 'All companies'} (${entity.mode})`;
  }

  protected override prepare(candidate: FinePolicy): void {
    candidate.tiers = candidate.tiers.map((t) => ({
      ...t,
      value: t.method === 'ProRata' ? 0 : t.value,
    }));
  }

  protected override validate(candidate: FinePolicy): void {
    const { companyId } = candidate;
    if (companyId !== null && !this.companies.findById(companyId)) {
      this.validationError(`Company #${companyId} was not found.`);
    }
    if (this.store().some((p) => p.id !== candidate.id && p.companyId === companyId)) {
      this.validationError('An attendance fine rule already exists for this scope.');
    }
    const errors = policyErrors(candidate);
    if (Object.keys(errors).length > 0) {
      this.validationError('Please fix the highlighted fields.', errors);
    }
  }

  protected override beforeDelete(entity: FinePolicy): void {
    if (entity.companyId === null) {
      this.conflictError('The rule for every company cannot be deleted. Turn it off instead.');
    }
  }
}

/** Which days of an employee are late for fines. */
@Injectable({ providedIn: 'root' })
export class FineDaysMockService {
  private readonly attendance = inject(AttendanceRecordMockService);
  private readonly adjustments = inject(AttendanceAdjustmentMockService);
  private readonly shifts = inject(ShiftMockService);
  private readonly leaves = inject(LeaveApplicationMockService);

  /**
   * Late days from `from` to `to`. Left out: days whose status is not a late one (e.g. approved as
   * Present), days off, and days of approved leave; after morning leave, late counts from the second
   * half of the shift. Half-day leave without its half is left out too, with a note.
   */
  collect(employeeId: number, from: string, to: string): { days: LateDay[]; notes: string[] } {
    const days: LateDay[] = [];
    const notes: string[] = [];
    const leaves = this.leaves
      .records()
      .filter((l) => l.employeeId === employeeId && l.status === 'Approved')
      .filter(hasDates);
    const records = this.attendance
      .records()
      .filter(
        (r) =>
          r.employeeId === employeeId &&
          r.date >= from &&
          r.date <= to &&
          r.lateMinutes > 0 &&
          (r.status === 'Late' || r.status === 'Half Day'),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    for (const record of records) {
      if (this.attendance.dayOffOf(record)) continue;
      const leave = leaves.find((l) => l.startDate <= record.date && l.endDate >= record.date);
      let lateMinutes = record.lateMinutes;
      if (leave) {
        if (!leave.halfDay) continue;
        if (!leave.halfDayPeriod) {
          notes.push(
            `${record.date}: half-day leave ${leave.applicationNo} does not say which half, so the day is not fined.`,
          );
          continue;
        }
        const shift = this.shifts.findById(record.shiftId ?? -1);
        if (shift && record.checkIn) {
          lateMinutes = lateMinutesFor(shift, record.checkIn, leave.halfDayPeriod);
        }
      }
      if (lateMinutes > 0) days.push({ date: record.date, lateMinutes });
    }
    return { days, notes };
  }

  isDisputed(employeeId: number, date: string): boolean {
    return this.adjustments
      .records()
      .some((a) => a.employeeId === employeeId && a.date === date && a.status === 'Pending');
  }
}

/** The fines of the employees (the rules of the API's FineHandler, FineGenerator and DueFines). */
@Injectable({ providedIn: 'root' })
export class FineMockService implements FineDataService {
  private readonly injector = inject(Injector);
  private readonly types = inject(FineTypeMockService);
  private readonly policies = inject(FinePolicyMockService);
  private readonly days = inject(FineDaysMockService);
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly assignments = inject(SalaryAssignmentMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly user = inject(CurrentUserService);
  private readonly activity = inject(ActivityMockService);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly store = persistedSignal<StoredFine[]>('fines', () => []);

  // ---- Reading ---------------------------------------------------------------------------

  query(request: PageRequest<FineFilter>): Observable<PagedResult<Fine>> {
    return this.respond(() => {
      const filters = request.filters ?? {};
      const rows = this.rows(request.search ?? '', filters).filter(
        (f) => !filters.state || f.state === filters.state,
      );
      const sign = request.sort?.direction === 'asc' ? 1 : -1;
      const key = request.sort?.active;
      rows.sort((a, b) => {
        const order =
          key === 'amount'
            ? a.amount - b.amount
            : key === 'employeeName'
              ? a.employeeName.localeCompare(b.employeeName)
              : a.date.localeCompare(b.date);
        return order * sign || a.id - b.id;
      });
      return paginate(rows, request.pageIndex, request.pageSize);
    });
  }

  summary(search: string, filters: Partial<FineFilter>): Observable<FineStateTotal[]> {
    return this.respond(() => {
      const rows = this.rows(search, filters);
      return FINE_STATES.map((state) => {
        const of = rows.filter((f) => f.state === state);
        return { state, count: of.length, amount: round2(sum(of, (f) => f.amount)) };
      });
    });
  }

  byEmployee(search: string, filters: Partial<FineFilter>): Observable<FineStaffRow[]> {
    return this.respond(() => {
      const groups = new Map<number, Fine[]>();
      for (const f of this.rows(search, filters)) {
        if (f.state === 'Waived' || f.state === 'Rejected') continue;
        groups.set(f.employeeId, [...(groups.get(f.employeeId) ?? []), f]);
      }
      return [...groups.values()]
        .map((list) => ({
          employeeId: list[0].employeeId,
          employeeCode: list[0].employeeCode,
          employeeName: list[0].employeeName,
          departmentName: list[0].departmentName,
          count: list.length,
          pending: list.filter((f) => f.state === 'Pending').length,
          amount: round2(sum(list, (f) => f.amount)),
          charged: round2(sum(list, (f) => f.charged)),
          remaining: round2(sum(list, (f) => f.remaining)),
        }))
        .sort((a, b) => b.remaining - a.remaining || a.employeeCode.localeCompare(b.employeeCode));
    });
  }

  // ---- Entering and deciding -------------------------------------------------------------

  create(input: FineInput): Observable<Fine> {
    return this.respond(() => {
      const employee = this.employees.findById(input.employeeId);
      if (!employee) {
        throw mockError('Validation', 'Choose an employee.', { employeeId: 'Choose an employee.' });
      }
      this.ensureNotOwn(employee.id);
      this.check(input, true);
      const fine: StoredFine = {
        ...UNDECIDED,
        id: this.nextId(),
        employeeId: employee.id,
        ...this.fields(input),
        lateMinutes: null,
        ruleText: '',
        status: 'Pending',
        charges: [],
      };
      this.store.update((items) => [...items, fine]);
      this.log(`Fine "${this.subject(fine)}" created`);
      return this.toFine(fine);
    });
  }

  update(id: number, input: FineInput): Observable<Fine> {
    return this.respond(() => {
      const fine = this.require(id);
      this.ensureNotOwn(fine.employeeId);
      this.ensureManual(fine);
      this.ensurePending(fine, 'changed');
      this.check(input, input.fineTypeId !== fine.fineTypeId);
      const updated = this.replace({ ...fine, ...this.fields(input) });
      this.log(`Fine "${this.subject(updated)}" updated`);
      return this.toFine(updated);
    });
  }

  delete(id: number): Observable<void> {
    return this.respond(() => {
      const fine = this.require(id);
      this.ensureNotOwn(fine.employeeId);
      this.ensureManual(fine);
      this.ensurePending(fine, 'deleted');
      this.store.update((items) => items.filter((f) => f.id !== id));
      this.log(`Fine "${this.subject(fine)}" deleted`);
    });
  }

  approve(ids: readonly number[]): Observable<FineApproval> {
    return this.respond(() => {
      const wanted = new Set(ids);
      if (wanted.size === 0 || wanted.size > MAX_BULK) {
        throw mockError('Validation', `Choose from 1 to ${MAX_BULK} fines.`);
      }
      const chosen = this.store().filter((f) => wanted.has(f.id));
      if (!chosen.length) throw mockError('NotFound', 'These fines were not found.');
      const result: FineApproval = { approved: 0, skipped: [] };
      for (const fine of chosen) {
        const reason =
          fine.employeeId === this.user.current().employeeId
            ? 'Your own fine.'
            : fine.lateMinutes !== null && this.days.isDisputed(fine.employeeId, fine.date)
              ? 'An attendance adjustment of the day is undecided.'
              : fine.status !== 'Pending'
                ? `Only a pending fine can be approved (this one is ${fine.status}).`
                : null;
        if (reason) {
          const employeeCode = this.employees.findById(fine.employeeId)?.employeeCode ?? '—';
          result.skipped.push({ id: fine.id, employeeCode, date: fine.date, reason });
        } else {
          this.replace({ ...fine, status: 'Approved', ...this.decision(null) });
          result.approved++;
        }
      }
      if (result.approved) this.log(`${result.approved} fine(s) approved`);
      return result;
    });
  }

  reject(id: number, reason: string): Observable<Fine> {
    return this.decide(id, 'rejected', (fine) => {
      this.ensurePending(fine, 'rejected');
      return { ...fine, status: 'Rejected', ...this.decision(this.reasonOf(reason)) };
    });
  }

  waive(id: number, reason: string): Observable<Fine> {
    return this.decide(id, 'waived', (fine) => {
      if (fine.status !== 'Pending' && fine.status !== 'Approved') {
        throw mockError(
          'Conflict',
          `Only a pending or approved fine can be waived (this one is ${fine.status}).`,
        );
      }
      this.ensureNotCharged(fine);
      return { ...fine, status: 'Waived', ...this.decision(this.reasonOf(reason)) };
    });
  }

  reopen(id: number): Observable<Fine> {
    return this.decide(id, 'reopened', (fine) => {
      if (fine.status === 'Pending') throw mockError('Conflict', 'This fine is already pending.');
      this.ensureNotCharged(fine);
      return { ...fine, status: 'Pending', ...UNDECIDED };
    });
  }

  // ---- Attendance fines ------------------------------------------------------------------

  generate(year: number, month: number, save: boolean): Observable<FineGeneration> {
    return this.respond(() => {
      const start = `${year}-${String(month).padStart(2, '0')}-01`;
      const today = todayIso();
      if (!(month >= 1 && month <= 12) || start > today) {
        throw mockError('Validation', 'Choose the current or an earlier month.', {
          month: 'Choose the current or an earlier month.',
        });
      }
      const type = this.types.records().find((t) => t.kind === 'Attendance');
      if (type?.status !== 'Active') {
        throw mockError('Conflict', 'The attendance fine type is not active.');
      }
      const monthEnd = endOfMonth(start);
      const end = monthEnd < today ? monthEnd : today;
      const rows: FineGenerationRow[] = [];
      const notes: string[] = [];
      let changed = 0;
      const staff = this.employees
        .records()
        .filter((e) => e.joiningDate <= end && (!e.exitDate || e.exitDate >= start))
        .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
      for (const e of staff) {
        const policy = this.policies.forCompany(e.companyId);
        if (!policy || policy.mode === 'Off' || policy.effectiveFrom > end) continue;
        const from = [start, policy.effectiveFrom, e.joiningDate].sort().at(-1)!;
        const to = e.exitDate && e.exitDate < end ? e.exitDate : end;
        const late = this.days.collect(e.id, from, to);
        notes.push(...late.notes.map((n) => `${e.employeeCode} ${n}`));
        const salaries = this.assignments.ownOf(e.id).filter((a) => a.effectiveFrom <= monthEnd);
        if (late.days.length && !salaries.length) {
          notes.push(`${e.employeeCode} has no salary assignment, so daily pay counts as 0.`);
        }
        const workingDays = periodWorkingDays(
          start,
          monthEnd,
          holidayDatesByCompany(this.holidays.records())(e.companyId),
          this.weekendDays,
        );
        // Daily pay is that of the salary in force on the late day.
        const rateOn = (date: string) => ({
          basicSalary: salaryOn(salaries, date)?.basicSalary ?? 0,
          workingDays,
        });
        changed += this.reconcile(e, policy, type, late.days, rateOn, [start, end], save, rows);
      }
      if (save && changed) this.log(`Attendance fines of ${start.slice(0, 7)} generated`);
      return { saved: save, rows, notes };
    });
  }

  private reconcile(
    employee: Employee,
    policy: FinePolicy,
    type: FineType,
    late: readonly LateDay[],
    rateOn: (date: string) => { basicSalary: number; workingDays: number },
    [start, end]: [string, string],
    save: boolean,
    rows: FineGenerationRow[],
  ): number {
    const keep = save && policy.mode === 'On';
    const preview = policy.mode === 'Preview';
    const existing = new Map(
      this.store()
        .filter(
          (f) =>
            f.employeeId === employee.id &&
            f.lateMinutes !== null &&
            f.date >= start &&
            f.date <= end,
        )
        .map((f) => [f.date, f]),
    );
    let free = policy.freeOccurrences;
    let changed = 0;
    const add = (day: LateDay, amount: number, rule: string, action: FineGenerationAction) =>
      rows.push({
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        employeeName: fullName(employee),
        date: day.date,
        lateMinutes: day.lateMinutes,
        amount,
        ruleText: rule,
        action,
        disputed: this.days.isDisputed(employee.id, day.date),
      });

    for (const day of late) {
      const fine = existing.get(day.date);
      existing.delete(day.date);
      const worked = fineForDay(policy.tiers, day.lateMinutes, rateOn(day.date));
      const dismissed = fine?.status === 'Waived' || fine?.status === 'Rejected';
      const isFree = !dismissed && free-- > 0;
      const amount = isFree ? 0 : worked.amount;
      const action = preview
        ? isFree
          ? 'Free'
          : 'Preview'
        : actionFor(fine, day, amount, worked.rule, isFree);
      if (keep && action === 'New') {
        const created: StoredFine = {
          ...UNDECIDED,
          id: this.nextId(),
          employeeId: employee.id,
          fineTypeId: type.id,
          date: day.date,
          amount,
          reason: '',
          lateMinutes: day.lateMinutes,
          ruleText: worked.rule,
          status: 'Pending',
          charges: [],
        };
        this.store.update((items) => [...items, created]);
      } else if (keep && action === 'Updated') {
        this.replace({
          ...fine!,
          amount,
          lateMinutes: day.lateMinutes,
          ruleText: worked.rule,
        });
      } else if (keep && action === 'Removed') {
        this.store.update((items) => items.filter((f) => f.id !== fine!.id));
      }
      if (keep && ['New', 'Updated', 'Removed'].includes(action)) changed++;
      add(day, amount, isFree ? 'Free day' : worked.rule, action);
    }

    // What is left has no late day any more.
    for (const fine of existing.values()) {
      if (fine.status !== 'Pending' && fine.status !== 'Approved') continue;
      const action = preview ? 'Preview' : fine.status === 'Pending' ? 'Removed' : 'Differs';
      if (keep && action === 'Removed') {
        this.store.update((items) => items.filter((f) => f.id !== fine.id));
        changed++;
      }
      add({ date: fine.date, lateMinutes: 0 }, fine.amount, fine.ruleText, action);
    }
    return changed;
  }

  // ---- Payroll (for the payroll mock only) -------------------------------------------------

  issues(runId: number): Observable<FineIssue[]> {
    return this.respond(() =>
      this.issuesNow(this.injector.get(PayrollRunMockService).findById(runId)),
    );
  }

  /** Attendance fines a period deducts that are disputed, or that the attendance no longer supports. */
  issuesNow(run: PayrollRun | undefined): FineIssue[] {
    if (!run) throw mockError('NotFound', 'Payroll period not found.');
    if (run.status !== 'Pending Approval') return [];
    return this.store()
      .filter((f) => f.lateMinutes !== null && f.charges.some((c) => c.runId === run.id))
      .sort((a, b) => a.date.localeCompare(b.date))
      .flatMap((f) => {
        const [now] = this.days.collect(f.employeeId, f.date, f.date).days;
        const kind =
          now?.lateMinutes !== f.lateMinutes
            ? ('Changed' as const)
            : this.days.isDisputed(f.employeeId, f.date)
              ? ('Pending' as const)
              : null;
        const employee = this.employees.findById(f.employeeId);
        return kind && employee
          ? [
              {
                fineId: f.id,
                employeeCode: employee.employeeCode,
                employeeName: fullName(employee),
                date: f.date,
                kind,
              },
            ]
          : [];
      });
  }

  /** Notes for the run: pending fines of the period, and types without an approval. */
  payrollWarnings(run: PayrollRun): string[] {
    const warnings: string[] = [];
    const pending = this.store().filter(
      (f) => f.status === 'Pending' && f.date >= run.startDate && f.date <= run.endDate,
    ).length;
    if (pending) {
      warnings.push(`${pending} fine(s) of this period are still pending and were not deducted.`);
    }
    for (const type of this.types.records().filter((t) => !t.approvalReference)) {
      const count = this.due(run.endDate).filter((f) => f.fineTypeId === type.id).length;
      if (count) {
        warnings.push(
          `${count} approved fine(s) of type ${type.code} were not deducted: the type has no approval number.`,
        );
      }
    }
    return warnings;
  }

  /** Charges the employee's due fines to the period and returns the payslip lines. */
  charge(
    run: PayrollRun,
    employee: Employee,
    pay: { basic: number; gross: number; totalDeductions: number },
  ): PayLine[] {
    const types = new Map(this.types.records().map((t) => [t.id, t]));
    const due = this.due(run.endDate)
      .filter((f) => f.employeeId === employee.id && types.get(f.fineTypeId)?.approvalReference)
      .map((f) => ({ ...f, remaining: remainingOf(f) }));
    const cap = this.policies.forCompany(employee.companyId)?.capPercent ?? null;
    const { lines, charges } = settleFines(due, types, fineRoom(pay), fineLimit(pay, cap));
    for (const charge of charges) {
      const fine = this.require(charge.fineId);
      this.replace({ ...fine, charges: [...fine.charges, { ...charge, runId: run.id }] });
    }
    return lines;
  }

  releaseCharges(runId: number): void {
    this.store.update((items) =>
      items.map((f) =>
        f.charges.some((c) => c.runId === runId)
          ? { ...f, charges: f.charges.filter((c) => c.runId !== runId) }
          : f,
      ),
    );
  }

  countOfType(typeId: number): number {
    return this.store().filter((f) => f.fineTypeId === typeId).length;
  }

  // ---- My fines (for the self-service mock only) --------------------------------------------

  /** The employee's own fines, newest first: a period counts only once it is approved or paid. */
  ownFines(employeeId: number): MyFine[] {
    const runs = this.injector.get(PayrollRunMockService);
    return this.store()
      .filter((f) => f.employeeId === employeeId && f.status !== 'Rejected')
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
      .map((f) => {
        const statusOf = (c: { runId: number }) => runs.findById(c.runId)?.status;
        const released = f.charges.filter((c) => ['Approved', 'Paid'].includes(statusOf(c) ?? ''));
        const deducted = round2(sum(released, (c) => c.amount));
        const left = round2(f.amount - deducted - sum(released, (c) => c.dropped));
        const state: FineState =
          f.status !== 'Approved'
            ? f.status
            : released.some((c) => statusOf(c) === 'Approved')
              ? 'In payroll'
              : left <= 0
                ? 'Deducted'
                : 'Approved';
        return {
          id: f.id,
          typeName: this.types.findById(f.fineTypeId)?.name ?? '—',
          date: f.date,
          amount: f.amount,
          reason: f.reason,
          lateMinutes: f.lateMinutes,
          ruleText: f.ruleText,
          state,
          deducted,
          remaining: f.status === 'Waived' ? 0 : left,
          decisionReason: f.decisionReason,
        };
      });
  }

  // ---- Helpers ---------------------------------------------------------------------------

  private due(end: string): StoredFine[] {
    return this.store().filter(
      (f) => f.status === 'Approved' && f.date <= end && remainingOf(f) > 0,
    );
  }

  private rows(search: string, filters: Partial<FineFilter>): Fine[] {
    const term = search.trim().toLowerCase();
    return this.store()
      .map((f) => this.toFine(f))
      .filter(
        (f) =>
          (filters.employeeId == null || f.employeeId === filters.employeeId) &&
          (filters.fineTypeId == null || f.fineTypeId === filters.fineTypeId) &&
          (filters.departmentId == null || f.departmentId === filters.departmentId) &&
          (filters.companyId == null ||
            this.employees.findById(f.employeeId)?.companyId === filters.companyId) &&
          (!filters.dateFrom || f.date >= filters.dateFrom) &&
          (!filters.dateTo || f.date <= filters.dateTo) &&
          (!term ||
            f.employeeName.toLowerCase().includes(term) ||
            f.employeeCode.toLowerCase().includes(term)),
      );
  }

  private toFine(f: StoredFine): Fine {
    const employee = this.employees.findById(f.employeeId);
    const type = this.types.findById(f.fineTypeId);
    const { charges, ...rest } = f;
    const departmentId = employee?.departmentId ?? 0;
    return {
      ...rest,
      employeeCode: employee?.employeeCode ?? '—',
      employeeName: employee ? fullName(employee) : `Employee #${f.employeeId}`,
      departmentId,
      departmentName: this.departments.findById(departmentId)?.name ?? '—',
      typeCode: type?.code ?? '—',
      typeName: type?.name ?? '—',
      state: this.stateOf(f),
      charged: round2(sum(charges, (c) => c.amount)),
      dropped: round2(sum(charges, (c) => c.dropped)),
      remaining: remainingOf(f),
    };
  }

  private stateOf(f: StoredFine): FineState {
    if (f.status !== 'Approved') return f.status;
    const runs = this.injector.get(PayrollRunMockService);
    if (f.charges.some((c) => runs.findById(c.runId)?.status !== 'Paid')) return 'In payroll';
    return remainingOf(f) <= 0 ? 'Deducted' : 'Approved';
  }

  private fields(input: FineInput) {
    const { fineTypeId, date } = input;
    return { fineTypeId, date, amount: round2(input.amount), reason: input.reason.trim() };
  }

  private check(input: FineInput, mustBeActive: boolean): void {
    const errors: Record<string, string> = {};
    const type = this.types.findById(input.fineTypeId);
    if (type?.kind !== 'Manual' || (mustBeActive && type.status !== 'Active')) {
      errors['fineTypeId'] = 'Choose an active fine type.';
    }
    if (!input.date) errors['date'] = 'Choose a date.';
    else if (input.date > todayIso()) errors['date'] = 'The date cannot be in the future.';
    if (!(input.amount > 0)) errors['amount'] = 'Must be greater than 0.';
    const reason = input.reason?.trim() ?? '';
    if (!reason || reason.length > REASON_MAX_LENGTH) {
      errors['reason'] = `Give a reason of at most ${REASON_MAX_LENGTH} characters.`;
    }
    const [first] = Object.values(errors);
    if (first) throw mockError('Validation', first, errors);
  }

  private decide(
    id: number,
    action: string,
    change: (fine: StoredFine) => StoredFine,
  ): Observable<Fine> {
    return this.respond(() => {
      const fine = this.require(id);
      this.ensureNotOwn(fine.employeeId);
      const updated = this.replace(change(fine));
      this.log(`Fine of ${this.subject(updated)} ${action}`);
      return this.toFine(updated);
    });
  }

  private decision(reason: string | null) {
    return {
      decidedBy: this.user.current().displayName,
      decidedOn: todayIso(),
      decisionReason: reason,
    };
  }

  private reasonOf(reason: string): string {
    const text = reason.trim();
    if (!text || text.length > REASON_MAX_LENGTH) {
      const message = `Give a reason of at most ${REASON_MAX_LENGTH} characters.`;
      throw mockError('Validation', message, { reason: message });
    }
    return text;
  }

  private ensureNotOwn(employeeId: number): void {
    if (employeeId === this.user.current().employeeId) {
      throw mockError('Conflict', 'You cannot change or decide your own fines.');
    }
  }

  private ensureManual(fine: StoredFine): void {
    if (fine.lateMinutes !== null) {
      throw mockError(
        'Conflict',
        'A fine worked out from attendance is changed by generating again.',
      );
    }
  }

  private ensurePending(fine: StoredFine, action: string): void {
    if (fine.status !== 'Pending') {
      throw mockError(
        'Conflict',
        `Only a pending fine can be ${action} (this one is ${fine.status}).`,
      );
    }
  }

  private ensureNotCharged(fine: StoredFine): void {
    if (fine.charges.length) {
      throw mockError(
        'Conflict',
        'This fine is in a payroll period. Return the period to draft first.',
      );
    }
  }

  private require(id: number): StoredFine {
    const fine = this.store().find((f) => f.id === id);
    if (!fine) throw mockError('NotFound', `Fine #${id} was not found.`);
    return fine;
  }

  private replace(fine: StoredFine): StoredFine {
    this.store.update((items) => items.map((f) => (f.id === fine.id ? fine : f)));
    return fine;
  }

  private nextId(): number {
    return this.store().reduce((max, f) => Math.max(max, f.id), 0) + 1;
  }

  private subject(fine: StoredFine): string {
    return `${this.employees.findById(fine.employeeId)?.employeeCode ?? '—'} on ${fine.date}`;
  }

  private log(message: string): void {
    this.activity.record('payroll', message);
  }

  private respond<T>(work: () => T): Observable<T> {
    return mockResponse(work, this.latency);
  }
}

/** "My fines" (demo). Same rules as `GET /api/me/fines`. */
@Injectable({ providedIn: 'root' })
export class MyFineMockService implements MyFineDataService {
  private readonly fines = inject(FineMockService);
  private readonly user = inject(CurrentUserService);
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;

  query(request: { pageIndex: number; pageSize: number }): Observable<PagedResult<MyFine>> {
    return mockResponse(
      () => paginate(this.mine(), request.pageIndex, request.pageSize),
      this.latency,
    );
  }

  totals(): Observable<MyFineTotals> {
    return mockResponse(() => {
      const mine = this.mine();
      const pending = mine.filter((f) => f.state === 'Pending');
      const due = mine.filter((f) => f.state !== 'Pending' && f.state !== 'Waived');
      return {
        pending: round2(sum(pending, (f) => f.amount)),
        toDeduct: round2(sum(due, (f) => f.remaining)),
        deducted: round2(sum(mine, (f) => f.deducted)),
      };
    }, this.latency);
  }

  private mine(): MyFine[] {
    const employeeId = this.user.current().employeeId;
    return employeeId === null ? [] : this.fines.ownFines(employeeId);
  }
}

function sum<T>(items: readonly T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

function actionFor(
  fine: StoredFine | undefined,
  day: LateDay,
  amount: number,
  rule: string,
  isFree: boolean,
): FineGenerationAction {
  if (!fine) return amount > 0 ? 'New' : isFree ? 'Free' : 'Unchanged';
  const same =
    amount > 0 &&
    fine.lateMinutes === day.lateMinutes &&
    fine.amount === amount &&
    fine.ruleText === rule;
  if (fine.status === 'Waived' || fine.status === 'Rejected' || same) return 'Unchanged';
  return fine.status === 'Approved' ? 'Differs' : amount > 0 ? 'Updated' : 'Removed';
}
