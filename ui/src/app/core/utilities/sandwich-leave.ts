import { LeaveApplication, LeaveType, SandwichLeaveRule, hasDates } from '../models/leave.models';
import { addDays, dayOfWeek } from '../../shared/utilities/date.util';

/**
 * SANDWICH LEAVE: a SAMPLE rule, the same as the API's SandwichLeave, not legal advice. Weekend days
 * and holidays in a row are one block of days off. When the last working day before a block and the
 * first one after it are both whole days of leave, those two days are unpaid.
 */

export const SANDWICH_MIN_EXEMPT_DAYS = 3;
export const SANDWICH_MAX_EXEMPT_DAYS = 60;

/** Leave of one employee as the rule sees it; a request that is not saved yet has the id 0. */
export interface SandwichSpan {
  applicationId: number;
  startDate: string;
  endDate: string;
  halfDay: boolean;
}

/** A day the rule makes unpaid, and the application it belongs to. */
export interface SandwichDay {
  applicationId: number;
  date: string;
}

/** The days off and the work of one employee. */
export interface SandwichDaysOff {
  weekendDays: readonly number[];
  /** Dates of the holidays of the employee's company. */
  holidays: ReadonlySet<string>;
  /** Dates with a check-in: days off with work on any of them do not count. */
  workedDays: ReadonlySet<string>;
}

/** The company's own rule (even when it is off), otherwise the one for every company. */
export function sandwichRuleFor(
  rules: readonly SandwichLeaveRule[],
  companyId: number | null | undefined,
): SandwichLeaveRule | null {
  return (
    rules.find((r) => r.companyId !== null && r.companyId === companyId) ??
    rules.find((r) => r.companyId === null) ??
    null
  );
}

export function sandwichRuleIsOn(rule: SandwichLeaveRule | null): rule is SandwichLeaveRule {
  return !!rule && (rule.holidayEnabled || rule.weekendEnabled);
}

/** The unpaid days by date, each once. `leaves` is the employee's leave of the covered types. */
export function sandwichUnpaidDays(
  rule: SandwichLeaveRule | null,
  leaves: readonly SandwichSpan[],
  off: SandwichDaysOff,
): SandwichDay[] {
  if (!sandwichRuleIsOn(rule)) return [];
  const byDay = applicationByDay(leaves, off);
  const unpaid = new Set<string>();
  for (const run of runsOf([...byDay.keys()].sort(), off)) {
    if (rule.exemptFromDays !== null && run.length >= rule.exemptFromDays) continue;
    for (let i = 1; i < run.length; i++) {
      const daysOff: string[] = [];
      for (let day = addDays(run[i - 1], 1); day < run[i]; day = addDays(day, 1)) daysOff.push(day);
      if (!daysOff.length || daysOff[0] < rule.effectiveFrom) continue;
      const enabled = daysOff.some((d) => off.holidays.has(d))
        ? rule.holidayEnabled
        : rule.weekendEnabled;
      if (enabled && !daysOff.some((d) => off.workedDays.has(d))) {
        unpaid.add(run[i - 1]).add(run[i]);
      }
    }
  }
  return [...unpaid].sort().map((date) => ({ applicationId: byDay.get(date)!, date }));
}

/** The applications with only days off between them and `target`, directly or through other leave. */
export function sandwichConnected(
  target: SandwichSpan,
  others: readonly SandwichSpan[],
  off: SandwichDaysOff,
): Set<number> {
  const byDay = applicationByDay([...others, target], off);
  const connected = new Set<number>();
  for (const run of runsOf([...byDay.keys()].sort(), off)) {
    const ids = run.map((day) => byDay.get(day)!);
    if (ids.includes(target.applicationId)) ids.forEach((id) => connected.add(id));
  }
  connected.delete(target.applicationId);
  return connected;
}

/** The days of an application that use the balance: an unpaid day costs pay, not a day of leave. */
export function balanceDays(a: Pick<LeaveApplication, 'days' | 'unpaidDays'>): number {
  return a.days - (a.unpaidDays ?? []).filter((d) => d.outcome === 'Unpaid').length;
}

/** Applications with dates as spans, of the leave types the rule covers. */
export function sandwichSpans(
  applications: readonly LeaveApplication[],
  types: readonly LeaveType[],
): SandwichSpan[] {
  const covered = new Set(types.filter((t) => t.sandwichRule && t.isPaid).map((t) => t.id));
  return applications
    .filter(hasDates)
    .filter((a) => covered.has(a.leaveTypeId))
    .map(sandwichSpan);
}

export function sandwichSpan(a: {
  id: number;
  startDate: string;
  endDate: string;
  halfDay: boolean;
}): SandwichSpan {
  return { applicationId: a.id, startDate: a.startDate, endDate: a.endDate, halfDay: a.halfDay };
}

/** Messages by field; empty when the rule is valid. */
export function sandwichRuleErrors(rule: Omit<SandwichLeaveRule, 'id'>): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rule.effectiveFrom ?? '')) {
    errors['effectiveFrom'] = 'Choose a date.';
  }
  const days = rule.exemptFromDays;
  if (
    days !== null &&
    (!Number.isInteger(days) || days < SANDWICH_MIN_EXEMPT_DAYS || days > SANDWICH_MAX_EXEMPT_DAYS)
  ) {
    errors['exemptFromDays'] =
      `Enter the days from ${SANDWICH_MIN_EXEMPT_DAYS} to ${SANDWICH_MAX_EXEMPT_DAYS}, or leave it empty.`;
  }
  return errors;
}

function isOff(day: string, off: SandwichDaysOff): boolean {
  return off.weekendDays.includes(dayOfWeek(day)) || off.holidays.has(day);
}

/** The working days of whole-day leave. A half day is no side. */
function applicationByDay(
  leaves: readonly SandwichSpan[],
  off: SandwichDaysOff,
): Map<string, number> {
  const byDay = new Map<string, number>();
  for (const leave of leaves) {
    if (leave.halfDay) continue;
    for (let day = leave.startDate; day <= leave.endDate; day = addDays(day, 1)) {
      if (!isOff(day, off)) byDay.set(day, leave.applicationId);
    }
  }
  return byDay;
}

/** Splits sorted days of leave into runs with only days off between them. */
function runsOf(days: readonly string[], off: SandwichDaysOff): string[][] {
  const runs: string[][] = [];
  for (const day of days) {
    const run = runs[runs.length - 1];
    let next = run ? addDays(run[run.length - 1], 1) : day;
    while (next < day && isOff(next, off)) next = addDays(next, 1);
    if (run && next === day) run.push(day);
    else runs.push([day]);
  }
  return runs;
}
