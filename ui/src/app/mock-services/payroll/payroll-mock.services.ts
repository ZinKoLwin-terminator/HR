import { Injectable, inject } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { Employee } from '../../core/models/employee.models';
import { PayslipOvertimeRow } from '../../core/models/overtime-policy.models';
import { PayrollRun, Payslip, PayslipFilter, PayslipView } from '../../core/models/payroll.models';
import { ExcelFile } from '../../core/models/excel.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { mockError, mockResponse } from '../mock-response';
import { PagedResult } from '../../core/models/common.models';
import {
  MyPayslipDataService,
  PayrollRunDataService,
  PayslipDataService,
} from '../../core/services/data/payroll-data.services';
import { absenceDivisor, absenceRuleApplies } from '../../core/utilities/absence-deduction';
import { BonusCount } from '../../core/utilities/attendance-bonus';
import { salaryOn, salaryParts } from '../../core/utilities/salary-timeline';
import {
  AbsenceDeduction,
  calculatePay,
  cashNote,
  collectUnpaidLeaveDays,
  payslipPayment,
  periodWorkingDays,
  round2,
} from '../../core/utilities/payroll-calc';
import { OvertimeRunResult, overtimeForRun } from '../../core/utilities/overtime-run';
import {
  MOCK_PAYROLL_RUNS,
  MOCK_PAYSLIPS,
  StoredPayslip,
} from '../../mock-data/payroll/payroll-runs.mock';
import { paginate } from '../../shared/utilities/query.util';
import {
  addDays,
  diffInDays,
  endOfMonth,
  startOfMonth,
  todayIso,
} from '../../shared/utilities/date.util';
import { holidayDatesByCompany } from '../../core/utilities/holiday-scope';
import {
  AttendanceRecordMockService,
  HolidayMockService,
} from '../attendance/attendance-mock.services';
import { OvertimeMockService } from '../attendance/attendance-workflow-mock.services';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { LeaveApplicationMockService, LeaveTypeMockService } from '../leave/leave-mock.services';
import {
  BranchMockService,
  CompanyMockService,
  DepartmentMockService,
  PositionMockService,
} from '../organization/organization-mock.services';
import { AbsenceDeductionPolicyMockService } from './absence-deduction-mock.service';
import { ProrationPolicyMockService } from './proration-mock.service';
import { FineMockService } from './fine-mock.services';
import { PayItemMockService } from './pay-item-mock.service';
import {
  NO_POLICY_FOR_EVERYONE,
  OvertimeContextMockService,
  OvertimePolicyMockService,
} from './overtime-policy-mock.service';
import {
  SalaryAssignmentMockService,
  SalaryComponentMockService,
  SalaryStructureMockService,
} from './payroll-setup-mock.services';

type PayslipDraft = Omit<StoredPayslip, 'id'>;

/** What the API sends as a payslip: the overtime details are read on their own. */
function toPayslip(stored: StoredPayslip): Payslip {
  const copy = { ...stored };
  delete copy.overtime;
  delete copy.createdAt;
  return copy;
}

function toOvertimeRows(stored: StoredPayslip): PayslipOvertimeRow[] {
  return (stored.overtime ?? []).map((row) => {
    const copy: PayslipOvertimeRow & { policyId?: number } = { ...row };
    delete copy.policyId;
    return copy;
  });
}

/**
 * Warnings (never a block) when an employee's deductions, fines and pay items included, are more
 * than half of gross, or more than gross.
 */
export function deductionWarnings(label: string, gross: number, deductions: number): string[] {
  const net = round2(gross - deductions);
  if (net < 0) {
    return [`${label}: net pay is negative (${net}). Check the pay items and deductions.`];
  }
  if (deductions > gross / 2) {
    return [`${label}: deductions (${deductions}) are more than half of gross pay (${gross}).`];
  }
  return [];
}

/** The most dates a missing check-out warning names; the rest are counted (as the API). */
const MAX_NAMED_DATES = 10;

/**
 * Says on which days an employee checked in but never out: they are paid as worked, whatever the
 * time the employee left. Null when there are none.
 */
export function missingCheckOutWarning(
  employeeCode: string,
  dates: readonly string[],
): string | null {
  if (dates.length === 0) return null;
  const named = [...dates].sort().slice(0, MAX_NAMED_DATES).join(', ');
  const more =
    dates.length > MAX_NAMED_DATES ? ` and ${dates.length - MAX_NAMED_DATES} more day(s)` : '';
  return `${employeeCode}: no check-out on ${named}${more}. Paid as worked; check the attendance before approving.`;
}

/** Read-only payslips, created and removed by payroll processing. */
@Injectable({ providedIn: 'root' })
export class PayslipMockService
  extends InMemoryCrudService<StoredPayslip, Payslip, PayslipFilter>
  implements PayslipDataService
{
  protected readonly entityLabel = 'Payslip';
  protected readonly activityCategory = 'payroll';
  protected override readonly searchFields = ['employeeName', 'employeeCode'] as const;

  constructor() {
    super(MOCK_PAYSLIPS, 'payslips');
  }

  protected override describe(entity: Payslip): string {
    return `${entity.employeeName} · ${entity.periodName}`;
  }

  protected override toListItem(entity: StoredPayslip): Payslip {
    return toPayslip(entity);
  }

  override getAll(): Observable<Payslip[]> {
    return this.respond(() => this.store().map(toPayslip));
  }

  override getById(id: number): Observable<Payslip> {
    return this.respond(() => toPayslip(this.require(id)));
  }

  overtime(id: number): Observable<PayslipOvertimeRow[]> {
    return this.respond(() => toOvertimeRows(this.require(id)));
  }

  /** The last overtime date any payslip paid by the policy, or null when it is unused. */
  lastOvertimeDateOf(policyId: number): string | null {
    return this.store()
      .flatMap((p) => p.overtime ?? [])
      .filter((row) => row.policyId === policyId)
      .reduce<string | null>((last, r) => (last === null || r.date > last ? r.date : last), null);
  }

  /** The demo has no PDF generator; screens offer printing instead. */
  readonly canDownload = false;
  private readonly firstViews = new Map<number, string>();

  /** Called when an employee opens their own payslip (My payslips). Keeps the first time only. */
  recordView(payslipId: number): void {
    if (!this.firstViews.has(payslipId)) this.firstViews.set(payslipId, new Date().toISOString());
  }

  views(runId: number): Observable<PayslipView[]> {
    return mockResponse(
      () =>
        this.records()
          .filter((p) => p.runId === runId && this.firstViews.has(p.id))
          .map((p) => ({ payslipId: p.id, firstViewedAtUtc: this.firstViews.get(p.id)! })),
      0,
    );
  }

  downloadPdf(): Observable<ExcelFile> {
    return throwError(() =>
      mockError('Unknown', 'PDF downloads need the API. Print the payslip instead.'),
    );
  }

  downloadZip(): Observable<ExcelFile> {
    return this.downloadPdf();
  }

  /** The demo holds no full account numbers: the review screen builds a masked sample instead. */
  downloadBankTransfer(): Observable<ExcelFile> {
    return this.downloadPdf();
  }

  /** Replaces all payslips of a run with new ones. */
  replaceForRun(runId: number, drafts: PayslipDraft[]): void {
    let next = this.nextId();
    const created = drafts.map((d) => ({ ...d, id: next++ }));
    this.store.update((items) => [...items.filter((p) => p.runId !== runId), ...created]);
  }

  removeForRun(runId: number): void {
    this.store.update((items) => items.filter((p) => p.runId !== runId));
  }
}

/**
 * "My payslips" (demo). Same rules as `GET /api/me/payslips`: only payslips of the signed-in
 * user's own employee, only from Approved or Paid runs, newest period first (page size defaults
 * to 12); a user without a linked employee gets an empty page; anyone else's payslip is NotFound.
 */
@Injectable({ providedIn: 'root' })
export class MyPayslipMockService implements MyPayslipDataService {
  private readonly payslips = inject(PayslipMockService);
  private readonly runs = inject(PayrollRunMockService);
  private readonly user = inject(CurrentUserService);
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;

  private mine(): StoredPayslip[] {
    const employeeId = this.user.current().employeeId;
    if (employeeId === null) return [];
    const released = new Map(
      this.runs
        .records()
        .filter((r) => r.status === 'Approved' || r.status === 'Paid')
        .map((r) => [r.id, r.startDate]),
    );
    return this.payslips
      .records()
      .filter((p) => p.employeeId === employeeId && released.has(p.runId))
      .sort(
        (a, b) =>
          (released.get(b.runId) ?? '').localeCompare(released.get(a.runId) ?? '') || b.id - a.id,
      );
  }

  query(request: { pageIndex: number; pageSize: number }): Observable<PagedResult<Payslip>> {
    return mockResponse(
      () => paginate(this.mine().map(toPayslip), request.pageIndex, request.pageSize || 12),
      this.latency,
    );
  }

  getById(id: number): Observable<Payslip> {
    return mockResponse(() => {
      const found = this.require(id);
      this.payslips.recordView(found.id);
      return toPayslip(found);
    }, this.latency);
  }

  overtime(id: number): Observable<PayslipOvertimeRow[]> {
    return mockResponse(() => toOvertimeRows(this.require(id)), this.latency);
  }

  private require(id: number): StoredPayslip {
    const found = this.mine().find((p) => p.id === id);
    if (!found) {
      throw mockError('NotFound', 'Payslip not found.');
    }
    return found;
  }
}

@Injectable({ providedIn: 'root' })
export class PayrollRunMockService
  extends InMemoryCrudService<PayrollRun>
  implements PayrollRunDataService
{
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly positions = inject(PositionMockService);
  private readonly companies = inject(CompanyMockService);
  private readonly branches = inject(BranchMockService);
  private readonly assignments = inject(SalaryAssignmentMockService);
  private readonly structures = inject(SalaryStructureMockService);
  private readonly components = inject(SalaryComponentMockService);
  private readonly payslips = inject(PayslipMockService);
  private readonly leaves = inject(LeaveApplicationMockService);
  private readonly leaveTypes = inject(LeaveTypeMockService);
  private readonly overtime = inject(OvertimeMockService);
  private readonly attendance = inject(AttendanceRecordMockService);
  private readonly overtimePolicies = inject(OvertimePolicyMockService);
  private readonly overtimeContext = inject(OvertimeContextMockService);
  private readonly fines = inject(FineMockService);
  private readonly payItems = inject(PayItemMockService);
  private readonly absencePolicies = inject(AbsenceDeductionPolicyMockService);
  private readonly prorationPolicies = inject(ProrationPolicyMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly user = inject(CurrentUserService);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;

  protected readonly entityLabel = 'Payroll period';
  protected readonly activityCategory = 'payroll';
  protected override readonly searchFields = ['periodName', 'status'] as const;

  constructor() {
    super(MOCK_PAYROLL_RUNS, 'payroll_runs');
  }

  protected override describe(entity: PayrollRun): string {
    return entity.periodName;
  }

  /** Derives the period name and dates from the chosen year and month. */
  protected override prepare(candidate: PayrollRun, isNew: boolean): void {
    candidate.year = Number(candidate.year);
    candidate.month = Number(candidate.month);
    candidate.startDate = `${candidate.year}-${String(candidate.month).padStart(2, '0')}-01`;
    candidate.endDate = endOfMonth(candidate.startDate);
    candidate.periodName = new Date(`${candidate.startDate}T00:00:00`).toLocaleString('en-US', {
      month: 'long',
      year: 'numeric',
    });
    candidate.payDate ||= candidate.endDate;
    if (isNew) {
      Object.assign(candidate, {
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
      });
    }
  }

  protected override validate(candidate: PayrollRun, isNew: boolean): void {
    if (!isNew && this.findById(candidate.id)?.status !== 'Draft') {
      this.conflictError('Only a draft period can be changed. Return it to draft first.');
    }
    if (!(candidate.month >= 1 && candidate.month <= 12)) {
      this.validationError('Choose a month.', { month: 'Choose a month.' });
    }
    if (candidate.startDate > startOfMonth(todayIso())) {
      this.validationError('A payroll period cannot be in the future.', {
        month: 'Choose the current or an earlier month.',
      });
    }
    const duplicate = this.store().some(
      (r) => r.id !== candidate.id && r.year === candidate.year && r.month === candidate.month,
    );
    if (duplicate) {
      this.validationError(`A payroll period for ${candidate.periodName} already exists.`, {
        month: 'This period already exists.',
      });
    }
    if (candidate.payDate < candidate.startDate) {
      this.validationError('The pay date cannot be before the period starts.', {
        payDate: 'Must be on or after the period start.',
      });
    }
  }

  protected override beforeDelete(entity: PayrollRun): void {
    if (entity.status !== 'Draft') {
      this.conflictError('Only a draft period can be deleted.');
    }
  }

  private change(id: number, changes: Partial<PayrollRun>): PayrollRun {
    const updated = { ...this.require(id), ...changes };
    this.store.update((items) => items.map((r) => (r.id === id ? updated : r)));
    return updated;
  }

  /**
   * The absent days of the employee's month (the attendance bonus count) at the divisor of their
   * company's rule, and a warning when a pending request touches one; null when no rule applies or
   * nobody was absent.
   */
  private absenceOf(
    e: Employee,
    run: PayrollRun,
    lastCountedDay: string,
    workingDays: number,
  ): {
    deduction: AbsenceDeduction;
    absences: BonusCount['absences'];
    disputed: string | null;
  } | null {
    const rule = this.absencePolicies.forCompany(e.companyId);
    if (!rule || !absenceRuleApplies(rule, run.startDate)) return null;
    const days = this.payItems.bonusDays(e, run.startDate, run.endDate, lastCountedDay);
    if (!(days.absent > 0)) return null;
    const calendarDays = diffInDays(run.startDate, run.endDate) + 1;
    return {
      deduction: { days: days.absent, divisor: absenceDivisor(rule, workingDays, calendarDays) },
      absences: days.absences,
      disputed: days.disputedDates.length
        ? `${e.employeeCode}: absence on ${days.disputedDates.join(', ')} has a pending request.`
        : null,
    };
  }

  process(id: number): Observable<PayrollRun> {
    return this.respond(() => {
      const run = this.require(id);
      if (run.status !== 'Draft') {
        this.conflictError(`Only a draft period can be processed (this one is ${run.status}).`);
      }
      const earlier = this.store().find(
        (r) =>
          r.startDate < run.startDate && (r.status === 'Draft' || r.status === 'Pending Approval'),
      );
      if (earlier) {
        this.conflictError(
          `Finish ${earlier.periodName} (${earlier.status}) before processing ${run.periodName}.`,
        );
      }

      // Holidays apply per company: each employee gets those for every company plus their own.
      const holidayDates = holidayDatesByCompany(this.holidays.records());
      if (!this.overtimePolicies.hasPolicyForEveryone()) {
        this.conflictError(NO_POLICY_FOR_EVERYONE);
      }
      const createdAt = new Date().toISOString();
      const drafts: PayslipDraft[] = [];
      const warnings = this.fines.payrollWarnings(run);
      const items = this.payItems.dueFor(run.year, run.month);
      const paidItems = new Set<number>();
      // Absence deduction (as the API): only when a rule applies to the month; a month that is not
      // over counts attendance up to yesterday.
      const today = todayIso();
      const absencesOn = this.absencePolicies
        .records()
        .some((p) => absenceRuleApplies(p, run.startDate));
      const lastCountedDay = run.endDate < today ? run.endDate : addDays(today, -1);
      if (absencesOn && run.endDate >= today) {
        warnings.push(
          `${run.periodName} is not over: absences are counted up to ${lastCountedDay} only.`,
        );
      }

      // Past days with a check-in but no check-out (today people are still at work; not on leave).
      const missingCheckOuts = new Map<number, string[]>();
      for (const r of this.attendance.records()) {
        if (r.date < run.startDate || r.date > run.endDate || r.date >= today) continue;
        if (!r.checkIn || r.checkOut || r.status === 'On Leave') continue;
        missingCheckOuts.set(r.employeeId, [...(missingCheckOuts.get(r.employeeId) ?? []), r.date]);
      }

      for (const e of this.employees.records()) {
        const holidaySet = holidayDates(e.companyId);
        if (e.joiningDate > run.endDate || (e.exitDate && e.exitDate < run.startDate)) {
          // Not employed in this period: no payslip, but overtime left out is mentioned.
          warnings.push(...this.overtimeOf(e, run, holidaySet, false).warnings);
          continue;
        }
        const label = `${e.employeeCode} ${e.firstName} ${e.lastName}`;
        const workingDays = periodWorkingDays(
          run.startDate,
          run.endDate,
          holidaySet,
          this.weekendDays,
        );
        const assignment = this.assignments.currentFor(e.id, run.endDate);
        const structure = assignment ? this.structures.findById(assignment.structureId) : undefined;
        if (!assignment || !structure) {
          warnings.push(`${label} has no salary assignment and was skipped.`);
          warnings.push(...this.overtimeOf(e, run, holidaySet, false).warnings);
          continue;
        }
        const components = structure.componentIds
          .map((cid) => this.components.findById(cid))
          .filter((c): c is NonNullable<typeof c> => !!c);
        const unpaidBetween = (from: string, to: string) =>
          collectUnpaidLeaveDays(
            e.id,
            from,
            to,
            this.leaves.records(),
            this.leaveTypes.records(),
            holidaySet,
            this.weekendDays,
          );
        const unpaidLeaveDays = unpaidBetween(run.startDate, run.endDate);
        const overtime = this.overtimeOf(e, run, holidaySet, true);
        const itemLines = this.payItems.linesOf(items.get(e.id) ?? []);
        const absence = absencesOn ? this.absenceOf(e, run, lastCountedDay, workingDays) : null;
        // A salary changed in the period is paid for its own days, and so are its leave and absences.
        const parts = salaryParts(this.assignments.ownOf(e.id), run, e).map((part) => ({
          ...part,
          unpaidLeaveDays: unpaidBetween(part.from, part.to),
          absentDays: (absence?.absences ?? [])
            .filter((a) => a.date >= part.from && a.date <= part.to)
            .reduce((sum, a) => sum + a.days, 0),
        }));
        const pay = calculatePay({
          basicSalary: assignment.basicSalary,
          components,
          periodStart: run.startDate,
          periodEnd: run.endDate,
          joiningDate: e.joiningDate,
          exitDate: e.exitDate,
          workingDays,
          unpaidLeaveDays,
          overtimeLines: overtime.lines,
          itemEarnings: itemLines.earnings,
          itemDeductions: itemLines.deductions,
          absence: absence?.deduction,
          proration: this.prorationPolicies.basisFor(e.companyId, run.startDate),
          salaryParts: parts,
        });
        if (!pay) continue;
        paidItems.add(e.id);
        warnings.push(...overtime.warnings);
        if (absence?.disputed) warnings.push(absence.disputed);
        const noCheckOut = missingCheckOutWarning(e.employeeCode, missingCheckOuts.get(e.id) ?? []);
        if (noCheckOut) warnings.push(noCheckOut);
        warnings.push(...this.leaves.sandwichWarnings(e, run.startDate, run.endDate));
        // Approved fines, within the limit of the month, come last.
        const fineLines = this.fines.charge(run, e, pay);
        const totalDeductions = round2(
          fineLines.reduce((sum, l) => sum + l.amount, pay.totalDeductions),
        );
        warnings.push(...deductionWarnings(label, pay.gross, totalDeductions));
        // Cash method: cash. Bank without a usable account: cash and a warning (see payslipPayment).
        const payment = payslipPayment(e.employeeCode, e.paymentMethod, e.bank);
        if (payment.warning) warnings.push(payment.warning);
        drafts.push({
          runId: id,
          periodName: run.periodName,
          employeeId: e.id,
          employeeCode: e.employeeCode,
          employeeName: `${e.firstName} ${e.lastName}`,
          departmentId: e.departmentId,
          departmentName: this.departments.findById(e.departmentId)?.name ?? '—',
          positionTitle: this.positions.findById(e.positionId)?.title ?? '—',
          companyName: this.companies.findById(e.companyId)?.name ?? '—',
          paymentMethod: payment.paymentMethod,
          bankName: payment.bankName,
          accountMasked: payment.accountMasked,
          basicSalary: pay.basic,
          earnings: pay.earnings,
          deductions: [...pay.deductions, ...fineLines],
          grossSalary: pay.gross,
          totalDeductions,
          netSalary: round2(pay.gross - totalDeductions),
          periodDays: pay.periodDays,
          daysEmployed: pay.daysEmployed,
          paidDays: pay.paidDays,
          paidDaysOf: pay.paidDaysOf,
          basicNote: pay.basicNote,
          workingDays,
          unpaidLeaveDays,
          overtimeMinutes: overtime.overtimeMinutes,
          overtime: overtime.rows,
          generatedOn: todayIso(),
          createdAt,
        });
      }
      // As the API: how many are paid in cash, for information.
      const cash = cashNote(drafts.filter((p) => p.paymentMethod === 'Cash').length);
      if (cash) warnings.push(cash);
      // Items of employees who get no payslip (not employed, no salary, or not on the staff list).
      for (const [employeeId, list] of items) {
        if (paidItems.has(employeeId)) continue;
        const e = this.employees.findById(employeeId);
        const who = e
          ? `${e.employeeCode} ${e.firstName} ${e.lastName}`
          : `Employee #${employeeId}`;
        warnings.push(
          `${who} has ${list.length} pay item(s) in ${run.periodName} but gets no payslip; they were left out.`,
        );
      }
      if (drafts.length === 0) {
        this.conflictError('There are no employees to pay in this period.');
      }

      this.payslips.replaceForRun(id, drafts);
      const sum = (pick: (p: PayslipDraft) => number) =>
        round2(drafts.reduce((t, p) => t + pick(p), 0));
      const totalBasic = sum((p) => p.basicSalary);
      const totalGross = sum((p) => p.grossSalary);
      const processed = this.change(id, {
        status: 'Pending Approval',
        employeeCount: drafts.length,
        totalBasic,
        totalAllowances: round2(totalGross - totalBasic),
        totalGross,
        totalDeductions: sum((p) => p.totalDeductions),
        totalNet: sum((p) => p.netSalary),
        warnings,
        processedOn: todayIso(),
        approvedBy: null,
        approvedOn: null,
        paidOn: null,
      });
      this.activity.record(
        'payroll',
        `Payroll for ${run.periodName} processed (${drafts.length} payslips)`,
      );
      return processed;
    });
  }

  /** The overtime this run pays to one employee. */
  private overtimeOf(
    employee: Employee,
    run: PayrollRun,
    holidays: ReadonlySet<string>,
    hasPayslip: boolean,
  ): OvertimeRunResult {
    const own = this.payslips.records().filter((p) => p.employeeId === employee.id);
    const others = own.filter((p) => p.runId !== run.id).flatMap((p) => p.overtime ?? []);
    const handled = new Set(others.map((o) => o.overtimeRecordId));
    const runs = new Map(this.store().map((r) => [r.id, r]));
    const previous = this.store()
      .filter((r) => r.startDate < run.startDate && r.processedOn !== null)
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    return overtimeForRun({
      hasPayslip,
      previousProcessedOn: previous?.processedOn ?? null,
      employee,
      period: run,
      records: this.overtime.records(),
      policies: this.overtimePolicies.records(),
      isHandled: (recordId) => handled.has(recordId),
      isLate: (recordId) => {
        const record = this.overtime.findById(recordId)!;
        const payslip = own.find((p) => {
          const r = runs.get(p.runId);
          const released = r?.status === 'Approved' || r?.status === 'Paid';
          return released && r.startDate <= record.date && r.endDate >= record.date;
        });
        // A payslip without details was made before overtime policies existed: nothing to compare.
        if (!payslip?.overtime) return false;
        const decidedAt = this.overtime.decidedAt(recordId);
        return decidedAt && payslip.createdAt
          ? decidedAt > payslip.createdAt
          : (record.decidedOn ?? '') > payslip.generatedOn;
      },
      month: (date) => {
        const first = `${date.slice(0, 7)}-01`;
        const last = endOfMonth(first);
        // Salary in force on the date of the entry.
        const assignment = salaryOn(this.assignments.ownOf(employee.id), date);
        const structure = assignment ? this.structures.findById(assignment.structureId) : undefined;
        return {
          basicSalary: assignment?.basicSalary ?? 0,
          workingDays: periodWorkingDays(first, last, holidays, this.weekendDays),
          components: (structure?.componentIds ?? [])
            .map((cid) => this.components.findById(cid))
            .filter((c): c is NonNullable<typeof c> => !!c),
        };
      },
      day: (date) => this.overtimeContext.dayOf(employee, date),
      punches: this.attendance.records().filter((r) => r.employeeId === employee.id),
      priorPaid: others.filter((o) => o.kind === 'Overtime'),
    });
  }

  approve(id: number): Observable<PayrollRun> {
    return this.respond(() => {
      const run = this.require(id);
      if (run.status !== 'Pending Approval') {
        this.conflictError(
          `Only a period pending approval can be approved (this one is ${run.status}).`,
        );
      }
      const [issue, ...others] = this.fines.issuesNow(run);
      if (issue) {
        const problem =
          issue.kind === 'Pending'
            ? `The attendance adjustment of ${issue.employeeCode} on ${issue.date} is undecided.`
            : `The attendance of ${issue.employeeCode} on ${issue.date} changed after the fine was made.`;
        this.conflictError(
          `${problem} Return the period to draft, settle the fine and process again (${others.length + 1} to settle).`,
        );
      }
      const approved = this.change(id, {
        status: 'Approved',
        approvedBy: this.user.current().displayName,
        approvedOn: todayIso(),
      });
      this.activity.record('payroll', `Payroll for ${run.periodName} approved`);
      return approved;
    });
  }

  markPaid(id: number): Observable<PayrollRun> {
    return this.respond(() => {
      const run = this.require(id);
      if (run.status !== 'Approved') {
        this.conflictError(
          `Only an approved period can be marked as paid (this one is ${run.status}).`,
        );
      }
      const paid = this.change(id, { status: 'Paid', paidOn: todayIso() });
      this.activity.record('payroll', `Payroll for ${run.periodName} marked as paid (sample)`);
      return paid;
    });
  }

  returnToDraft(id: number, reason: string): Observable<PayrollRun> {
    return this.respond(() => {
      const run = this.require(id);
      if (run.status !== 'Pending Approval' && run.status !== 'Approved') {
        this.conflictError(
          `Only a period pending approval or approved can be returned to draft (this one is ${run.status}).`,
        );
      }
      // Otherwise an entry the later run left out (already paid here) could end up on neither.
      const holders = new Set(
        this.payslips
          .records()
          .filter((p) => p.overtime?.some((o) => o.date >= run.startDate && o.date <= run.endDate))
          .map((p) => p.runId),
      );
      const other = this.store()
        .filter((r) => r.id !== id && holders.has(r.id))
        .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
      if (other) {
        this.conflictError(
          other.status === 'Paid'
            ? `${other.periodName} is paid and holds overtime of ${run.periodName}, so ${run.periodName} cannot return to draft any more.`
            : `${other.periodName} holds overtime of ${run.periodName}. Return ${other.periodName} to draft first.`,
        );
      }
      this.payslips.removeForRun(id);
      this.fines.releaseCharges(id);
      const draft = this.change(id, {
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
      });
      this.activity.record(
        'payroll',
        `Payroll for ${run.periodName} returned to draft${reason.trim() ? `: ${reason.trim()}` : ''}`,
      );
      return draft;
    });
  }
}
