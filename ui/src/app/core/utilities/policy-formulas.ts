import { AttendanceBonusTier } from '../models/payroll.models';
import { bonusAmountFor, bonusTierRange } from './attendance-bonus';
import { prorationPaidDays } from './proration';

/**
 * Plain-language formulas for the per-company payroll rule pages, so HR can explain a figure to an
 * employee: one line with the formula, then the steps behind it. The wording follows the rules the
 * API applies (attendance bonus generator, absence deduction, PayCalculator proration).
 */
export interface PolicyFormula {
  formula: string;
  steps: string[];
}

/** 450000 → "450,000"; 15000.5 → "15,000.5". */
export function formatAmount(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- attendance bonus

export function bonusFormula(
  tiers: readonly AttendanceBonusTier[],
  currency: string,
  excludedGrades: readonly string[] = [],
): PolicyFormula {
  const steps = [
    'Days counted = approved leave days (any type, a half day is 0.5) + absent days + working days before joining or after leaving. Lateness does not count.',
    ...tiers.map((t, i) => {
      const range = bonusTierRange(tiers, i);
      return t.amount > 0
        ? `${range} counted → ${currency} ${formatAmount(t.amount)}`
        : `${range} counted → no bonus`;
    }),
  ];
  if (excludedGrades.length) steps.push(`Not paid to job grades ${excludedGrades.join(', ')}.`);
  return { formula: 'Attendance bonus = the amount of the tier the days counted fall in', steps };
}

/** "1 day counted is in the tier 0.5–1 day → MMK 50,000". */
export function bonusExample(
  tiers: readonly AttendanceBonusTier[],
  days: number,
  currency: string,
): string {
  const index = tiers.reduce((found, t, i) => (days >= t.fromDays ? i : found), -1);
  const amount = bonusAmountFor(tiers, days);
  const counted = `${plural(days, 'day')} counted`;
  if (index < 0) return `${counted} → no bonus`;
  const tier = `is in the tier ${bonusTierRange(tiers, index)}`;
  return amount > 0
    ? `${counted} ${tier} → ${currency} ${formatAmount(amount)}`
    : `${counted} ${tier} → no bonus`;
}

// ---------------------------------------------------------------- absence deduction

/** "30", "working days of the month", "calendar days of the month". */
function divisorText(method: string, fixedDays: number | null | undefined): string {
  if (method === 'FixedDays') return `${fixedDays ?? '?'}`;
  return method === 'WorkingDays' ? 'working days of the month' : 'calendar days of the month';
}

export function absenceFormula(
  method: string,
  divisorDays: number | null | undefined,
): PolicyFormula {
  const divisor = divisorText(method, divisorDays);
  return {
    formula: `Absence deduction = basic salary ÷ ${divisor} × absent days`,
    steps: [
      `Daily rate = basic salary ÷ ${divisor}.`,
      'Absent day = a scheduled working day without a check-in and without approved leave (half a day for a half-day leave without a check-in).',
      'Not absences: paid or unpaid leave, holidays, days off, days before joining or after leaving. Lateness does not count.',
      'The deduction is never more than the basic salary paid for the month.',
    ],
  };
}

/** "450,000 ÷ 30 × 1 day = MMK 15,000 deducted". */
export function absenceExample(
  basic: number,
  divisor: number,
  days: number,
  currency: string,
): string {
  const amount = divisor > 0 ? Math.round(((basic * days) / divisor) * 100) / 100 : 0;
  return `${formatAmount(basic)} ÷ ${divisor} × ${plural(days, 'day')} = ${currency} ${formatAmount(amount)} deducted`;
}

// ---------------------------------------------------------------- salary proration

export function prorationFormula(
  method: string,
  fixedDays: number | null | undefined,
): PolicyFormula {
  if (method === 'DaysEmployed') {
    const n = fixedDays ?? '?';
    return {
      formula: `Basic paid = basic salary × days employed ÷ ${n} (at most the full salary)`,
      steps: [
        `Days employed = the days from joining (or the 1st) to leaving, counting only the 1st to the ${n}th of the month (the days after it do not count).`,
        'A full month is always paid in full, whether the month has 28, 30 or 31 days.',
        'Fixed salary components are prorated the same way; percentages follow the prorated basic.',
        'Unpaid leave, absences and overtime keep their own daily rates.',
      ],
    };
  }
  if (method === 'FixedDays') {
    const n = fixedDays ?? '?';
    return {
      formula: `Basic paid = basic salary × (${n} − days not employed) ÷ ${n}`,
      steps: [
        'Days not employed = days of the month − days employed (the days before joining or after leaving).',
        `A full month is always paid in full, whether the month has 28, 30 or 31 days.`,
        'Fixed salary components are prorated the same way; percentages follow the prorated basic.',
        'Unpaid leave, absences and overtime keep their own daily rates.',
      ],
    };
  }
  return {
    formula: 'Basic paid = basic salary × days employed ÷ days of the month',
    steps: [
      'Days employed = the calendar days of the month from joining (or the 1st) to leaving (or the last day).',
      'A full month is paid in full.',
      'Fixed salary components are prorated the same way; percentages follow the prorated basic.',
      'Unpaid leave, absences and overtime keep their own daily rates.',
    ],
  };
}

/**
 * "330,000 × (30 − 26) ÷ 30 = MMK 44,000 basic" or "330,000 × 5 ÷ 31 = MMK 53,225.81 basic".
 * `daysPastFixed`: for DaysEmployed, the days employed after the first fixed days of the month (see
 * prorationDaysPastFixed), which payroll does not pay.
 */
export function prorationExample(
  basic: number,
  monthDays: number,
  daysEmployed: number,
  fixedDays: number | null,
  currency: string,
  countsDaysEmployed = false,
  daysPastFixed = 0,
): string {
  const round = (v: number) => Math.round(v * 100) / 100;
  if (fixedDays) {
    const paid = prorationPaidDays(
      { fixedDays, countsDaysEmployed },
      monthDays,
      daysEmployed,
      daysPastFixed,
    );
    const amount = round((basic * paid) / fixedDays);
    const how =
      daysEmployed >= monthDays
        ? `${formatAmount(basic)} (full month)`
        : countsDaysEmployed
          ? `${formatAmount(basic)} × ${paid} ÷ ${fixedDays}`
          : `${formatAmount(basic)} × (${fixedDays} − ${fixedDays - paid}) ÷ ${fixedDays}`;
    return `${how} = ${currency} ${formatAmount(amount)} basic`;
  }
  const amount = round((basic * daysEmployed) / monthDays);
  return `${formatAmount(basic)} × ${daysEmployed} ÷ ${monthDays} = ${currency} ${formatAmount(amount)} basic`;
}
