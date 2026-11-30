import {
  LateFineMethod,
  LateFinePolicy,
  LateFineTier,
  PayslipFineDay,
  PayslipFines,
} from '../models/late-fine.models';
import { PayLine } from '../models/payroll.models';
import { PAYROLL_RULES, round2 } from './payroll-calc';

export const LATE_FINE_CODE = 'LATE-FINE';

/** Fines never take the deductions of a payslip above this share of gross pay. */
export const MAX_TOTAL_DEDUCTION_PERCENT = 50;

export interface FineRate {
  /** Full-month basic salary. */
  basicSalary: number;
  workingDays: number;
}

export interface LateDay {
  date: string;
  lateMinutes: number;
}

export const FINE_METHOD_LABELS: Record<LateFineMethod, string> = {
  Fixed: 'Fixed amount',
  PerMinute: 'Amount per minute',
  PercentOfDailyRate: '% of daily pay',
  ProRata: 'Pay for the minutes missed',
};

/** The company's own rule, otherwise the one for every company. */
export function policyFor(
  policies: readonly LateFinePolicy[],
  companyId: number,
): LateFinePolicy | null {
  return (
    policies.find((p) => p.companyId === companyId) ??
    policies.find((p) => p.companyId === null) ??
    null
  );
}

export function tierRange(tiers: readonly LateFineTier[], index: number): string {
  const from = tiers[index].fromMinutes;
  const next = tiers[index + 1];
  return next ? `${from}–${next.fromMinutes - 1} min` : `${from}+ min`;
}

/** Messages by field (`tiers.0.fromMinutes`, `capPercent`, ...); empty when the policy is valid. */
export function policyErrors(
  policy: Omit<LateFinePolicy, 'id'>,
  today: string,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const needed = 'Required before fines can be deducted.';
  if (!policy.effectiveFrom) errors['effectiveFrom'] = 'Choose a date.';
  if (
    !Number.isInteger(policy.freeOccurrences) ||
    policy.freeOccurrences < 0 ||
    policy.freeOccurrences > 31
  ) {
    errors['freeOccurrences'] = 'Enter a whole number from 0 to 31.';
  }
  if (policy.capPercent !== null && !(policy.capPercent > 0 && policy.capPercent <= 50)) {
    errors['capPercent'] = 'Enter a percentage above 0, up to 50.';
  }
  if (policy.approvalDate && policy.approvalDate > today) {
    errors['approvalDate'] = 'The date cannot be in the future.';
  }
  if (policy.mode === 'On') {
    if (policy.capPercent === null) errors['capPercent'] = needed;
    if (!policy.approvalReference.trim()) errors['approvalReference'] = needed;
    if (!policy.approvalDate) errors['approvalDate'] = needed;
  }
  if (policy.tiers.length === 0) errors['tiers'] = 'Add at least one tier.';
  policy.tiers.forEach((tier, i) => {
    const previous = policy.tiers[i - 1];
    if (!Number.isInteger(tier.fromMinutes) || tier.fromMinutes < 1 || tier.fromMinutes > 1440) {
      errors[`tiers.${i}.fromMinutes`] = 'Enter whole minutes from 1 to 1440.';
    } else if (i === 0 && tier.fromMinutes !== 1) {
      errors['tiers.0.fromMinutes'] = 'The first tier starts at 1 minute.';
    } else if (previous && tier.fromMinutes <= previous.fromMinutes) {
      errors[`tiers.${i}.fromMinutes`] = 'Must be later than the tier above.';
    }
    if (tier.method === 'ProRata') return;
    if (!Number.isFinite(tier.value) || tier.value < 0) {
      errors[`tiers.${i}.value`] = 'Enter 0 or more.';
    } else if (tier.method === 'PercentOfDailyRate' && tier.value > 100) {
      errors[`tiers.${i}.value`] = 'A percentage cannot exceed 100.';
    }
  });
  return errors;
}

/** The fine of one late day, before free days and the limit. */
export function fineForDay(
  tiers: readonly LateFineTier[],
  lateMinutes: number,
  rate: FineRate,
): { amount: number; rule: string } {
  let index = -1;
  tiers.forEach((t, i) => {
    if (lateMinutes >= t.fromMinutes) index = i;
  });
  if (index < 0) return { amount: 0, rule: 'No tier' };
  const tier = tiers[index];
  const daily = rate.workingDays > 0 ? rate.basicSalary / rate.workingDays : 0;
  const perMinute = daily / (PAYROLL_RULES.hoursPerWorkingDay * 60);
  const value = tier.value.toLocaleString('en-US');
  const range = tierRange(tiers, index);
  switch (tier.method) {
    case 'Fixed':
      return { amount: round2(tier.value), rule: `${range}: ${value}` };
    case 'PerMinute':
      return {
        amount: round2(tier.value * lateMinutes),
        rule: `${range}: ${lateMinutes} min × ${value}`,
      };
    case 'PercentOfDailyRate':
      return {
        amount: round2((daily * tier.value) / 100),
        rule: `${range}: ${value}% of daily pay ${round2(daily).toLocaleString('en-US')}`,
      };
    default:
      return {
        amount: round2(perMinute * lateMinutes),
        rule: `${range}: ${lateMinutes} min × ${round2(perMinute)}`,
      };
  }
}

/**
 * The most a payslip can be fined: the monthly cap on its basic pay, and never so much that all
 * deductions together pass {@link MAX_TOTAL_DEDUCTION_PERCENT} of gross (so net stays positive).
 */
export function fineLimit(
  pay: { basic: number; gross: number; totalDeductions: number },
  capPercent: number | null,
): number {
  const cap = (pay.basic * (capPercent ?? MAX_TOTAL_DEDUCTION_PERCENT)) / 100;
  const room = (pay.gross * MAX_TOTAL_DEDUCTION_PERCENT) / 100 - pay.totalDeductions;
  return round2(Math.max(0, Math.min(cap, room)));
}

export type FineOutcome = 'Fined' | 'Free' | 'Waived';

/** What happens to each day: waived days do not use up the free ones, which go to the earliest. */
export function fineOutcomes(
  days: readonly PayslipFineDay[],
  freeOccurrences: number,
): FineOutcome[] {
  let free = freeOccurrences;
  return days.map((d) => (d.waiver ? 'Waived' : free-- > 0 ? 'Free' : 'Fined'));
}

/** Works out `total` and `charged` from the days. What is above the limit is dropped, not carried. */
export function settleFines(fines: Omit<PayslipFines, 'total' | 'charged'>): PayslipFines {
  const outcomes = fineOutcomes(fines.days, fines.freeOccurrences);
  const total = round2(
    fines.days.reduce((sum, d, i) => sum + (outcomes[i] === 'Fined' ? d.amount : 0), 0),
  );
  return { ...fines, total, charged: fines.mode === 'On' ? Math.min(total, fines.limit) : 0 };
}

export function isCapped(fines: PayslipFines): boolean {
  return fines.total > fines.limit;
}

/** The deduction line, or null when nothing is charged. */
export function fineLine(fines: PayslipFines): PayLine | null {
  if (fines.charged <= 0) return null;
  const outcomes = fineOutcomes(fines.days, fines.freeOccurrences);
  const charged = fines.days.filter((_, i) => outcomes[i] === 'Fined');
  const minutes = charged.reduce((sum, d) => sum + d.lateMinutes, 0);
  return {
    code: LATE_FINE_CODE,
    name: 'Late fine',
    amount: fines.charged,
    basis: `${charged.length} late day(s), ${minutes} min${isCapped(fines) ? ', capped' : ''}`,
  };
}

/** Puts the fine line on a payslip (replacing an earlier one) and works the totals out again. */
export function withFines<
  T extends { deductions: PayLine[]; grossSalary: number; totalDeductions: number },
>(payslip: T, fines: PayslipFines): T & { fines: PayslipFines; netSalary: number } {
  const line = fineLine(fines);
  const deductions = [
    ...payslip.deductions.filter((l) => l.code !== LATE_FINE_CODE),
    ...(line ? [line] : []),
  ];
  const totalDeductions = round2(deductions.reduce((sum, l) => sum + l.amount, 0));
  return {
    ...payslip,
    deductions,
    totalDeductions,
    netSalary: round2(payslip.grossSalary - totalDeductions),
    fines,
  };
}
