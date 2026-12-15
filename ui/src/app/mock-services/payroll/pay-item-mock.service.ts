import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { AppError, PagedResult, PageRequest, isAppError } from '../../core/models/common.models';
import { Employee, fullName } from '../../core/models/employee.models';
import { hasDates } from '../../core/models/leave.models';
import {
  AttendanceBonusAction,
  AttendanceBonusGeneration,
  AttendanceBonusPolicy,
  AttendanceBonusRow,
  PAY_ITEM_MAX_AMOUNT,
  PAY_ITEM_NOTE_MAX_LENGTH,
  PayItem,
  PayItemFilter,
  PayItemInput,
  PayItemSummary,
  PayLine,
  PayrollRun,
} from '../../core/models/payroll.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { PayItemDataService } from '../../core/services/data/payroll-data.services';
import { bonusAmountFor, countBonusDays } from '../../core/utilities/attendance-bonus';
import { payItemLines, round2 } from '../../core/utilities/payroll-calc';
import { dayRulesFor } from '../../core/utilities/shift-rotation';
import { monthName } from '../../core/utilities/payroll-period';
import { MOCK_PAY_ITEMS, StoredPayItem } from '../../mock-data/payroll/pay-items.mock';
import { addDays, endOfMonth, todayIso } from '../../shared/utilities/date.util';
import { paginate } from '../../shared/utilities/query.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import {
  AttendanceRecordMockService,
  HolidayMockService,
  ShiftMockService,
} from '../attendance/attendance-mock.services';
import { AttendanceAdjustmentMockService } from '../attendance/attendance-workflow-mock.services';
import { ShiftAssignmentMockService } from '../attendance/shift-assignment-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { LeaveApplicationMockService } from '../leave/leave-mock.services';
import { mockError, mockResponse } from '../mock-response';
import { persistedSignal } from '../persistence';
import { initialRecords } from '../seed-mode';
import { AttendanceBonusPolicyMockService } from './attendance-bonus-mock.service';
import { PayrollRunMockService } from './payroll-mock.services';
import { SalaryComponentMockService } from './payroll-setup-mock.services';

const pad = (month: number) => String(month).padStart(2, '0');

/**
 * Monthly pay items (demo), with the API's rules: one item per employee, month and component;
 * the component must be active; the employee must be employed in the month; the month is locked
 * once its payroll period is past Draft; nobody changes their own items. Amounts never go to the
 * activity feed.
 */
@Injectable({ providedIn: 'root' })
export class PayItemMockService implements PayItemDataService {
  private readonly injector = inject(Injector);
  private readonly employees = inject(EmployeeMockService);
  private readonly components = inject(SalaryComponentMockService);
  private readonly user = inject(CurrentUserService);
  private readonly activity = inject(ActivityMockService);
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;
  private readonly store = persistedSignal<StoredPayItem[]>(
    'pay_items',
    () => structuredClone(initialRecords(MOCK_PAY_ITEMS)) as StoredPayItem[],
  );
  /** Live view of every item, for other mock services (Excel). */
  readonly records = this.store.asReadonly();

  // ---- Reading ---------------------------------------------------------------------------

  query(request: PageRequest<PayItemFilter>): Observable<PagedResult<PayItem>> {
    return this.respond(() => {
      const rows = this.filterNow(request.filters ?? {});
      const sign = request.sort?.direction === 'desc' ? -1 : 1;
      const key = request.sort?.active;
      if (key === 'amount' || key === 'id') {
        rows.sort((a, b) => (a[key] - b[key]) * sign || a.id - b.id);
      }
      return paginate(rows, request.pageIndex, request.pageSize);
    });
  }

  getById(id: number): Observable<PayItem> {
    return this.respond(() => this.toPayItem(this.require(id)));
  }

  summary(year: number, month: number): Observable<PayItemSummary> {
    return this.respond(() => {
      const run = this.runOf(year, month);
      const totals = new Map<number, { count: number; amount: number }>();
      for (const item of this.store()) {
        if (item.year !== year || item.month !== month) continue;
        const total = totals.get(item.componentId) ?? { count: 0, amount: 0 };
        totals.set(item.componentId, {
          count: total.count + 1,
          amount: round2(total.amount + item.amount),
        });
      }
      return {
        year,
        month,
        runStatus: run?.status ?? null,
        locked: !!run && run.status !== 'Draft',
        components: [...totals.entries()].map(([componentId, total]) => ({
          componentId,
          componentType: this.components.findById(componentId)?.type ?? 'Earning',
          ...total,
        })),
      };
    });
  }

  /** Every item matching the filters, ordered by employee code and component code. */
  filterNow(filters: Partial<PayItemFilter>): PayItem[] {
    const code = (id: number) => this.employees.findById(id)?.employeeCode ?? '';
    const componentCode = (id: number) => this.components.findById(id)?.code ?? '';
    return this.store()
      .filter(
        (i) =>
          (filters.year == null || i.year === Number(filters.year)) &&
          (filters.month == null || i.month === Number(filters.month)) &&
          (filters.employeeId == null || i.employeeId === Number(filters.employeeId)) &&
          (filters.componentId == null || i.componentId === Number(filters.componentId)) &&
          (filters.departmentId == null ||
            this.employees.findById(i.employeeId)?.departmentId === Number(filters.departmentId)),
      )
      .sort(
        (a, b) =>
          b.year - a.year ||
          b.month - a.month ||
          code(a.employeeId).localeCompare(code(b.employeeId)) ||
          componentCode(a.componentId).localeCompare(componentCode(b.componentId)) ||
          a.id - b.id,
      )
      .map((i) => this.toPayItem(i));
  }

  // ---- Changing --------------------------------------------------------------------------

  create(input: PayItemInput): Observable<PayItem> {
    return this.respond(() => this.toPayItem(this.createNow(input)));
  }

  update(id: number, input: PayItemInput): Observable<PayItem> {
    return this.respond(() => this.toPayItem(this.updateNow(id, input)));
  }

  delete(id: number): Observable<void> {
    return this.respond(() => {
      const item = this.require(id);
      this.ensureNotOwn(item.employeeId);
      this.ensureOpen(item.year, item.month);
      this.store.update((items) => items.filter((i) => i.id !== id));
      this.log(`Pay item "${this.subject(item)}" deleted`);
    });
  }

  /** Saves a new item with the same rules as `create` (also used by the Excel import). */
  createNow(input: PayItemInput, log = true): StoredPayItem {
    const item: StoredPayItem = { id: this.nextId(), ...this.fields(input) };
    this.ensureNotOwn(item.employeeId);
    this.check(item);
    this.store.update((items) => [...items, item]);
    if (log) this.log(`Pay item "${this.subject(item)}" created`);
    return item;
  }

  /** Saves a change with the same rules as `update` (also used by the Excel import). */
  updateNow(id: number, input: PayItemInput, log = true): StoredPayItem {
    const current = this.require(id);
    this.ensureNotOwn(current.employeeId);
    if (Number(input.employeeId) !== current.employeeId) {
      throw mockError('Validation', 'The employee of a pay item cannot change.', {
        employeeId: 'The employee cannot change.',
      });
    }
    // The month it leaves must be open as well as the month it goes to.
    this.ensureOpen(current.year, current.month);
    const item: StoredPayItem = { id, ...this.fields(input) };
    this.check(item, current.componentId);
    this.store.update((items) => items.map((i) => (i.id === id ? item : i)));
    if (log) this.log(`Pay item "${this.subject(item)}" updated`);
    return item;
  }

  /** The rules of a save without saving (Excel preview); null when it would be accepted. */
  dryRun(input: PayItemInput, existingId: number | null): AppError | null {
    const saved = this.store();
    try {
      if (existingId === null) this.createNow(input, false);
      else this.updateNow(existingId, input, false);
      return null;
    } catch (error) {
      return isAppError(error) ? error : mockError('Unknown', 'The item could not be checked.');
    } finally {
      this.store.set(saved);
    }
  }

  /** Captures the items; the returned function restores them (all-or-nothing imports). */
  snapshot(): () => void {
    const saved = structuredClone(this.store());
    return () => this.store.set(structuredClone(saved));
  }

  // ---- Attendance bonus ------------------------------------------------------------------

  /**
   * The API's AttendanceBonusGenerator. Demo simplification: the employee's current shift is used
   * for every day of the month (the API follows the shift assignments day by day).
   */
  generateAttendanceBonus(
    year: number,
    month: number,
    save: boolean,
  ): Observable<AttendanceBonusGeneration> {
    return this.respond(() => {
      const start = `${year}-${pad(month)}-01`;
      const today = todayIso();
      if (!Number.isInteger(month) || month < 1 || month > 12 || start > today) {
        throw mockError('Validation', 'Choose the current or an earlier month.', {
          month: 'Choose the current or an earlier month.',
        });
      }
      if (save) this.ensureOpen(year, month);
      const end = endOfMonth(start);
      const provisional = end >= today;
      const lastCountedDay = provisional ? addDays(today, -1) : end;
      const policies = this.injector.get(AttendanceBonusPolicyMockService);
      const rows: AttendanceBonusRow[] = [];
      const notes: string[] = [];
      const ownId = this.user.current().employeeId;
      let changed = 0;
      const staff = this.employees
        .records()
        .filter((e) => e.joiningDate <= end && (!e.exitDate || e.exitDate >= start))
        .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
      for (const e of staff) {
        const policy = policies.forCompany(e.companyId);
        if (!policy?.isActive || policy.effectiveFrom > start) continue;
        this.ensureBonusComponent(policy);
        const days = this.bonusDays(e, start, end, lastCountedDay);
        const amount = round2(bonusAmountFor(policy.tiers, days.count));
        const existing = this.store().find(
          (i) =>
            i.employeeId === e.id &&
            i.year === year &&
            i.month === month &&
            i.componentId === policy.salaryComponentId,
        );
        const generated = existing && (existing.source ?? 'Manual') === 'AttendanceBonus';
        const excluded = policy.excludedJobGradeIds.includes(e.jobGradeId);
        let action: AttendanceBonusAction;
        if (e.id === ownId) action = 'Own';
        else if (existing && !generated) action = 'KeptManual';
        else if (excluded) action = 'Excluded';
        else if (amount > 0 && !existing) action = 'New';
        else if (amount > 0) {
          action =
            existing!.amount === amount && existing!.countedDays === days.count
              ? 'Unchanged'
              : 'Updated';
        } else action = existing ? 'Removed' : 'Unchanged';
        rows.push({
          employeeId: e.id,
          code: e.employeeCode,
          name: fullName(e),
          leave: days.leave,
          absent: days.absent,
          notEmployed: days.notEmployed,
          count: days.count,
          amount: excluded ? 0 : amount,
          action,
          disputed: days.disputed,
        });
        if (!save) continue;
        const note = `Attendance bonus: ${days.count} day(s)`;
        const removeGenerated = action === 'Removed' || (action === 'Excluded' && generated);
        if (removeGenerated) {
          this.store.update((items) => items.filter((i) => i.id !== existing!.id));
          changed++;
        } else if (action === 'New') {
          const item: StoredPayItem = {
            id: this.nextId(),
            employeeId: e.id,
            year,
            month,
            componentId: policy.salaryComponentId,
            amount,
            note,
            source: 'AttendanceBonus',
            countedDays: days.count,
          };
          this.store.update((items) => [...items, item]);
          changed++;
        } else if (action === 'Updated') {
          const item = { ...existing!, amount, countedDays: days.count, note };
          this.store.update((items) => items.map((i) => (i.id === item.id ? item : i)));
          changed++;
        }
      }
      if (!rows.length) {
        notes.push(`No active attendance bonus rule covers ${monthName(year, month)}.`);
      }
      if (provisional) {
        notes.push(
          `${monthName(year, month)} is not over: days are counted up to ${lastCountedDay}, later ones only when on approved leave. The figures are provisional.`,
        );
      }
      if (save && changed) this.log(`Attendance bonus of ${year}-${pad(month)} generated`);
      return { saved: save, provisional, rows, notes };
    });
  }

  /**
   * The attendance bonus count of one employee's month (leave, absence, days not employed and the
   * absent days a pending request touches). Mock payroll processing reads its absent days for the
   * absence deduction, so both count alike (as the API's AttendanceBonusCollector).
   */
  bonusDays(employee: Employee, start: string, end: string, lastCountedDay: string) {
    const records = this.injector.get(AttendanceRecordMockService).records();
    const leaves = this.injector.get(LeaveApplicationMockService).records();
    const adjustments = this.injector.get(AttendanceAdjustmentMockService).records();
    const employeeId = employee.id;
    // The shift scheduled day by day (the shared resolver), so a rotation's Off steps are days off
    // and its working steps count on any weekday, as the API's AttendanceBonusCollector.
    const assignments = this.injector.get(ShiftAssignmentMockService);
    const shifts = this.injector.get(ShiftMockService);
    const context = assignments.scheduleContext();
    const shiftOn = (date: string) => {
      const day = assignments.scheduledDay(employee, date, context);
      return dayRulesFor(day, day.shiftId === null ? null : (shifts.findById(day.shiftId) ?? null));
    };
    const mine = leaves.filter(
      (l) => l.employeeId === employeeId && hasDates(l) && l.startDate <= end && l.endDate >= start,
    );
    const disputedDates = new Set<string>(
      adjustments
        .filter((a) => a.employeeId === employeeId && a.status === 'Pending')
        .map((a) => a.date),
    );
    for (const l of mine) {
      if (l.status !== 'Submitted') continue;
      for (let d = l.startDate!; d <= l.endDate!; d = addDays(d, 1)) disputedDates.add(d);
    }
    return countBonusDays({
      from: start,
      to: end,
      lastCountedDay,
      joiningDate: employee.joiningDate,
      exitDate: employee.exitDate,
      companyId: employee.companyId,
      shiftOn,
      holidays: this.injector.get(HolidayMockService).records(),
      weekendDays: this.weekendDays,
      leaves: mine
        .filter((l) => l.status === 'Approved')
        .map((l) => ({ startDate: l.startDate!, endDate: l.endDate!, halfDay: l.halfDay })),
      records: records.filter(
        (r) => r.employeeId === employeeId && r.date >= start && r.date <= end,
      ),
      disputedDates,
    });
  }

  private ensureBonusComponent(policy: AttendanceBonusPolicy): void {
    const component = this.components.findById(policy.salaryComponentId);
    if (!component || component.status !== 'Active' || component.type !== 'Earning') {
      throw mockError(
        'Conflict',
        `The attendance bonus component ${component?.code ?? `#${policy.salaryComponentId}`} is not an active earning.`,
      );
    }
  }

  // ---- Payroll ---------------------------------------------------------------------------

  /** The month's items by employee. */
  dueFor(year: number, month: number): Map<number, StoredPayItem[]> {
    const result = new Map<number, StoredPayItem[]>();
    for (const item of this.store()) {
      if (item.year !== year || item.month !== month) continue;
      result.set(item.employeeId, [...(result.get(item.employeeId) ?? []), item]);
    }
    return result;
  }

  /** Payslip lines of one employee's items, split by the component's type. */
  linesOf(items: readonly StoredPayItem[]): { earnings: PayLine[]; deductions: PayLine[] } {
    return payItemLines(items, (id) => this.components.findById(id));
  }

  // ---- Helpers ---------------------------------------------------------------------------

  private fields(input: PayItemInput): Omit<StoredPayItem, 'id'> {
    return {
      employeeId: Number(input.employeeId),
      year: Number(input.year),
      month: Number(input.month),
      componentId: Number(input.componentId),
      amount: Number(input.amount),
      note: (input.note ?? '').trim(),
      // Anything HR saves is Manual: the generator leaves it alone from then on.
      source: 'Manual',
      countedDays: null,
    };
  }

  /** In the API's order; a save stops at the first broken rule. */
  /** `keptComponentId`: on an update the current component may stay after it was deactivated (like fines). */
  private check(item: StoredPayItem, keptComponentId?: number): void {
    const invalid = (field: string, message: string): never => {
      throw mockError('Validation', message, { [field]: message });
    };
    if (!Number.isInteger(item.year) || item.year < 1900 || item.year > 2100) {
      invalid('year', 'Choose a year from 1900 to 2100.');
    }
    if (!Number.isInteger(item.month) || item.month < 1 || item.month > 12) {
      invalid('month', 'Choose a month.');
    }
    if (!(item.amount > 0) || item.amount > PAY_ITEM_MAX_AMOUNT) {
      invalid('amount', 'Enter an amount greater than 0 and at most 1,000,000,000.');
    }
    if (round2(item.amount) !== item.amount) {
      invalid('amount', 'Use at most 2 decimals.');
    }
    if (item.note.length > PAY_ITEM_NOTE_MAX_LENGTH) {
      invalid('note', `Keep the note to ${PAY_ITEM_NOTE_MAX_LENGTH} characters.`);
    }
    const employee = this.employees.findById(item.employeeId);
    if (!employee) invalid('employeeId', 'Choose an employee.');
    const component = this.components.findById(item.componentId);
    if (!component || (component.status !== 'Active' && component.id !== keptComponentId)) {
      invalid('componentId', 'Choose an active salary component.');
    }
    const first = `${item.year}-${pad(item.month)}-01`;
    if (employee!.joiningDate > endOfMonth(first) || (employee!.exitDate ?? first) < first) {
      invalid(
        'month',
        `${employee!.employeeCode} is not employed in ${monthName(item.year, item.month)}.`,
      );
    }
    const duplicate = this.store().some(
      (i) =>
        i.id !== item.id &&
        i.employeeId === item.employeeId &&
        i.year === item.year &&
        i.month === item.month &&
        i.componentId === item.componentId,
    );
    if (duplicate) {
      invalid('componentId', 'This employee already has an item of this component in that month.');
    }
    this.ensureOpen(item.year, item.month);
  }

  private ensureOpen(year: number, month: number): void {
    const run = this.runOf(year, month);
    if (run && run.status !== 'Draft') {
      throw mockError(
        'Conflict',
        `Pay items of ${monthName(year, month)} are locked (${run.status}). Return the period to draft first.`,
      );
    }
  }

  private ensureNotOwn(employeeId: number): void {
    if (employeeId === this.user.current().employeeId) {
      throw mockError('Conflict', 'You cannot change your own pay items.');
    }
  }

  private runOf(year: number, month: number): PayrollRun | undefined {
    return this.injector
      .get(PayrollRunMockService)
      .records()
      .find((r) => r.year === year && r.month === month);
  }

  private toPayItem(item: StoredPayItem): PayItem {
    const run = this.runOf(item.year, item.month);
    return {
      ...item,
      componentType: this.components.findById(item.componentId)?.type ?? 'Earning',
      locked: !!run && run.status !== 'Draft',
      source: item.source ?? 'Manual',
      countedDays: item.countedDays ?? null,
    };
  }

  private require(id: number): StoredPayItem {
    const item = this.store().find((i) => i.id === id);
    if (!item) throw mockError('NotFound', `Pay item #${id} was not found.`);
    return item;
  }

  private nextId(): number {
    return this.store().reduce((max, i) => Math.max(max, i.id), 0) + 1;
  }

  /** Employee code, month and component code: never the amount. */
  private subject(item: StoredPayItem): string {
    const employee = this.employees.findById(item.employeeId)?.employeeCode ?? '—';
    const component = this.components.findById(item.componentId)?.code ?? '—';
    return `${employee} ${item.year}-${pad(item.month)} ${component}`;
  }

  private log(message: string): void {
    this.activity.record('payroll', message);
  }

  private respond<T>(work: () => T): Observable<T> {
    return mockResponse(work, this.latency);
  }
}
