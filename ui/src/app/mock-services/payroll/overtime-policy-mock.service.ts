import { Injectable, Injector, Signal, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { Shift } from '../../core/models/attendance.models';
import { Employee } from '../../core/models/employee.models';
import {
  OvertimeLimits,
  OvertimePolicy,
  OvertimePolicyInput,
  OvertimePolicyRevision,
  OvertimePreview,
  OvertimePreviewRequest,
} from '../../core/models/overtime-policy.models';
import { OvertimePolicyDataService } from '../../core/services/data/overtime-policy-data.service';
import {
  OVERTIME_MAX_MINUTES,
  OVERTIME_MIN_MINUTES,
  OvertimeDay,
  classifyOvertimeDay,
  groupPoints,
  minuteRange,
  previewOvertime,
  resolveOvertimePolicy,
  sameGroup,
  shiftHours,
} from '../../core/utilities/overtime-calc';
import {
  MAX_AMOUNT,
  OvertimePolicyViolation,
  overtimePolicyInput,
  overtimePolicyViolations,
  overtimeRuleViolations,
  violationErrors,
  violationSummary,
} from '../../core/utilities/overtime-policy-rules';
import { dayRulesFor } from '../../core/utilities/shift-rotation';
import {
  DEFAULT_OVERTIME_POLICY,
  MOCK_OVERTIME_POLICIES,
  StoredOvertimePolicy,
} from '../../mock-data/payroll/overtime-policies.mock';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { HolidayMockService, ShiftMockService } from '../attendance/attendance-mock.services';
import { ShiftAssignmentMockService } from '../attendance/shift-assignment-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { mockError, mockResponse } from '../mock-response';
import {
  CompanyMockService,
  JobGradeMockService,
} from '../organization/organization-mock.services';
import { persistedSignal } from '../persistence';
import { initialRecords } from '../seed-mode';
// The import cycle is safe: these classes are only touched inside methods, never at load time.
import { PayslipMockService } from './payroll-mock.services';
import { SalaryComponentMockService } from './payroll-setup-mock.services';

// The texts are the API's (OvertimePolicy.cs, OvertimePolicySupport.cs and OvertimePolicyHandlers.cs).
const USED = 'This policy is used by a payslip. Revise it from a later date instead.';
const ALWAYS_IN_FORCE = 'The policy for everyone must always be in force.';
export const NO_POLICY_FOR_EVERYONE = 'There is no overtime policy for everyone. Add one first.';

/**
 * Overtime policies (demo), with the rules of docs/modules/overtime-policy.md section 9: versions of a
 * group never overlap, the group for everyone is always in force, and a policy used by a payslip is
 * only revised or ended.
 */
@Injectable({ providedIn: 'root' })
export class OvertimePolicyMockService implements OvertimePolicyDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly activity = inject(ActivityMockService);
  private readonly injector = inject(Injector);

  private readonly store = persistedSignal<StoredOvertimePolicy[]>(
    'overtime_policies',
    () =>
      structuredClone(
        initialRecords(MOCK_OVERTIME_POLICIES, [DEFAULT_OVERTIME_POLICY]),
      ) as StoredOvertimePolicy[],
  );
  /** Every version, for other mock services only. */
  readonly records: Signal<StoredOvertimePolicy[]> = this.store.asReadonly();

  getAll(): Observable<OvertimePolicy[]> {
    return this.respond(() => this.store().map((p) => this.toPolicy(p)));
  }

  getById(id: number): Observable<OvertimePolicy> {
    return this.respond(() => this.toPolicy(this.require(id)));
  }

  create(input: OvertimePolicyInput): Observable<OvertimePolicy> {
    return this.respond(() => {
      const candidate = { ...this.clean(input), id: this.nextId() };
      this.refuse(overtimePolicyViolations(candidate));
      this.checkReferences(candidate);
      this.checkGroup(candidate);
      this.store.update((items) => [...items, candidate]);
      this.log(candidate, 'created');
      return this.toPolicy(candidate);
    });
  }

  update(id: number, input: OvertimePolicyInput): Observable<OvertimePolicy> {
    return this.respond(() => {
      const existing = this.require(id);
      this.refuseUsed(existing);
      const candidate = { ...this.clean(input), id };
      this.refuse(overtimePolicyViolations(candidate));
      this.checkReferences(candidate);
      if (isEveryone(existing) && !isEveryone(candidate)) {
        const message = 'The policy for everyone must stay for everyone.';
        throw mockError('Validation', message, { companyId: message });
      }
      this.checkGroup(candidate);
      this.store.update((items) => items.map((p) => (p.id === id ? candidate : p)));
      this.log(candidate, 'updated');
      return this.toPolicy(candidate);
    });
  }

  delete(id: number): Observable<void> {
    return this.respond(() => {
      const existing = this.require(id);
      this.refuseUsed(existing);
      const versions = this.versionsOf(existing);
      const dayBefore = addDays(existing.effectiveFrom, -1);
      const before = versions.find((p) => p.id !== id && p.effectiveTo === dayBefore);
      if (isEveryone(existing) && !before) {
        throw mockError(
          'Conflict',
          versions.length === 1
            ? 'The only version of the policy for everyone cannot be deleted.'
            : 'The first version of the policy for everyone cannot be deleted: the dates it covers would have no policy.',
        );
      }
      this.store.update((items) =>
        items
          .filter((p) => p.id !== id)
          .map((p) => (p.id === before?.id ? { ...p, effectiveTo: existing.effectiveTo } : p)),
      );
      this.log(existing, 'deleted');
    });
  }

  revise(id: number, revision: OvertimePolicyRevision): Observable<OvertimePolicy> {
    return this.respond(() => {
      const existing = this.require(id);
      const candidate: StoredOvertimePolicy = {
        ...this.clean({
          ...revision,
          companyId: existing.companyId,
          jobGradeId: existing.jobGradeId,
          employmentType: existing.employmentType,
          effectiveTo: null,
        }),
        id: this.nextId(),
      };
      const from = candidate.effectiveFrom;
      const { effectiveFrom, effectiveTo } = existing;
      const used = this.lastUsedOn(id);
      const date: OvertimePolicyViolation[] = [];
      const add = (message: string, summary: string) =>
        date.push({ field: 'effectiveFrom', message, summary });
      if (!from) add('Start date is required.', 'Start date is required.');
      else if (from <= effectiveFrom) {
        add(
          `Must be after ${effectiveFrom}.`,
          `A revision must start after ${effectiveFrom}, the start of the version it revises.`,
        );
      } else if (effectiveTo !== null && from > effectiveTo) {
        add(
          `Must be on or before ${effectiveTo}.`,
          `A revision must start on or before ${effectiveTo}, the last day of the version it revises.`,
        );
      } else if (used !== null && from <= used) {
        add(
          `Must be after ${used}.`,
          `A payslip uses this policy up to ${used}. Choose a later date, or return that payroll period to draft first.`,
        );
      }
      this.refuse([...date, ...overtimeRuleViolations(candidate)]);
      this.checkComponents(candidate);
      candidate.effectiveTo = effectiveTo;
      this.store.update((items) => [
        ...items.map((p) => (p.id === id ? { ...p, effectiveTo: addDays(from, -1) } : p)),
        candidate,
      ]);
      this.log(candidate, `revised from ${from}`);
      return this.toPolicy(candidate);
    });
  }

  end(id: number, effectiveTo: string): Observable<OvertimePolicy> {
    return this.respond(() => {
      const existing = this.require(id);
      if (isEveryone(existing)) {
        throw mockError(
          'Conflict',
          'The policy for everyone cannot end. Revise it from a later date instead.',
        );
      }
      const used = this.lastUsedOn(id);
      const current = existing.effectiveTo;
      const refuse = (message: string, summary = message) =>
        this.refuse([{ field: 'effectiveTo', message, summary }]);
      if (!effectiveTo) refuse('End date is required.');
      if (effectiveTo < existing.effectiveFrom) {
        refuse(
          `Must be on or after ${existing.effectiveFrom}.`,
          'The end date cannot be before the start date.',
        );
      }
      if (current !== null && effectiveTo > current) {
        refuse(
          `Must be on or before ${current}.`,
          `The policy already ends on ${current}; its end cannot move later.`,
        );
      }
      if (used !== null && effectiveTo < used) {
        refuse(`Must be on or after ${used}.`, `A payslip uses this policy up to ${used}.`);
      }
      const ended = { ...existing, effectiveTo };
      this.store.update((items) => items.map((p) => (p.id === id ? ended : p)));
      this.log(ended, `ends on ${effectiveTo}`);
      return this.toPolicy(ended);
    });
  }

  preview(request: OvertimePreviewRequest): Observable<OvertimePreview> {
    return this.respond(() => {
      const example: OvertimePolicyViolation[] = [];
      const add = (broken: boolean, field: string, message: string) => {
        if (broken) example.push({ field, message, summary: message });
      };
      const { basicSalary, workingDays, startTime, endTime, shiftHours } = request;
      add(!(basicSalary >= 0), 'basicSalary', 'Must be 0 or more.');
      add(basicSalary > MAX_AMOUNT, 'basicSalary', `Must be at most ${MAX_AMOUNT}.`);
      add(!(workingDays >= 0 && workingDays <= 31), 'workingDays', 'Enter 0 to 31 days.');
      const range = minuteRange(startTime || '00:00', endTime || '00:00');
      const minutes = range.end - range.start;
      add(
        !(minutes > 0 && minutes <= OVERTIME_MAX_MINUTES),
        'endTime',
        'Duration must be between 1 minute and 12 hours.',
      );
      add((shiftHours ?? 0) < 0 || (shiftHours ?? 0) > 24, 'shiftHours', 'Enter 0 to 24 hours.');
      this.refuse(example);
      const policy = { ...request.policy, name: request.policy.name?.trim() || 'Preview' };
      this.refuse(overtimeRuleViolations(policy));
      this.checkComponents(policy);
      if (groupPoints(policy) > 0 && !this.hasPolicyForEveryone()) {
        throw mockError('Conflict', NO_POLICY_FOR_EVERYONE);
      }
      return previewOvertime(request, this.injector.get(SalaryComponentMockService).records());
    });
  }

  // ---- For other mock services ------------------------------------------------------------------

  countForComponent(componentId: number): number {
    return this.store().filter((p) => p.componentIds.includes(componentId)).length;
  }

  /** The group for everyone has at least one version. */
  hasPolicyForEveryone(): boolean {
    return this.store().some(isEveryone);
  }

  // ---- Rules --------------------------------------------------------------------------------------

  private checkReferences(candidate: StoredOvertimePolicy): void {
    const { companyId, jobGradeId } = candidate;
    const missing: OvertimePolicyViolation[] = [];
    if (companyId !== null && !this.injector.get(CompanyMockService).findById(companyId)) {
      missing.push({
        field: 'companyId',
        message: 'Choose an existing company.',
        summary: `Company #${companyId} was not found.`,
      });
    }
    if (jobGradeId !== null && !this.injector.get(JobGradeMockService).findById(jobGradeId)) {
      missing.push({
        field: 'jobGradeId',
        message: 'Choose an existing job grade.',
        summary: `Job grade #${jobGradeId} was not found.`,
      });
    }
    this.refuse(missing);
    this.checkComponents(candidate);
  }

  /** Every chosen component exists and is an earning. */
  private checkComponents(policy: Pick<OvertimePolicyInput, 'componentIds' | 'baseType'>): void {
    if (policy.baseType !== 'BasicPlusComponents') return;
    const components = this.injector.get(SalaryComponentMockService);
    const chosen = policy.componentIds.map((c) => components.findById(c));
    if (chosen.some((c) => !c)) {
      throw mockError('Validation', 'Some chosen components no longer exist.', {
        componentIds: 'Choose existing components.',
      });
    }
    if (chosen.some((c) => c!.type !== 'Earning')) {
      throw mockError('Validation', 'Every chosen component must be an earning.', {
        componentIds: 'Choose earnings only.',
      });
    }
  }

  /** The versions of the candidate's group must not overlap; the group for everyone has no gap or end. */
  private checkGroup(candidate: StoredOvertimePolicy): void {
    const before = this.versionsOf(candidate);
    const others = before.filter((p) => p.id !== candidate.id);
    const overlaps = others.some(
      (p) =>
        p.effectiveFrom <= (candidate.effectiveTo ?? '9999-12-31') &&
        candidate.effectiveFrom <= (p.effectiveTo ?? '9999-12-31'),
    );
    if (overlaps) {
      throw mockError(
        'Validation',
        'Another version of this group is in force in that period. Revise it instead.',
        { effectiveFrom: 'Another version of this group is in force in that period.' },
      );
    }
    if (!isEveryone(candidate)) return;
    const after = sorted([...others, candidate]);
    const refuse = (field: string, detail: string): never => {
      throw mockError('Validation', ALWAYS_IN_FORCE, { [field]: `${ALWAYS_IN_FORCE} ${detail}` });
    };
    const first = before[0]?.effectiveFrom;
    if (first && after[0].effectiveFrom > first) {
      refuse('effectiveFrom', `It must start on or before ${first}.`);
    }
    if (after[after.length - 1].effectiveTo !== null) {
      refuse('effectiveTo', 'Leave the end date empty.');
    }
    if (after.some((p, i) => i > 0 && after[i - 1].effectiveTo !== addDays(p.effectiveFrom, -1))) {
      refuse('effectiveFrom', 'Its versions must follow each other without a gap.');
    }
  }

  private refuse(violations: readonly OvertimePolicyViolation[]): void {
    if (violations.length) {
      throw mockError('Validation', violationSummary(violations), violationErrors(violations));
    }
  }

  private refuseUsed(policy: StoredOvertimePolicy): void {
    if (this.lastUsedOn(policy.id) !== null) throw mockError('Conflict', USED);
  }

  /** The last overtime date of the policy on any payslip, Pending Approval included. */
  private lastUsedOn(id: number): string | null {
    return this.injector.get(PayslipMockService).lastOvertimeDateOf(id);
  }

  private versionsOf(policy: StoredOvertimePolicy): StoredOvertimePolicy[] {
    return sorted(this.store().filter((p) => sameGroup(p, policy)));
  }

  private clean(input: OvertimePolicyInput): OvertimePolicyInput {
    const copy = overtimePolicyInput(structuredClone(input));
    return {
      ...copy,
      name: copy.name?.trim() ?? '',
      // Components the base does not use are not kept.
      componentIds: copy.baseType === 'BasicPlusComponents' ? copy.componentIds : [],
    };
  }

  private toPolicy(stored: StoredOvertimePolicy): OvertimePolicy {
    const lastUsedOn = this.lastUsedOn(stored.id);
    const today = todayIso();
    return {
      ...stored,
      isDefault: isEveryone(stored),
      isUsed: lastUsedOn !== null,
      lastUsedOn,
      status:
        stored.effectiveFrom > today
          ? 'Upcoming'
          : stored.effectiveTo !== null && stored.effectiveTo < today
            ? 'Ended'
            : 'Current',
    };
  }

  private require(id: number): StoredOvertimePolicy {
    const policy = this.store().find((p) => p.id === id);
    if (!policy) throw mockError('NotFound', `Overtime policy #${id} was not found.`);
    return policy;
  }

  private nextId(): number {
    return this.store().reduce((max, p) => Math.max(max, p.id), 0) + 1;
  }

  private log(policy: StoredOvertimePolicy, what: string): void {
    this.activity.record('payroll', `Overtime policy "${policy.name}" ${what}`);
  }

  private respond<R>(work: () => R): Observable<R> {
    return mockResponse(work, this.latency);
  }
}

const isEveryone = (policy: StoredOvertimePolicy): boolean => groupPoints(policy) === 0;

const sorted = (policies: StoredOvertimePolicy[]): StoredOvertimePolicy[] =>
  [...policies].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));

/** What overtime rules need to know about an employee's day: policy, shift and kind of day. */
@Injectable({ providedIn: 'root' })
export class OvertimeContextMockService {
  private readonly injector = inject(Injector);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;

  policyOn(
    employee: Pick<Employee, 'companyId' | 'jobGradeId' | 'employmentType'>,
    date: string,
  ): StoredOvertimePolicy | null {
    return resolveOvertimePolicy(
      this.injector.get(OvertimePolicyMockService).records(),
      employee,
      date,
    );
  }

  /** The limits of a request. An unknown employee gets the widest ones. */
  limits(employeeId: number, date: string): OvertimeLimits {
    const employee = this.injector.get(EmployeeMockService).findById(employeeId);
    const policy = employee ? this.policyOn(employee, date) : null;
    const minMinutes = policy?.minMinutes ?? OVERTIME_MIN_MINUTES;
    return {
      minMinutes,
      maxMinutes: policy?.maxMinutes ?? OVERTIME_MAX_MINUTES,
      // Not the salary limit: the answer must not say anything about a salary.
      isEligible: policy?.isEligible ?? true,
      promptAfterCheckOut: policy?.promptAfterCheckOut ?? true,
      showMissingRequest: policy?.showMissingRequest ?? true,
      promptMinMinutes: Math.max(minMinutes, policy?.promptMinMinutes ?? minMinutes),
    };
  }

  /**
   * The shift scheduled on a date (the shared resolver: the timeline, a rotation's step, else the
   * employee's current shift); null without one, and on a rotation Off day.
   */
  shiftOn(employee: Pick<Employee, 'id' | 'shiftId'>, date: string): Shift | null {
    const id = this.injector.get(ShiftAssignmentMockService).scheduledDay(employee, date).shiftId;
    return id === null ? null : (this.injector.get(ShiftMockService).findById(id) ?? null);
  }

  /** The kind of day: a rotation's cycle decides rest days (an Off step is a rest day). */
  dayOf(employee: Pick<Employee, 'id' | 'shiftId' | 'companyId'>, date: string): OvertimeDay {
    const day = this.injector.get(ShiftAssignmentMockService).scheduledDay(employee, date);
    const shift =
      day.shiftId === null
        ? null
        : (this.injector.get(ShiftMockService).findById(day.shiftId) ?? null);
    return {
      dayType: classifyOvertimeDay(
        date,
        employee.companyId,
        dayRulesFor(day, shift),
        this.injector.get(HolidayMockService).records(),
        this.weekendDays,
      ),
      shiftHours: shift ? shiftHours(shift) : null,
    };
  }
}
