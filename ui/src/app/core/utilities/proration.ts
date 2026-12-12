import { ProrationMethod, ProrationPolicy } from '../models/payroll.models';

/**
 * SALARY PRORATION: SAMPLE RULES, the same as the API's ProrationPolicy. A part month (joining or
 * leaving in the month) prorates the basic salary and the Fixed components by calendar days, or on
 * the fixed month of the rule: amount × (fixed days − calendar days not employed) ÷ fixed days,
 * between 0 and the full amount; a full month is always the full amount (see calculatePay).
 */

export const PRORATION_MIN_FIXED_DAYS = 28;
export const PRORATION_MAX_FIXED_DAYS = 31;

export const PRORATION_METHODS: readonly { value: ProrationMethod; label: string }[] = [
  { value: 'CalendarDays', label: 'Calendar days of the month' },
  { value: 'FixedDays', label: 'Fixed month of days' },
  { value: 'DaysEmployed', label: 'Days employed ÷ fixed days' },
];

/** A fixed month to prorate on; calendar days have no basis (null). */
export interface ProrationBasis {
  fixedDays: number;
  /** DaysEmployed: pays the calendar days employed (at most the fixed days), not fixed − not employed. */
  countsDaysEmployed?: boolean;
}

/** The methods that prorate on a number of days (FixedDays, DaysEmployed). */
export function prorationUsesDays(method: ProrationMethod | string | null | undefined): boolean {
  return method === 'FixedDays' || method === 'DaysEmployed';
}

/** The rule applies to the month that starts on `monthStart` (yyyy-MM-01). */
export function prorationRuleApplies(
  policy: Pick<ProrationPolicy, 'isActive' | 'effectiveFrom'> | null | undefined,
  monthStart: string,
): boolean {
  return !!policy && policy.isActive && policy.effectiveFrom <= monthStart;
}

/** The company's own rule (even when it is inactive), otherwise the one for every company. */
export function prorationPolicyFor<T extends Pick<ProrationPolicy, 'companyId'>>(
  policies: readonly T[],
  companyId: number | null,
): T | null {
  return (
    policies.find((p) => p.companyId !== null && p.companyId === companyId) ??
    policies.find((p) => p.companyId === null) ??
    null
  );
}

/**
 * The fixed month of the company's rule when it applies in the month that starts on `monthStart`
 * and is FixedDays or DaysEmployed; otherwise null (calendar days). As the API's ProrationPolicy.BasisFor.
 */
export function prorationBasisFor(
  policies: readonly ProrationPolicy[],
  companyId: number | null,
  monthStart: string,
): ProrationBasis | null {
  const rule = prorationPolicyFor(policies, companyId);
  if (!rule || !prorationRuleApplies(rule, monthStart)) return null;
  if (!rule.fixedDays) return null;
  if (rule.method === 'FixedDays') return { fixedDays: rule.fixedDays };
  if (rule.method === 'DaysEmployed')
    return { fixedDays: rule.fixedDays, countsDaysEmployed: true };
  return null;
}

/**
 * The days of the period after its first `fixedDays` days (the 31st on 30 days) on which the
 * employee was employed, from `firstDay` to `lastDay` (days of the period, from 1). As the API's
 * ProrationBasis.DaysPastFixed.
 */
export function prorationDaysPastFixed(
  fixedDays: number,
  firstDay: number,
  lastDay: number,
): number {
  return Math.max(0, lastDay - Math.max(firstDay, fixedDays + 1) + 1);
}

/**
 * Days paid of the fixed month (all for a full month): fixed days − days not employed, or for
 * DaysEmployed the days employed in the first fixed days of the period (days employed −
 * `daysPastFixed`, so the 31st does not count on 30 days); between 0 and the fixed days.
 */
export function prorationPaidDays(
  basis: ProrationBasis,
  periodDays: number,
  daysEmployed: number,
  daysPastFixed = 0,
): number {
  if (daysEmployed >= periodDays) return basis.fixedDays;
  const notEmployed = Math.max(0, periodDays - daysEmployed);
  const paid = basis.countsDaysEmployed
    ? daysEmployed - daysPastFixed
    : basis.fixedDays - notEmployed;
  return Math.min(basis.fixedDays, Math.max(0, paid));
}

/**
 * A part month of `amount` (not rounded): by calendar days (amount × days employed ÷ days of the
 * period) without a basis, otherwise amount × paid days ÷ fixed days. As the API's PayCalculator.
 */
export function prorateAmount(
  amount: number,
  periodDays: number,
  daysEmployed: number,
  basis: ProrationBasis | null | undefined,
  daysPastFixed = 0,
): number {
  return basis
    ? (amount * prorationPaidDays(basis, periodDays, daysEmployed, daysPastFixed)) / basis.fixedDays
    : amount * (daysEmployed / periodDays);
}

/** "26 of 30 days not employed", as the API's ProrationBasis.Describe. */
export function describeProrationBasis(
  basis: ProrationBasis,
  periodDays: number,
  daysEmployed: number,
  daysPastFixed = 0,
): string {
  const notPaid =
    basis.fixedDays - prorationPaidDays(basis, periodDays, daysEmployed, daysPastFixed);
  return `${notPaid} of ${basis.fixedDays} days not employed`;
}

/** Messages by field (`effectiveFrom`, `method`, `fixedDays`); empty when the rule is valid. */
export function prorationPolicyErrors(policy: Omit<ProrationPolicy, 'id'>): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-01$/.test(policy.effectiveFrom ?? '')) {
    errors['effectiveFrom'] = 'Choose a month.';
  }
  if (!PRORATION_METHODS.some((m) => m.value === policy.method)) {
    errors['method'] = 'Choose how a part month is prorated.';
  } else if (prorationUsesDays(policy.method)) {
    const days = policy.fixedDays;
    if (
      days === null ||
      !Number.isInteger(days) ||
      days < PRORATION_MIN_FIXED_DAYS ||
      days > PRORATION_MAX_FIXED_DAYS
    ) {
      errors['fixedDays'] =
        `Enter the days from ${PRORATION_MIN_FIXED_DAYS} to ${PRORATION_MAX_FIXED_DAYS}.`;
    }
  }
  return errors;
}
