import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { PagedResult } from '../../core/models/common.models';
import { CURRENT_EMPLOYMENT_STATUSES, Employee, fullName } from '../../core/models/employee.models';
import {
  DatedLeaveApplication,
  EmployeeLeaveBalances,
  LeaveApplication,
  LeaveBalance,
  LeaveBalanceQuery,
  LeaveCalendarDay,
  LeaveCalendarMonth,
  LeaveCalendarQuery,
  LeavePolicy,
  LeavePolicyUsage,
  LeaveType,
  LeaveUnpaidDay,
  UnpaidLeavePreview,
  UnpaidLeaveRequest,
  hasDates,
} from '../../core/models/leave.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  LeaveApplicationDataService,
  LeaveBalanceDataService,
  LeaveCalendarDataService,
  LeaveDecision,
  LeavePolicyDataService,
  LeaveTypeDataService,
} from '../../core/services/data/leave-data.services';
import { ADMIN_ROLE_NAME } from '../../core/models/settings.models';
import { holidayAppliesTo, holidayDatesFor } from '../../core/utilities/holiday-scope';
import {
  balanceAsOf as balanceAsOfDate,
  CarryForwardRule,
  computeLeaveBalances,
  matchLeavePolicy,
  monthsBetween,
  resolveEntitlement,
} from '../../core/utilities/leave-balance';
import { MAX_APPLY_CUTOFF_MINUTES, leaveDeadline } from '../../core/utilities/leave-cutoff';
import {
  SandwichDaysOff,
  SandwichSpan,
  sandwichConnected,
  sandwichRuleIsOn,
  sandwichSpan,
  sandwichSpans,
  sandwichUnpaidDays,
} from '../../core/utilities/sandwich-leave';
import { MOCK_LEAVE_APPLICATIONS } from '../../mock-data/leave/leave-applications.mock';
import { MOCK_LEAVE_POLICIES } from '../../mock-data/leave/leave-policies.mock';
import { MOCK_LEAVE_TYPES } from '../../mock-data/leave/leave-types.mock';
import {
  addDays,
  countWorkingDays,
  dayOfWeek,
  eachDay,
  endOfMonth,
  nowTime,
  todayIso,
} from '../../shared/utilities/date.util';
import { matchesEqualityFilters, paginate, sortItems } from '../../shared/utilities/query.util';
import {
  AttendanceRecordMockService,
  HolidayMockService,
  ShiftMockService,
} from '../attendance/attendance-mock.services';
import { ShiftAssignmentMockService } from '../attendance/shift-assignment-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { mockError, mockResponse } from '../mock-response';
import { PayrollRunMockService } from '../payroll/payroll-mock.services';
import {
  BranchMockService,
  DepartmentMockService,
} from '../organization/organization-mock.services';
import { SandwichLeaveRuleMockService } from './sandwich-leave-rule-mock.service';

/** Roles that may submit late for someone else (the API: leave:Approve with employees:Edit). */
const HR_ROLES: readonly string[] = [ADMIN_ROLE_NAME, 'HR Officer'];

const DAY_STATUSES_TO_REPLACE = new Set(['Present', 'Late', 'Absent', 'Half Day']);

/** Entitlements are measured as of today for the current year and as of 31 December otherwise. */
function balanceAsOf(year: number): string {
  return balanceAsOfDate(year, todayIso());
}

/** Carry forward from the year the employee joined, each earlier year measured on its last day. */
function carryRule(employee: Employee, policies: readonly LeavePolicy[]): CarryForwardRule {
  return {
    firstYear: Number(employee.joiningDate.slice(0, 4)),
    entitlementOfYear: (type, year) =>
      resolveEntitlement(type, policies, employee, `${year}-12-31`),
  };
}

@Injectable({ providedIn: 'root' })
export class LeaveTypeMockService
  extends InMemoryCrudService<LeaveType>
  implements LeaveTypeDataService
{
  private readonly injector = inject(Injector);
  protected readonly entityLabel = 'Leave type';
  protected readonly activityCategory = 'leave';
  protected override readonly searchFields = ['code', 'name'] as const;
  protected override readonly codeFields = ['code'] as const;

  constructor() {
    super(MOCK_LEAVE_TYPES, 'leave_types');
  }

  protected override describe(entity: LeaveType): string {
    return entity.name;
  }

  protected override validate(candidate: LeaveType): void {
    this.ensureUnique(candidate, 'code', 'Leave type code');
    if (candidate.carryForward && candidate.maxCarryForwardDays > candidate.defaultDaysPerYear) {
      this.validationError('Carry-forward days cannot exceed the yearly entitlement.', {
        maxCarryForwardDays: 'Must not exceed the yearly entitlement.',
      });
    }
    // Only paid leave can become unpaid (the API refuses the switch on unpaid leave).
    if (candidate.sandwichRule && !candidate.isPaid) {
      this.validationError('Unpaid leave cannot follow the sandwich rule.', {
        sandwichRule: 'Only for paid leave.',
      });
    }
    if (Math.abs(candidate.applyCutoffMinutes ?? 0) > MAX_APPLY_CUTOFF_MINUTES) {
      this.validationError('The apply cutoff must be within 7 days of the shift start.', {
        applyCutoffMinutes: 'Must be within 7 days of the shift start.',
      });
    }
    if (candidate.maxConsecutiveDays < 1) {
      this.validationError('Maximum consecutive days must be at least 1.', {
        maxConsecutiveDays: 'Must be at least 1.',
      });
    }
  }

  protected override beforeDelete(entity: LeaveType): void {
    const applications = this.injector
      .get(LeaveApplicationMockService)
      .records()
      .filter((a) => a.leaveTypeId === entity.id).length;
    const policies = this.injector
      .get(LeavePolicyMockService)
      .records()
      .filter((p) => p.leaveTypeId === entity.id).length;
    this.ensureNotReferenced(entity.name, [
      ['application(s)', applications],
      ['policy(ies)', policies],
    ]);
  }
}

@Injectable({ providedIn: 'root' })
export class LeavePolicyMockService
  extends InMemoryCrudService<LeavePolicy>
  implements LeavePolicyDataService
{
  protected readonly entityLabel = 'Leave policy';
  protected readonly activityCategory = 'leave';
  protected override readonly searchFields = ['name'] as const;

  private readonly injector = inject(Injector);

  constructor() {
    super(MOCK_LEAVE_POLICIES, 'leave_policies');
  }

  /** Same rule as the API: current employees, the deciding policy today, gender-limited types. */
  usage(): Observable<LeavePolicyUsage[]> {
    return mockResponse(() => {
      const policies = this.store();
      const types = new Map(
        this.injector
          .get(LeaveTypeMockService)
          .records()
          .map((t) => [t.id, t]),
      );
      const typeIds = [...new Set(policies.map((p) => p.leaveTypeId))];
      const counts = new Map(policies.map((p) => [p.id, 0]));
      const asOf = todayIso();
      for (const e of this.injector.get(EmployeeMockService).records()) {
        if (!CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus)) continue;
        const service = monthsBetween(e.joiningDate, asOf);
        for (const typeId of typeIds) {
          const gender = types.get(typeId)?.eligibleGender;
          if (gender && gender !== e.gender) continue;
          const match = matchLeavePolicy(typeId, policies, e, service);
          if (match.kind === 'policy') {
            counts.set(match.policy.id, (counts.get(match.policy.id) ?? 0) + 1);
          }
        }
      }
      return [...counts].map(([leavePolicyId, employees]) => ({ leavePolicyId, employees }));
    }, this.latency);
  }

  protected override describe(entity: LeavePolicy): string {
    return entity.name;
  }

  protected override validate(candidate: LeavePolicy): void {
    this.ensureUnique(candidate, 'name', 'Policy name');
    const clash = this.store().some(
      (p) =>
        p.id !== candidate.id &&
        p.status === 'Active' &&
        candidate.status === 'Active' &&
        p.leaveTypeId === candidate.leaveTypeId &&
        p.jobGradeId === candidate.jobGradeId &&
        p.employmentType === candidate.employmentType,
    );
    if (clash) {
      this.validationError(
        'An active policy already exists for this leave type, grade and employment type.',
        {
          leaveTypeId: 'Another active policy covers the same group.',
        },
      );
    }
  }
}

@Injectable({ providedIn: 'root' })
export class LeaveApplicationMockService
  extends InMemoryCrudService<LeaveApplication>
  implements LeaveApplicationDataService
{
  private readonly employees = inject(EmployeeMockService);
  private readonly types = inject(LeaveTypeMockService);
  private readonly policies = inject(LeavePolicyMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly attendance = inject(AttendanceRecordMockService);
  private readonly user = inject(CurrentUserService);
  private readonly sandwichRules = inject(SandwichLeaveRuleMockService);
  /** Payroll runs read leave, so they are looked up only when needed. */
  private readonly injector = inject(Injector);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;

  protected readonly entityLabel = 'Leave application';
  protected readonly activityCategory = 'leave';
  protected override readonly searchFields = ['applicationNo', 'reason'] as const;

  constructor() {
    super(MOCK_LEAVE_APPLICATIONS, 'leave_applications');
  }

  protected override describe(entity: LeaveApplication): string {
    return entity.applicationNo;
  }

  /** Filters: equality fields plus `dateFrom` / `dateTo`, matched as an overlap with the leave dates. */
  protected override matchesFilters(
    item: LeaveApplication,
    filters: Partial<Record<string, unknown>>,
  ): boolean {
    const { dateFrom, dateTo, ...equality } = filters;
    return (
      matchesEqualityFilters(item, equality) &&
      (!dateFrom || (item.endDate !== null && item.endDate >= String(dateFrom))) &&
      (!dateTo || (item.startDate !== null && item.startDate <= String(dateTo)))
    );
  }

  /**
   * Working days between two dates, excluding weekends and the holidays that apply to the
   * employee's company (holidays for every company plus that company's own).
   */
  workingDays(startDate: string, endDate: string, employeeId: number): number {
    const companyId = this.employees.findById(employeeId)?.companyId ?? null;
    const holidays = holidayDatesFor(this.holidays.records(), companyId);
    return countWorkingDays(startDate, endDate, this.weekendDays, holidays);
  }

  protected override prepare(candidate: LeaveApplication, isNew: boolean): void {
    // A draft may be saved without its dates (both or neither) and without a reason (as in the API).
    candidate.startDate ||= null;
    candidate.endDate ||= null;
    candidate.reason = candidate.reason?.trim() || null;
    candidate.halfDayPeriod = candidate.halfDay ? (candidate.halfDayPeriod ?? null) : null;
    candidate.days = !hasDates(candidate)
      ? 0
      : candidate.halfDay
        ? 0.5
        : this.workingDays(candidate.startDate, candidate.endDate, candidate.employeeId);
    candidate.documentName ||= null;
    if (isNew) {
      const next = this.store().reduce((m, a) => Math.max(m, a.id), 0) + 1;
      candidate.applicationNo = `LV-${todayIso().slice(0, 4)}-${String(next).padStart(4, '0')}`;
      candidate.status = 'Draft';
      candidate.appliedOn = todayIso();
      candidate.approverId = null;
      candidate.actionedOn = null;
      candidate.approverRemarks = null;
      candidate.unpaidDays = [];
    }
  }

  protected override validate(candidate: LeaveApplication, isNew: boolean): void {
    if (!isNew && this.findById(candidate.id)?.status !== 'Draft') {
      this.conflictError('Only draft applications can be changed. Cancel a submitted one instead.');
    }
    const employee = this.employees.findById(candidate.employeeId);
    if (!employee) {
      this.validationError('The selected employee does not exist.', {
        employeeId: 'Choose an employee.',
      });
    }
    const type = this.types.findById(candidate.leaveTypeId);
    if (!type || type.status !== 'Active') {
      this.validationError('Choose an active leave type.', {
        leaveTypeId: 'Choose an active leave type.',
      });
    }
    if (type.eligibleGender && type.eligibleGender !== employee.gender) {
      this.validationError(`${type.name} is not available to this employee.`, {
        leaveTypeId: 'Not available for this employee.',
      });
    }
    if ((candidate.startDate === null) !== (candidate.endDate === null)) {
      this.validationError('Choose both the first and the last day, or neither.', {
        [candidate.startDate === null ? 'startDate' : 'endDate']: 'Choose this day too.',
      });
    }
    if (candidate.halfDay && (!hasDates(candidate) || candidate.startDate !== candidate.endDate)) {
      this.validationError('A half day must start and end on the same date.', {
        endDate: 'A half day covers a single date.',
      });
    }
    if (!hasDates(candidate)) {
      return; // a draft without dates: the date rules wait until it has them
    }
    if (candidate.endDate < candidate.startDate) {
      this.validationError('End date must be on or after the start date.', {
        endDate: 'Must be on or after the start date.',
      });
    }
    if (candidate.days <= 0) {
      this.validationError('The selected dates contain no working days.', {
        endDate: 'Choose dates that include a working day.',
      });
    }
    if (candidate.startDate < employee.joiningDate) {
      this.validationError('Leave cannot start before the joining date.', {
        startDate: `Must be on or after ${employee.joiningDate}.`,
      });
    }
    if (candidate.days > type.maxConsecutiveDays) {
      this.validationError(
        `${type.name} is limited to ${type.maxConsecutiveDays} consecutive days.`,
        {
          endDate: `At most ${type.maxConsecutiveDays} days at a time.`,
        },
      );
    }
    this.ensureNoOverlap(candidate);
  }

  /** Submitted and approved leave of the same employee must not overlap. */
  private ensureNoOverlap(candidate: DatedLeaveApplication): void {
    const clash = this.store().find(
      (a) =>
        a.id !== candidate.id &&
        a.employeeId === candidate.employeeId &&
        (a.status === 'Submitted' || a.status === 'Approved') &&
        hasDates(a) &&
        a.startDate <= candidate.endDate &&
        a.endDate >= candidate.startDate,
    );
    if (clash) {
      this.validationError(
        `These dates overlap ${clash.applicationNo} (${clash.startDate} – ${clash.endDate}).`,
        {
          startDate: `Overlaps ${clash.applicationNo}.`,
        },
      );
    }
  }

  protected override beforeDelete(entity: LeaveApplication): void {
    if (entity.status !== 'Draft') {
      this.conflictError('Only draft applications can be deleted. Cancel a submitted one instead.');
    }
  }

  /**
   * Days still available for a type (entitlement − approved − pending) in a year, ignoring one
   * application. Leave counts in the year it starts, as in the API.
   */
  availableDays(employee: Employee, type: LeaveType, excludeId: number, year: number): number {
    const mine = this.store().filter((a) => a.employeeId === employee.id && a.id !== excludeId);
    const balance = computeLeaveBalances(
      [type],
      mine,
      employee.gender,
      year,
      (t) => resolveEntitlement(t, this.policies.records(), employee, balanceAsOf(year)),
      carryRule(employee, this.policies.records()),
    )[0];
    return balance?.available ?? 0;
  }

  private change(id: number, changes: Partial<LeaveApplication>): LeaveApplication {
    const updated = { ...this.require(id), ...changes };
    this.store.update((items) => items.map((a) => (a.id === id ? updated : a)));
    return updated;
  }

  submit(id: number): Observable<LeaveApplication> {
    return this.respond(() => {
      const application = this.require(id);
      if (application.status !== 'Draft') {
        this.conflictError(`Only a draft can be submitted (this one is ${application.status}).`);
      }
      // A draft saved without dates or a reason cannot be submitted yet (as in the API).
      if (!hasDates(application)) {
        this.validationError('Choose the dates before submitting.', {
          startDate: 'Choose the first and last day.',
        });
      }
      if (application.days <= 0) {
        this.validationError('The selected dates contain no working days.', {
          endDate: 'Choose dates that include a working day.',
        });
      }
      if (!application.reason?.trim()) {
        this.validationError('Reason is required.', { reason: 'Reason is required.' });
      }
      const employee = this.employees.findById(application.employeeId)!;
      const type = this.types.findById(application.leaveTypeId)!;
      if (application.startDate < employee.joiningDate) {
        this.validationError('Leave cannot start before the joining date.', {
          startDate: `Must be on or after ${employee.joiningDate}.`,
        });
      }
      if (application.days > type.maxConsecutiveDays) {
        this.validationError(
          `${type.name} is limited to ${type.maxConsecutiveDays} consecutive days.`,
          { endDate: `At most ${type.maxConsecutiveDays} days at a time.` },
        );
      }
      this.ensureNoOverlap(application);
      if (type.requiresDocument && !application.documentName) {
        this.validationError(
          `${type.name} needs a supporting document before it can be submitted.`,
          {
            documentName: 'A supporting document is required.',
          },
        );
      }
      // The balance of the year the leave starts in (the API does the same).
      const year = Number(application.startDate.slice(0, 4));
      const available = this.availableDays(employee, type, id, year);
      if (application.days > available) {
        this.conflictError(
          `Insufficient ${type.name} balance: ${application.days} day(s) requested, ${available} available.`,
        );
      }
      this.ensureInTime(application, employee, type);
      const submitted = this.change(id, { status: 'Submitted', appliedOn: todayIso() });
      this.activity.record('leave', `${application.applicationNo} submitted for approval`);
      return submitted;
    });
  }

  /** The type's apply cutoff. HR may submit late for someone else, not for themselves (as in the API). */
  private ensureInTime(
    application: DatedLeaveApplication,
    employee: Employee,
    type: LeaveType,
  ): void {
    const cutoff = type.applyCutoffMinutes ?? null;
    const user = this.user.current();
    const forSomeoneElse = user.employeeId !== employee.id;
    if (cutoff === null || (forSomeoneElse && user.roles.some((r) => HR_ROLES.includes(r)))) {
      return;
    }
    const schedule = this.injector.get(ShiftAssignmentMockService);
    const counted = eachDay(application.startDate, application.endDate).filter(
      (day) => this.workingDays(day, day, employee.id) > 0,
    );
    const day =
      counted.find((d) => schedule.scheduledDay(employee, d).isWorkDay) ??
      counted[0] ??
      application.startDate;
    const shiftId = schedule.scheduledDay(employee, day).shiftId ?? employee.shiftId;
    const shift = shiftId === null ? null : this.injector.get(ShiftMockService).findById(shiftId);
    if (!shift) return;
    const { date, time } = leaveDeadline(day, shift, application.halfDayPeriod ?? null, cutoff);
    if (`${todayIso()} ${nowTime()}` < `${date} ${time}`) return;
    const until = `${time} on ${date.split('-').reverse().join('/')}`;
    this.validationError(`${type.name} must be requested before ${until}.`, {
      startDate: `Too late: apply before ${until}.`,
    });
  }

  decide(id: number, decision: LeaveDecision, remarks: string): Observable<LeaveApplication> {
    return this.respond(() => {
      const application = this.require(id);
      if (application.status !== 'Submitted') {
        this.conflictError(
          `Only submitted applications can be decided (this one is ${application.status}).`,
        );
      }
      const approver = this.user.current();
      if (approver.employeeId === application.employeeId) {
        this.conflictError('You cannot decide your own leave request.');
      }
      if (decision === 'Rejected' && !remarks.trim()) {
        this.validationError('Give a reason for rejecting the request.', {
          approverRemarks: 'A reason is required.',
        });
      }
      const decided = this.change(id, {
        status: decision,
        approverId: approver.employeeId,
        actionedOn: todayIso(),
        approverRemarks: remarks.trim() || null,
        actionedByName: approver.displayName,
      });
      if (decision === 'Approved') {
        this.markAttendanceOnLeave(decided);
        this.workOutUnpaidDays(id);
      }
      this.activity.record('leave', `${application.applicationNo} ${decision.toLowerCase()}`);
      return this.require(id);
    });
  }

  cancel(id: number, remarks: string): Observable<LeaveApplication> {
    return this.respond(() => {
      const application = this.require(id);
      if (application.status !== 'Submitted' && application.status !== 'Approved') {
        this.conflictError(
          `Only submitted or approved leave can be cancelled (this one is ${application.status}).`,
        );
      }
      if (
        application.status === 'Approved' &&
        application.startDate !== null &&
        application.startDate <= todayIso()
      ) {
        this.conflictError('Leave that has already started cannot be cancelled.');
      }
      this.change(id, {
        status: 'Cancelled',
        actionedOn: todayIso(),
        approverRemarks: remarks.trim() || null,
        actionedByName: this.user.current().displayName,
      });
      this.workOutUnpaidDays(id);
      this.activity.record('leave', `${application.applicationNo} cancelled`);
      return this.require(id);
    });
  }

  // ---- Sandwich rule (the same as the API's UnpaidLeaveDayService) ------------------------------

  previewUnpaidDays(request: UnpaidLeaveRequest): Observable<UnpaidLeavePreview[]> {
    return this.respond(() => this.forecast(request, true));
  }

  unpaidDaysOnApproval(id: number): Observable<UnpaidLeavePreview[]> {
    return this.respond(() => {
      const a = this.require(id);
      return a.status === 'Submitted' && hasDates(a)
        ? this.forecast({ ...a, applicationId: a.id }, false)
        : [];
    });
  }

  waiveUnpaidDays(
    id: number,
    dates: readonly string[],
    reason: string,
  ): Observable<LeaveApplication> {
    return this.respond(() => {
      const application = this.requireApprovedOfOthers(id);
      const days = application.unpaidDays ?? [];
      const chosen = days.filter((d) => d.outcome === 'Unpaid' && dates.includes(d.date));
      if (chosen.length === 0 || chosen.length !== new Set(dates).size) {
        this.validationError('Choose unpaid days of this leave.', {
          dates: 'Choose unpaid days of this leave.',
        });
      }
      if (!reason.trim()) {
        this.validationError('Give a reason for keeping the day paid.', {
          reason: 'A reason is required.',
        });
      }
      if (chosen.some((d) => this.monthClosed(d.date))) {
        this.conflictError(
          'The payroll of that month is finished, so its unpaid days can no longer be waived.',
        );
      }
      const employee = this.employees.findById(application.employeeId)!;
      const type = this.types.findById(application.leaveTypeId)!;
      const year = Number(application.startDate!.slice(0, 4));
      const available = this.availableDays(employee, type, 0, year);
      if (chosen.length > available) {
        this.conflictError(
          `Insufficient balance to keep the leave paid: ${chosen.length} day(s) needed, ${available} available.`,
        );
      }
      const waivedByName = this.user.current().displayName;
      const changed = this.change(id, {
        unpaidDays: days.map((d) =>
          chosen.includes(d)
            ? {
                ...d,
                outcome: 'Waived',
                reason: reason.trim(),
                waivedByName,
                waivedOn: todayIso(),
              }
            : d,
        ),
      });
      this.activity.record('leave', `${application.applicationNo} unpaid days kept paid`);
      return changed;
    });
  }

  refreshUnpaidDays(id: number): Observable<LeaveApplication> {
    return this.respond(() => {
      const application = this.requireApprovedOfOthers(id);
      this.workOutUnpaidDays(id, true);
      this.activity.record('leave', `${application.applicationNo} unpaid days worked out again`);
      return this.require(id);
    });
  }

  /** What a payroll run says about the rule: days it would decide differently now (as the API). */
  sandwichWarnings(employee: Employee, start: string, end: string): string[] {
    const mine = this.store().filter(
      (a) => a.employeeId === employee.id && a.status === 'Approved',
    );
    const found = new Set(
      sandwichUnpaidDays(
        this.sandwichRules.forCompany(employee.companyId),
        sandwichSpans(mine, this.types.records()),
        this.daysOff(employee.id),
      ).map((d) => d.date),
    );
    const stored = new Map(
      mine.flatMap((a) => (a.unpaidDays ?? []).map((d) => [d.date, d.outcome] as const)),
    );
    const dates = [...new Set([...found, ...stored.keys()])].sort();
    const deducted = (d: string) => stored.get(d) === 'Unpaid';
    const paid = (d: string) => !deducted(d) && stored.get(d) !== 'Waived';
    const before = addDays(start, -1).slice(0, 7);
    const inRun = (d: string) => d >= start && d <= end;
    const finished = (d: string) => d.slice(0, 7) === before && this.monthClosed(d);
    const warnings: string[] = [];
    const warn = (wanted: (d: string) => boolean, text: string) => {
      const days = dates.filter(wanted);
      if (!days.length) return;
      const more = days.length > 10 ? ` and ${days.length - 10} more day(s)` : '';
      warnings.push(
        `${employee.employeeCode}: leave on ${days.slice(0, 10).join(', ')}${more} ${text}`,
      );
    };
    warn(
      (d) => inRun(d) && deducted(d) && !found.has(d),
      'is deducted as unpaid, but the sandwich rule no longer finds it. Work the unpaid days of the leave out again before approving.',
    );
    warn(
      (d) => inRun(d) && paid(d) && found.has(d),
      'is paid, but the sandwich rule finds it unpaid now. Work the unpaid days of the leave out again before approving.',
    );
    warn(
      (d) => finished(d) && deducted(d) && !found.has(d),
      'was deducted in a finished payroll, but the sandwich rule no longer finds it. Pay it back with a pay item if needed.',
    );
    warn(
      (d) => finished(d) && paid(d) && found.has(d),
      'stayed paid, because its payroll was finished when the sandwich rule found it. Deduct it with a pay item if needed.',
    );
    return warnings;
  }

  private requireApprovedOfOthers(id: number): LeaveApplication {
    const application = this.require(id);
    if (this.user.current().employeeId === application.employeeId) {
      this.conflictError('You cannot change the unpaid days of your own leave.');
    }
    if (application.status !== 'Approved') {
      this.conflictError(
        `Only approved leave has unpaid days (this one is ${application.status}).`,
      );
    }
    return application;
  }

  private daysOff(employeeId: number): SandwichDaysOff {
    return {
      weekendDays: this.weekendDays,
      holidays: holidayDatesFor(
        this.holidays.records(),
        this.employees.findById(employeeId)?.companyId,
      ),
      workedDays: new Set(
        this.attendance
          .records()
          .filter((r) => r.employeeId === employeeId && r.checkIn)
          .map((r) => r.date),
      ),
    };
  }

  /** The payroll of the month of a day has left Draft, so its payslips no longer change. */
  private monthClosed(date: string): boolean {
    return this.injector
      .get(PayrollRunMockService)
      .records()
      .some((r) => r.status !== 'Draft' && r.startDate <= date && date <= r.endDate);
  }

  private forecast(request: UnpaidLeaveRequest, includeSubmitted: boolean): UnpaidLeavePreview[] {
    const rule = this.sandwichRules.forCompany(
      this.employees.findById(request.employeeId)?.companyId,
    );
    const type = this.types.findById(request.leaveTypeId);
    if (!sandwichRuleIsOn(rule) || !type?.sandwichRule || !type.isPaid) return [];
    const id = request.applicationId ?? 0;
    const others = sandwichSpans(
      this.store().filter(
        (a) =>
          a.employeeId === request.employeeId &&
          a.id !== id &&
          (a.status === 'Approved' || (includeSubmitted && a.status === 'Submitted')),
      ),
      this.types.records(),
    );
    const off = this.daysOff(request.employeeId);
    const find = (spans: SandwichSpan[]) => sandwichUnpaidDays(rule, spans, off);
    const already = new Set(find(others).map((d) => d.date));
    return find([...others, sandwichSpan({ ...request, id })])
      .filter((d) => !already.has(d.date))
      .map((d) => ({
        date: d.date,
        applicationNo: d.applicationId === id ? null : this.require(d.applicationId).applicationNo,
        monthClosed: this.monthClosed(d.date),
      }));
  }

  /**
   * Stores the unpaid days of this leave and of the leave in a row with it. Waived days stay waived
   * and days of a finished payroll month do not change. A rule that is off changes nothing, except
   * with `always`.
   */
  private workOutUnpaidDays(id: number, always = false): void {
    const target = this.require(id);
    if (!hasDates(target)) return;
    const rule = this.sandwichRules.forCompany(
      this.employees.findById(target.employeeId)?.companyId,
    );
    if (
      !always &&
      !sandwichRuleIsOn(rule) &&
      (target.status === 'Approved' || !target.unpaidDays?.length)
    ) {
      return;
    }
    const approved = this.store().filter(
      (a) => a.employeeId === target.employeeId && a.status === 'Approved',
    );
    const off = this.daysOff(target.employeeId);
    const changing = sandwichConnected(
      sandwichSpan(target),
      approved.filter((a) => a.id !== id && hasDates(a)).map((a) => sandwichSpan(a as never)),
      off,
    ).add(id);
    const found = sandwichUnpaidDays(rule, sandwichSpans(approved, this.types.records()), off);
    for (const applicationId of changing) {
      const dates = found.filter((d) => d.applicationId === applicationId).map((d) => d.date);
      const kept = (this.require(applicationId).unpaidDays ?? [])
        .filter((d) => dates.includes(d.date) || this.monthClosed(d.date))
        .map((d) =>
          d.outcome === 'MonthClosed' && !this.monthClosed(d.date)
            ? { ...d, outcome: 'Unpaid' as const }
            : d,
        );
      const added = dates
        .filter((date) => !kept.some((d) => d.date === date))
        .map<LeaveUnpaidDay>((date) => ({
          date,
          outcome: this.monthClosed(date) ? 'MonthClosed' : 'Unpaid',
          reason: null,
          waivedByName: null,
          waivedOn: null,
        }));
      this.change(applicationId, {
        unpaidDays: [...kept, ...added].sort((a, b) => a.date.localeCompare(b.date)),
      });
    }
  }

  /**
   * Approved leave replaces existing attendance records for the covered working days up to today.
   * Half-day leave keeps the punches and works the day's late minutes out again.
   */
  private markAttendanceOnLeave(application: LeaveApplication): void {
    const today = todayIso();
    if (!hasDates(application)) return;
    for (const record of this.attendance.records()) {
      if (
        record.employeeId === application.employeeId &&
        record.date >= application.startDate &&
        record.date <= application.endDate &&
        record.date <= today &&
        DAY_STATUSES_TO_REPLACE.has(record.status)
      ) {
        if (application.halfDay) {
          this.attendance.rederive(record.id);
          continue;
        }
        this.attendance.patchRecord(record.id, {
          status: 'On Leave',
          checkIn: null,
          checkOut: null,
          workedMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          overtimeMinutes: 0,
          remarks: application.applicationNo,
        });
      }
    }
  }
}

@Injectable({ providedIn: 'root' })
export class LeaveBalanceMockService implements LeaveBalanceDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly employees = inject(EmployeeMockService);
  private readonly departments = inject(DepartmentMockService);
  private readonly branches = inject(BranchMockService);
  private readonly types = inject(LeaveTypeMockService);
  private readonly policies = inject(LeavePolicyMockService);
  private readonly applications = inject(LeaveApplicationMockService);

  private balancesFor(employee: Employee, year: number): LeaveBalance[] {
    const asOf = balanceAsOf(year);
    return computeLeaveBalances(
      this.types.records(),
      this.applications.records().filter((a) => a.employeeId === employee.id),
      employee.gender,
      year,
      (type) => resolveEntitlement(type, this.policies.records(), employee, asOf),
      carryRule(employee, this.policies.records()),
    );
  }

  getForEmployee(employeeId: number, year: number): Observable<LeaveBalance[]> {
    return mockResponse(() => {
      const employee = this.employees.findById(employeeId);
      if (!employee) {
        throw mockError('NotFound', `Employee #${employeeId} was not found.`);
      }
      return this.balancesFor(employee, year);
    }, this.latency);
  }

  /** Every current employee's balances for a year, unpaged (used by the Excel export). */
  rowsNow(
    request: Pick<LeaveBalanceQuery, 'year' | 'search' | 'departmentId' | 'branchId'>,
  ): EmployeeLeaveBalances[] {
    const needle = request.search.trim().toLowerCase();
    return this.employees
      .records()
      .filter(
        (e) =>
          CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus) &&
          (request.departmentId === null || e.departmentId === request.departmentId) &&
          (request.branchId === null || e.branchId === request.branchId) &&
          (!needle || `${fullName(e)} ${e.employeeCode}`.toLowerCase().includes(needle)),
      )
      .map((e) => ({
        employeeId: e.id,
        employeeCode: e.employeeCode,
        employeeName: fullName(e),
        departmentId: e.departmentId,
        departmentName: this.departments.findById(e.departmentId)?.name ?? '—',
        branchId: e.branchId,
        branchName: this.branches.findById(e.branchId)?.name ?? '—',
        balances: this.balancesFor(e, request.year),
      }));
  }

  query(request: LeaveBalanceQuery): Observable<PagedResult<EmployeeLeaveBalances>> {
    return mockResponse(() => {
      const rows = this.rowsNow(request);
      const sort = request.sort?.active
        ? request.sort
        : { active: 'employeeCode', direction: 'asc' as const };
      return paginate(sortItems(rows, sort), request.pageIndex, request.pageSize);
    }, this.latency);
  }
}

@Injectable({ providedIn: 'root' })
export class LeaveCalendarMockService implements LeaveCalendarDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;
  private readonly employees = inject(EmployeeMockService);
  private readonly types = inject(LeaveTypeMockService);
  private readonly applications = inject(LeaveApplicationMockService);
  private readonly holidays = inject(HolidayMockService);
  private readonly departments = inject(DepartmentMockService);

  getMonth(query: LeaveCalendarQuery): Observable<LeaveCalendarMonth> {
    return mockResponse(() => {
      const first = `${query.month}-01`;
      const last = endOfMonth(first);
      // Whole Monday → Sunday weeks around the month.
      const gridStart = addDays(first, -((dayOfWeek(first) + 6) % 7));
      const gridEnd = addDays(last, (7 - dayOfWeek(last)) % 7);
      // With a department chosen, only the holidays of its company; otherwise every company's
      // (a date may hold one holiday per company: their names are joined).
      const companyId =
        query.departmentId === null
          ? undefined
          : (this.departments.findById(query.departmentId)?.companyId ?? null);
      const holidayByDate = new Map<string, string[]>();
      for (const h of this.holidays.records()) {
        if (companyId !== undefined && !holidayAppliesTo(h, companyId)) continue;
        holidayByDate.set(h.date, [...(holidayByDate.get(h.date) ?? []), h.name]);
      }
      const employeeById = new Map(this.employees.records().map((e) => [e.id, e]));
      const typeById = new Map(this.types.records().map((t) => [t.id, t]));

      const relevant = this.applications
        .records()
        .filter(hasDates)
        .filter(
          (a) =>
            (a.status === 'Approved' || (query.includePending && a.status === 'Submitted')) &&
            a.startDate <= gridEnd &&
            a.endDate >= gridStart &&
            (query.leaveTypeId === null || a.leaveTypeId === query.leaveTypeId) &&
            (query.departmentId === null ||
              employeeById.get(a.employeeId)?.departmentId === query.departmentId),
        );

      const days: LeaveCalendarDay[] = [];
      for (let date = gridStart; date <= gridEnd; date = addDays(date, 1)) {
        days.push({
          date,
          inMonth: date >= first && date <= last,
          isWeekend: this.weekendDays.includes(dayOfWeek(date)),
          holiday: holidayByDate.get(date)?.join(', ') ?? null,
          entries: relevant
            .filter((a) => date >= a.startDate && date <= a.endDate)
            .map((a) => ({
              applicationId: a.id,
              employeeId: a.employeeId,
              employeeName: employeeById.has(a.employeeId)
                ? fullName(employeeById.get(a.employeeId)!)
                : `#${a.employeeId}`,
              leaveTypeId: a.leaveTypeId,
              leaveTypeName: typeById.get(a.leaveTypeId)?.name ?? 'Leave',
              color: typeById.get(a.leaveTypeId)?.color ?? '#6b7280',
              status: a.status as 'Approved' | 'Submitted',
              halfDay: a.halfDay,
              startDate: a.startDate,
              endDate: a.endDate,
              halfDayPeriod: a.halfDay ? a.halfDayPeriod : null,
              departmentName: this.departmentName(employeeById.get(a.employeeId)?.departmentId),
            }))
            .sort((x, y) => x.employeeName.localeCompare(y.employeeName)),
        });
      }
      return { month: query.month, days };
    }, this.latency);
  }

  private departmentName(id: number | undefined): string | null {
    return id === undefined ? null : (this.departments.findById(id)?.name ?? null);
  }
}
