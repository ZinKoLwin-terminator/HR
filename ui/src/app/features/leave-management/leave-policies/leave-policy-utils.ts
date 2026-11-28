import { EmploymentType } from '../../../core/models/employee.models';
import { LeaveAccrual, LeavePolicy } from '../../../core/models/leave.models';
import { policySpecificity } from '../../../core/utilities/leave-balance';

/** The group a policy targets: a leave type, a job grade (or all) and an employment type (or all). */
export type PolicyGroup = Pick<LeavePolicy, 'leaveTypeId' | 'jobGradeId' | 'employmentType'>;

/** Service lengths offered by the "Which policy applies?" picker, in months. */
export const SERVICE_STEPS: readonly number[] = [0, 3, 6, 12, 24, 60];

export function isBasePolicy(p: Pick<LeavePolicy, 'jobGradeId' | 'employmentType'>): boolean {
  return p.jobGradeId === null && p.employmentType === null;
}

export function sameGroup(a: PolicyGroup, b: PolicyGroup): boolean {
  return (
    a.leaveTypeId === b.leaveTypeId &&
    a.jobGradeId === b.jobGradeId &&
    a.employmentType === b.employmentType
  );
}

/** "managers" from "Manager", "senior managers" from "Senior Manager". */
function plural(name: string): string {
  const lower = name.trim().toLowerCase();
  if (/(s|x|ch|sh)$/.test(lower)) return `${lower}es`;
  if (/[^aeiou]y$/.test(lower)) return `${lower.slice(0, -1)}ies`;
  return `${lower}s`;
}

/**
 * The generated policy name: "Annual leave — all staff", "Annual leave — managers",
 * "Annual leave — contract staff", "Annual leave — contract managers".
 */
export function policyName(
  typeName: string,
  gradeName: string | null,
  employmentType: EmploymentType | null,
): string {
  const group = gradeName
    ? `${employmentType ? `${employmentType.toLowerCase()} ` : ''}${plural(gradeName)}`
    : employmentType
      ? `${employmentType.toLowerCase()} staff`
      : 'all staff';
  return `${typeName.trim()} — ${group}`;
}

/** "1 day", "1.5 days". */
export function daysText(days: number): string {
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** Days earned each month under monthly accrual, to one decimal place. */
export function monthlyDays(daysPerYear: number): number {
  return Math.round((daysPerYear / 12) * 10) / 10;
}

/** "All on 1 January" or "0.5 days a month". */
export function accrualDetail(accrual: LeaveAccrual, daysPerYear: number): string {
  return accrual === 'Monthly'
    ? `${daysText(monthlyDays(daysPerYear))} a month`
    : 'All on 1 January';
}

/** "3 months", "1 year", "2 years", "18 months". */
export function serviceText(months: number): string {
  if (months > 0 && months % 12 === 0) {
    const years = months / 12;
    return `${years} year${years === 1 ? '' : 's'}`;
  }
  return `${months} month${months === 1 ? '' : 's'}`;
}

/** "+3", "−9" (a real minus sign) or "default" when the days match the leave type default. */
export function deltaText(days: number, defaultDays: number): string {
  const delta = Math.round((days - defaultDays) * 10) / 10;
  if (delta === 0) return 'default';
  return delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
}

/** Active policies of the same leave type that win over `policy` for part of its group. */
export function overriddenBy(policy: LeavePolicy, all: readonly LeavePolicy[]): LeavePolicy[] {
  return all.filter(
    (q) =>
      q.id !== policy.id &&
      q.status === 'Active' &&
      q.leaveTypeId === policy.leaveTypeId &&
      (policy.jobGradeId === null || q.jobGradeId === policy.jobGradeId) &&
      (policy.employmentType === null || q.employmentType === policy.employmentType) &&
      policySpecificity(q) > policySpecificity(policy),
  );
}

/** Active, less specific policies of the same leave type that `policy` wins over. */
export function overrides(policy: LeavePolicy, all: readonly LeavePolicy[]): LeavePolicy[] {
  return all.filter((q) => q.id !== policy.id && overriddenBy(q, [policy]).length > 0);
}

/** Row order inside a leave type: the base policy first, then by days, then by name. */
export function comparePolicies(a: LeavePolicy, b: LeavePolicy): number {
  return (
    Number(!isBasePolicy(a)) - Number(!isBasePolicy(b)) ||
    a.daysPerYear - b.daysPerYear ||
    a.name.localeCompare(b.name)
  );
}
