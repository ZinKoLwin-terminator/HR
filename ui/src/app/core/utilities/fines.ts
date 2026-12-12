import {
  Fine,
  FineMethod,
  FinePolicy,
  FinePolicyTier,
  FineState,
  FineType,
} from '../models/fine.models';
import { PayLine } from '../models/payroll.models';
import { round2 } from './payroll-calc';

/** The working hours of a day for pro-rata fines (overtime policies keep their own). */
const HOURS_PER_WORKING_DAY = 8;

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

export const FINE_METHOD_LABELS: Record<FineMethod, string> = {
  Fixed: 'Fixed amount',
  PerMinute: 'Amount per minute',
  PercentOfDailyRate: '% of daily pay',
  ProRata: 'Pay for the minutes missed',
};

/** The company's own rule (even when it is off), otherwise the one for every company. */
export function policyFor(policies: readonly FinePolicy[], companyId: number): FinePolicy | null {
  return (
    policies.find((p) => p.companyId === companyId) ??
    policies.find((p) => p.companyId === null) ??
    null
  );
}

export function tierRange(tiers: readonly FinePolicyTier[], index: number): string {
  const from = tiers[index].fromMinutes;
  const next = tiers[index + 1];
  return next ? `${from}–${next.fromMinutes - 1} min` : `${from}+ min`;
}

/** Messages by field (`tiers.0.fromMinutes`, `capPercent`, ...); empty when the rule is valid. */
export function policyErrors(policy: Omit<FinePolicy, 'id'>): Record<string, string> {
  const errors: Record<string, string> = {};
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
  } else if (policy.mode === 'On' && policy.capPercent === null) {
    errors['capPercent'] = 'Required before fines can be made.';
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

/** The fine of one late day. */
export function fineForDay(
  tiers: readonly FinePolicyTier[],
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
  const perMinute = daily / (HOURS_PER_WORKING_DAY * 60);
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
 * What fines of every kind together may still take: never so much that all deductions together
 * pass {@link MAX_TOTAL_DEDUCTION_PERCENT} of gross (so net stays positive). Attendance (late) fines
 * have no other limit. As the API's LateFineRules.Room.
 */
export function fineRoom(pay: { gross: number; totalDeductions: number }): number {
  return round2(Math.max(0, (pay.gross * MAX_TOTAL_DEDUCTION_PERCENT) / 100 - pay.totalDeductions));
}

/**
 * The most a payslip can take of staff (manual) fines: the monthly cap on its basic pay, and never
 * more than {@link fineRoom}. Attendance (late) fines do not count toward the cap.
 */
export function fineLimit(
  pay: { basic: number; gross: number; totalDeductions: number },
  capPercent: number | null,
): number {
  const cap = (pay.basic * (capPercent ?? MAX_TOTAL_DEDUCTION_PERCENT)) / 100;
  return round2(Math.max(0, Math.min(cap, fineRoom(pay))));
}

export interface FineCharge {
  fineId: number;
  amount: number;
  dropped: number;
}

/**
 * Takes the due fines in date order and makes one payslip line per type. Every fine takes from
 * `room` (what fines of every kind together may take); staff (manual) fines also take from
 * `staffLimit`, the monthly cap, which attendance (late) fines do not count toward. The rest of a
 * fine stays due when its type carries over, else it is dropped. As the API's FineSettlement.Of.
 */
export function settleFines(
  due: readonly { id: number; fineTypeId: number; date: string; remaining: number }[],
  types: ReadonlyMap<number, Pick<FineType, 'code' | 'name' | 'carryOver' | 'kind'>>,
  room: number,
  staffLimit: number,
): { lines: PayLine[]; charges: FineCharge[] } {
  let left = room;
  let staffLeft = staffLimit;
  const charges: FineCharge[] = [];
  const perType = new Map<number, { amount: number; count: number }>();
  for (const fine of [...due].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    const type = types.get(fine.fineTypeId)!;
    const manual = type.kind === 'Manual';
    const available = manual ? Math.min(left, staffLeft) : left;
    const amount = round2(Math.min(fine.remaining, Math.max(0, available)));
    const dropped = type.carryOver ? 0 : round2(fine.remaining - amount);
    if (amount + dropped <= 0) continue;
    left = round2(left - amount);
    if (manual) staffLeft = round2(staffLeft - amount);
    charges.push({ fineId: fine.id, amount, dropped });
    if (amount > 0) {
      const sum = perType.get(fine.fineTypeId) ?? { amount: 0, count: 0 };
      perType.set(fine.fineTypeId, { amount: round2(sum.amount + amount), count: sum.count + 1 });
    }
  }
  const lines = [...perType].map(([typeId, sum]) => {
    const type = types.get(typeId)!;
    return {
      code: `FINE-${type.code}`,
      name: type.name,
      amount: sum.amount,
      basis: `${sum.count} fine(s)`,
    };
  });
  return { lines, charges };
}

/** True for a fine that may be waived or reopened: no payroll period holds it. */
export function isFree(fine: Pick<Fine, 'state' | 'charged' | 'dropped'>): boolean {
  return fine.state !== 'In payroll' && fine.charged === 0 && fine.dropped === 0;
}

export const FINE_STATE_TONES: Record<
  FineState,
  'success' | 'warning' | 'danger' | 'info' | 'neutral'
> = {
  Pending: 'warning',
  Approved: 'success',
  'In payroll': 'info',
  Deducted: 'neutral',
  Waived: 'neutral',
  Rejected: 'danger',
};
