import { AbsenceDeductionPolicy, AbsenceDivisorMethod } from '../models/payroll.models';

/**
 * ABSENCE DEDUCTION: SAMPLE RULES, the same as the API's AbsenceDeductionPolicy. Each absent day
 * of a month (the absent days of the attendance bonus count, see countBonusDays) costs the
 * full-month basic ÷ divisor; payroll adds the line ABS (see absenceLine in payroll-calc.ts).
 */

/** Most days a fixed divisor can be. */
export const ABSENCE_MAX_DIVISOR_DAYS = 31;

export const ABSENCE_DIVISOR_METHODS: readonly { value: AbsenceDivisorMethod; label: string }[] = [
  { value: 'FixedDays', label: 'Fixed number of days' },
  { value: 'WorkingDays', label: 'Working days of the month' },
  { value: 'CalendarDays', label: 'Calendar days of the month' },
];

/** The rule applies to the month that starts on `monthStart` (yyyy-MM-01). */
export function absenceRuleApplies(
  policy: Pick<AbsenceDeductionPolicy, 'isActive' | 'effectiveFrom'> | null | undefined,
  monthStart: string,
): boolean {
  return !!policy && policy.isActive && policy.effectiveFrom <= monthStart;
}

/** What the basic is divided by: the fixed days, the month's working days or its calendar days. */
export function absenceDivisor(
  policy: Pick<AbsenceDeductionPolicy, 'divisorMethod' | 'divisorDays'>,
  workingDays: number,
  calendarDays: number,
): number {
  switch (policy.divisorMethod) {
    case 'FixedDays':
      return policy.divisorDays ?? 0;
    case 'WorkingDays':
      return workingDays;
    default:
      return calendarDays;
  }
}

/** "÷ 30 days", "÷ working days", "÷ calendar days". */
export function describeAbsenceDivisor(
  policy: Pick<AbsenceDeductionPolicy, 'divisorMethod' | 'divisorDays'>,
): string {
  switch (policy.divisorMethod) {
    case 'FixedDays':
      return `÷ ${policy.divisorDays ?? '?'} days`;
    case 'WorkingDays':
      return '÷ working days';
    default:
      return '÷ calendar days';
  }
}

/** Messages by field (`effectiveFrom`, `divisorMethod`, `divisorDays`); empty when the rule is valid. */
export function absencePolicyErrors(
  policy: Omit<AbsenceDeductionPolicy, 'id'>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-01$/.test(policy.effectiveFrom ?? '')) {
    errors['effectiveFrom'] = 'Choose a month.';
  }
  if (!ABSENCE_DIVISOR_METHODS.some((m) => m.value === policy.divisorMethod)) {
    errors['divisorMethod'] = 'Choose how the daily rate is worked out.';
  } else if (policy.divisorMethod === 'FixedDays') {
    const days = policy.divisorDays;
    if (days === null || !Number.isInteger(days) || days < 1 || days > ABSENCE_MAX_DIVISOR_DAYS) {
      errors['divisorDays'] = `Enter the days from 1 to ${ABSENCE_MAX_DIVISOR_DAYS}.`;
    }
  }
  return errors;
}
