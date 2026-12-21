import { AttendanceRecord, Holiday, Shift } from '../models/attendance.models';
import { DatedLeaveApplication } from '../models/leave.models';
import {
  AttendanceBonusPolicy,
  AttendanceBonusTier,
  PAY_ITEM_MAX_AMOUNT,
} from '../models/payroll.models';
import { eachDay } from '../../shared/utilities/date.util';
import { dayOffOn } from './attendance-calc';
import { round2 } from './payroll-calc';

/**
 * ATTENDANCE BONUS: SAMPLE RULES, the same as the API's AttendanceBonusPolicy and
 * AttendanceBonusDays. A month's count is approved leave (any type, half day 0.5) + absence +
 * scheduled days before joining or after exit; the tier of the count gives the bonus. Lateness has
 * no effect.
 */

/** Most days a tier can start from. */
export const BONUS_MAX_DAYS = 31;

/** The company's own rule (even when it is inactive), otherwise the one for every company. */
export function bonusPolicyFor<T extends Pick<AttendanceBonusPolicy, 'companyId'>>(
  policies: readonly T[],
  companyId: number | null | undefined,
): T | null {
  return (
    policies.find((p) => companyId != null && p.companyId === companyId) ??
    policies.find((p) => p.companyId === null) ??
    null
  );
}

/** The bonus of a count: the amount of the last tier that starts at or below it (0 when none). */
export function bonusAmountFor(tiers: readonly AttendanceBonusTier[], count: number): number {
  let amount = 0;
  for (const tier of tiers) {
    if (count >= tier.fromDays) amount = tier.amount;
  }
  return amount;
}

const days = (value: number) => `${value} day${value === 1 ? '' : 's'}`;

/** "0 days", "0.5–1 day", "1.5+ days". */
export function bonusTierRange(tiers: readonly AttendanceBonusTier[], index: number): string {
  const from = tiers[index].fromDays;
  const next = tiers[index + 1];
  if (!next) return `${from}+ days`;
  const to = next.fromDays - 0.5;
  return to <= from ? days(from) : `${from}–${days(to)}`;
}

/** Messages by field (`tiers.0.fromDays`, `salaryComponentId`, ...); empty when the rule is valid. */
export function bonusPolicyErrors(
  policy: Omit<AttendanceBonusPolicy, 'id'>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-01$/.test(policy.effectiveFrom ?? '')) {
    errors['effectiveFrom'] = 'Choose a month.';
  }
  if (!(policy.salaryComponentId > 0)) errors['salaryComponentId'] = 'Choose an earning component.';
  if (policy.tiers.length === 0) errors['tiers'] = 'Add at least one tier.';
  policy.tiers.forEach((tier, i) => {
    const previous = policy.tiers[i - 1];
    const from = tier.fromDays;
    if (!Number.isFinite(from) || from < 0 || from > BONUS_MAX_DAYS || (from * 2) % 1 !== 0) {
      errors[`tiers.${i}.fromDays`] = `Enter 0 to ${BONUS_MAX_DAYS} days in steps of 0.5.`;
    } else if (i === 0 && from !== 0) {
      errors['tiers.0.fromDays'] = 'The first tier starts at 0 days.';
    } else if (previous && !(from > previous.fromDays)) {
      errors[`tiers.${i}.fromDays`] = 'Must be more than the tier above.';
    }
    if (!Number.isFinite(tier.amount) || tier.amount < 0 || tier.amount > PAY_ITEM_MAX_AMOUNT) {
      errors[`tiers.${i}.amount`] = 'Enter 0 or more (0 = no bonus).';
    } else if (round2(tier.amount) !== tier.amount) {
      errors[`tiers.${i}.amount`] = 'Use at most 2 decimals.';
    }
  });
  return errors;
}

/** What one employee's month is counted from. */
export interface BonusDaysInput {
  /** First and last day of the month (yyyy-MM-dd). */
  from: string;
  to: string;
  /** Days after it count only when on approved leave (the month is not over). */
  lastCountedDay: string;
  joiningDate: string;
  exitDate: string | null;
  companyId: number | null;
  /**
   * The working-weekday rule of the employee's day (the shared resolver, through `dayRulesFor` of
   * `shift-rotation.ts`: a rotation's cycle decides); null: the business weekend decides.
   */
  shiftOn: (date: string) => Pick<Shift, 'workDays'> | null | undefined;
  holidays: readonly Pick<Holiday, 'date' | 'name' | 'type' | 'companyId'>[];
  /** Non-working weekdays without a shift (0 = Sunday). */
  weekendDays: readonly number[];
  /** The employee's approved leave. */
  leaves: readonly Pick<DatedLeaveApplication, 'startDate' | 'endDate' | 'halfDay'>[];
  /** The employee's attendance records of the month. */
  records: readonly Pick<AttendanceRecord, 'date' | 'checkIn' | 'status'>[];
  /** Days with a pending leave request or attendance adjustment. */
  disputedDates?: ReadonlySet<string>;
}

export interface BonusCount {
  leave: number;
  absent: number;
  notEmployed: number;
  count: number;
  /** An absent day has a pending leave request or adjustment. */
  disputed: boolean;
  /** The absent days (wholly or half) that have a pending leave request or adjustment, in order. */
  disputedDates: string[];
  /** Every absent day with how much of it counts (1, or 0.5 beside half-day leave), in order. */
  absences: { date: string; days: number }[];
}

/**
 * Counts a month day by day. Only scheduled days count: holidays that apply to the company and
 * days the shift (or, without one, the business week) does not work are never counted. Per day:
 * before joining or after exit 1 not employed; approved whole-day leave 1 leave; approved half day
 * 0.5 leave, plus 0.5 absent without a check-in; a check-in (with or without check-out) 0;
 * otherwise (status Absent, no record, no check-in) 1 absent. Days after `lastCountedDay` count
 * only approved leave and the days outside employment (joining and exit dates are known facts,
 * as in the API).
 */
export function countBonusDays(input: BonusDaysInput): BonusCount {
  const workDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => !input.weekendDays.includes(d));
  const records = new Map(input.records.map((r) => [r.date, r]));
  let leave = 0;
  let absent = 0;
  let notEmployed = 0;
  const disputedDates: string[] = [];
  const absences: { date: string; days: number }[] = [];
  for (const date of eachDay(input.from, input.to)) {
    const shift = input.shiftOn(date) ?? { workDays };
    if (dayOffOn(date, shift, input.holidays, input.companyId)) continue;
    const past = date <= input.lastCountedDay;
    if (date < input.joiningDate || (input.exitDate !== null && date > input.exitDate)) {
      notEmployed += 1;
      continue;
    }
    const checkedIn = !!records.get(date)?.checkIn;
    const onLeave = input.leaves.find((l) => l.startDate <= date && l.endDate >= date);
    let missed = 0;
    if (onLeave && !onLeave.halfDay) {
      leave += 1;
    } else if (onLeave) {
      leave += 0.5;
      if (past && !checkedIn) missed = 0.5;
    } else if (past && !checkedIn) {
      missed = 1;
    }
    absent += missed;
    if (missed > 0) absences.push({ date, days: missed });
    if (missed > 0 && input.disputedDates?.has(date)) disputedDates.push(date);
  }
  return {
    leave,
    absent,
    notEmployed,
    count: leave + absent + notEmployed,
    disputed: disputedDates.length > 0,
    disputedDates,
    absences,
  };
}
