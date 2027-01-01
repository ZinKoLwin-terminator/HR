import { Employee, Gender } from '../models/employee.models';
import { LeaveApplication, LeaveBalance, LeavePolicy, LeaveType } from '../models/leave.models';
import { balanceDays } from './sandwich-leave';

export type { LeaveBalance } from '../models/leave.models';

/**
 * Years a balance can be viewed for, newest first: next year (leave applied for in advance),
 * this year and last year. Leave counts in the year it starts, so a leave that starts next
 * year only shows in next year's balance.
 */
export function balanceYearOptions(currentYear: number): number[] {
  return [currentYear + 1, currentYear, currentYear - 1];
}

/**
 * The date a year's balance is worked out on: today for the current year (monthly accrual and
 * length of service count up to today), otherwise the year's last day.
 */
export function balanceAsOf(year: number, today: string): string {
  return year === Number(today.slice(0, 4)) ? today : `${year}-12-31`;
}

/** Optional per-type entitlement override (see {@link resolveEntitlement}). */
export type EntitlementResolver = (type: LeaveType) => number;

/**
 * How leave carries over from one year to the next: the own entitlement of a type in an earlier
 * year (worked out as of its last day), and the first year anything can come from (the year the
 * employee joined).
 */
export interface CarryForwardRule {
  entitlementOfYear: (type: LeaveType, year: number) => number;
  firstYear: number;
}

/**
 * Days that come into `year` for a carry-forward type. What is left at the end of a year
 * (entitled, including what came in, minus approved and pending) moves on, at most
 * `maxCarryForwardDays`; carried days are used first, so only the rest moves on again.
 */
function carriedInto(
  type: LeaveType,
  applications: readonly LeaveApplication[],
  year: number,
  rule: CarryForwardRule,
): number {
  if (!type.carryForward || type.maxCarryForwardDays <= 0) {
    return 0;
  }
  let carried = 0;
  for (let earlier = rule.firstYear; earlier < year; earlier++) {
    const used = applications
      .filter(
        (a) =>
          a.leaveTypeId === type.id &&
          !!a.startDate?.startsWith(String(earlier)) &&
          (a.status === 'Approved' || a.status === 'Submitted'),
      )
      .reduce((total, a) => total + balanceDays(a), 0);
    const left = Math.max(0, rule.entitlementOfYear(type, earlier) + carried - used);
    carried = Math.min(type.maxCarryForwardDays, left);
  }
  return carried;
}

/**
 * Sample leave-balance rule: entitlement comes from the resolver (default: the
 * type's yearly days); approved leave counts as taken; submitted leave is
 * reserved as pending. Only active types the employee is eligible for are returned.
 * With a `carry` rule, carry-forward types add what was left from earlier years.
 */
export function computeLeaveBalances(
  types: readonly LeaveType[],
  applications: readonly LeaveApplication[],
  gender: Gender,
  year: number,
  entitlementFor: EntitlementResolver = (type) => type.defaultDaysPerYear,
  carry?: CarryForwardRule,
): LeaveBalance[] {
  const prefix = String(year);
  return types
    .filter((t) => t.status === 'Active' && (!t.eligibleGender || t.eligibleGender === gender))
    .map((type) => {
      const mine = applications.filter(
        (a) => a.leaveTypeId === type.id && !!a.startDate?.startsWith(prefix),
      );
      const sum = (status: LeaveApplication['status']) =>
        mine.filter((a) => a.status === status).reduce((total, a) => total + balanceDays(a), 0);
      const taken = sum('Approved');
      const pending = sum('Submitted');
      const carriedForward = carry ? carriedInto(type, applications, year, carry) : 0;
      const entitled = entitlementFor(type) + carriedForward;
      return {
        leaveTypeId: type.id,
        code: type.code,
        name: type.name,
        color: type.color,
        entitled,
        carriedForward,
        taken,
        pending,
        available: Math.max(0, entitled - taken - pending),
      };
    });
}

/** Whole months between two ISO dates (never negative). */
export function monthsBetween(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  let months = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) months--;
  return Math.max(0, months);
}

type EntitlementEmployee = Pick<Employee, 'jobGradeId' | 'employmentType' | 'joiningDate'>;

/** How specific a policy is: a job grade outranks an employment type; both outrank neither. */
export function policySpecificity(
  policy: Pick<LeavePolicy, 'jobGradeId' | 'employmentType'>,
): number {
  return (policy.jobGradeId !== null ? 2 : 0) + (policy.employmentType !== null ? 1 : 0);
}

/**
 * Which policy decides a leave type for an employee profile:
 *  - `policy`: the most specific active policy whose minimum service is reached;
 *  - `default`: no active policy covers the profile, so the leave type's default applies;
 *  - `too-early`: policies cover the profile but none has its minimum service reached yet
 *    (`needsMonths` is the shortest service that would qualify).
 */
export type PolicyMatch =
  | { kind: 'policy'; policy: LeavePolicy }
  | { kind: 'default' }
  | { kind: 'too-early'; needsMonths: number };

export function matchLeavePolicy(
  leaveTypeId: number,
  policies: readonly LeavePolicy[],
  profile: Pick<Employee, 'jobGradeId' | 'employmentType'>,
  serviceMonths: number,
): PolicyMatch {
  const candidates = policies.filter(
    (p) =>
      p.status === 'Active' &&
      p.leaveTypeId === leaveTypeId &&
      (p.jobGradeId === null || p.jobGradeId === profile.jobGradeId) &&
      (p.employmentType === null || p.employmentType === profile.employmentType),
  );
  if (candidates.length === 0) {
    return { kind: 'default' };
  }
  const chosen = candidates
    .filter((p) => serviceMonths >= p.minServiceMonths)
    .sort(
      (a, b) => policySpecificity(b) - policySpecificity(a) || b.daysPerYear - a.daysPerYear,
    )[0];
  return chosen
    ? { kind: 'policy', policy: chosen }
    : { kind: 'too-early', needsMonths: Math.min(...candidates.map((p) => p.minServiceMonths)) };
}

/**
 * Yearly entitlement of a leave type for an employee.
 *
 *  1. Active policies for the type that match the employee's job grade and
 *     employment type (a `null` policy field matches everyone) are candidates.
 *  2. The most specific candidate wins (grade match > employment-type match).
 *     Candidates whose minimum service has not been reached are skipped.
 *  3. With no candidate at all, the leave type's default applies. If candidates
 *     exist but none is satisfied (e.g. too little service), the entitlement is 0.
 *  4. Monthly accrual grants `days × month / 12` for the current year, in
 *     half-day steps (full amount for past years).
 */
export function resolveEntitlement(
  type: LeaveType,
  policies: readonly LeavePolicy[],
  employee: EntitlementEmployee,
  asOf: string,
): number {
  const match = matchLeavePolicy(
    type.id,
    policies,
    employee,
    monthsBetween(employee.joiningDate, asOf),
  );
  if (match.kind === 'default') {
    return type.defaultDaysPerYear;
  }
  if (match.kind === 'too-early') {
    return 0;
  }
  const chosen = match.policy;
  if (chosen.accrual === 'Monthly') {
    const month = Number(asOf.slice(5, 7));
    return Math.round(((chosen.daysPerYear * month) / 12) * 2) / 2;
  }
  return chosen.daysPerYear;
}
