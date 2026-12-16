import { Holiday } from '../../../core/models/attendance.models';
import {
  HalfDayPeriod,
  LeaveApplication,
  LeaveBalance,
  LeaveStatus,
} from '../../../core/models/leave.models';
import { holidaysFor } from '../../../core/utilities/holiday-scope';
import { dayOfWeek, diffInDays, eachDay, parseIsoDate } from '../../../shared/utilities/date.util';

/** The status tabs of the list. "Waiting" is the Submitted status, in the words employees use. */
export type StatusTab = 'all' | LeaveStatus;

export const STATUS_TABS: readonly { value: StatusTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'Draft', label: 'Draft' },
  { value: 'Submitted', label: 'Waiting' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Rejected', label: 'Rejected' },
  { value: 'Cancelled', label: 'Cancelled' },
];

/** Short label of a status, as on the tabs and status pills. */
export function statusLabel(status: LeaveStatus): string {
  return status === 'Submitted' ? 'Waiting' : status;
}

/** Longer label for the details header. */
export function statusTitle(status: LeaveStatus): string {
  return status === 'Submitted' ? 'Waiting for approval' : status;
}

/** Days shown on cells before the rest are summarised as "+N more". */
export const MAX_DAY_CELLS = 14;

/** One calendar day of a leave request: counted as leave, or skipped as a weekend or holiday. */
export interface LeaveDayCell {
  date: string;
  /** "THU" */
  weekday: string;
  /** "10" */
  day: string;
  kind: 'leave' | 'weekend' | 'holiday';
  /** "leave", "weekend", "morning", "afternoon", "half day", or the holiday's name. */
  note: string;
}

export interface LeaveDays {
  cells: LeaveDayCell[];
  /** Days after the cells that are not drawn. */
  more: number;
  /** Working days the range uses (0.5 for a half day). */
  count: number;
  /** Whether any weekend or holiday falls in the range. */
  skipsDays: boolean;
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/**
 * The days of a leave range, each marked as leave, weekend or holiday. The count follows the same
 * rule as the server (weekends and the employee's company holidays are not counted; a half day is
 * 0.5). Holidays are filtered to the employee's company here. No dates (a draft) give no days.
 */
export function leaveDays(
  start: string | null,
  end: string | null,
  halfDay: boolean,
  weekendDays: readonly number[],
  holidays: readonly Holiday[],
  companyId: number | null | undefined,
  period: HalfDayPeriod | null = null,
): LeaveDays {
  if (!start || !end || end < start || diffInDays(start, end) > 366) {
    return { cells: [], more: 0, count: 0, skipsDays: false };
  }
  const names = new Map(holidaysFor(holidays, companyId).map((h) => [h.date, h.name]));
  const all = eachDay(start, end).map<LeaveDayCell>((date) => {
    const holiday = names.get(date);
    const weekend = weekendDays.includes(dayOfWeek(date));
    return {
      date,
      weekday: WEEKDAYS[dayOfWeek(date)],
      day: String(parseIsoDate(date).getDate()),
      kind: weekend ? 'weekend' : holiday ? 'holiday' : 'leave',
      note: weekend ? 'weekend' : (holiday ?? (halfDay ? halfDayNote(period) : 'leave')),
    };
  });
  const working = all.filter((c) => c.kind === 'leave').length;
  return {
    cells: all.slice(0, MAX_DAY_CELLS),
    more: Math.max(0, all.length - MAX_DAY_CELLS),
    count: halfDay ? (working > 0 ? 0.5 : 0) : working,
    skipsDays: all.some((c) => c.kind !== 'leave'),
  };
}

/** "morning", "afternoon", or "half day" when the half is not known. */
function halfDayNote(period: HalfDayPeriod | null): string {
  return period ? period.toLowerCase() : 'half day';
}

/** "afternoon" / "morning" / "half day" for a half day; empty for a full day. */
export function dayPartText(a: Pick<LeaveApplication, 'halfDay' | 'halfDayPeriod'>): string {
  return a.halfDay ? halfDayNote(a.halfDayPeriod) : '';
}

/** Shown in place of the dates of a draft saved without them. */
export const NO_DATES = 'Dates not chosen yet';

/**
 * The leave dates overlap the inclusive yyyy-MM-dd range (as the API's dateFrom / dateTo filter).
 * Without a range everything counts, drafts without dates too; with one, those never do.
 */
export function overlapsRange(
  a: Pick<LeaveApplication, 'startDate' | 'endDate'>,
  from: string | null,
  to: string | null,
): boolean {
  if (!from || !to) return true;
  return a.startDate !== null && a.endDate !== null && a.startDate <= to && a.endDate >= from;
}

const weekday = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short' });
const month = (d: Date) => d.toLocaleDateString('en-GB', { month: 'short' });

/** "Fri 20 Nov", with the year when asked for. */
export function shortDate(iso: string, withYear = false): string {
  const d = parseIsoDate(iso);
  return `${weekday(d)} ${d.getDate()} ${month(d)}${withYear ? ` ${d.getFullYear()}` : ''}`;
}

/**
 * "Thu 10 – Sat 12 Dec", "Mon 30 Nov – Fri 4 Dec", or one date. The year is added when asked for
 * (always shown on both sides when the range crosses a year).
 */
export function dateRangeLabel(start: string | null, end: string | null, withYear = false): string {
  if (!start) return '';
  if (!end || end === start) return shortDate(start, withYear);
  const a = parseIsoDate(start);
  const b = parseIsoDate(end);
  if (a.getFullYear() !== b.getFullYear()) {
    return `${shortDate(start, true)} – ${shortDate(end, true)}`;
  }
  const head =
    a.getMonth() === b.getMonth() ? `${weekday(a)} ${a.getDate()}` : shortDate(start, false);
  return `${head} – ${shortDate(end, withYear)}`;
}

export function daysText(days: number): string {
  return `${days} day${days === 1 ? '' : 's'}`;
}

/** "Today", "Tomorrow" or "In 3 days" for leave that is waiting or approved and starts within a week. */
export function startsSoon(a: LeaveApplication, today: string): string | null {
  if ((a.status !== 'Submitted' && a.status !== 'Approved') || !a.startDate) return null;
  const days = diffInDays(today, a.startDate);
  if (days < 0 || days > 7) return null;
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}

/** Approved leave that has not started yet can still be cancelled. */
export function canCancelApproved(a: LeaveApplication, today: string): boolean {
  return a.status === 'Approved' && a.startDate !== null && a.startDate > today;
}

/**
 * The balance line of a request. Waiting and approved requests are already counted in the balance,
 * so they show the days before and after them; the others show what is available.
 */
export function balanceText(a: LeaveApplication, balance: LeaveBalance | undefined): string | null {
  if (!balance) return null;
  if (a.status === 'Submitted' || a.status === 'Approved') {
    return `${balance.name} balance: ${balance.available + a.days} → ${daysText(balance.available)}`;
  }
  return `${balance.name} balance: ${daysText(balance.available)} available`;
}

/** Filler the API and the demo used to write when no remarks were given. They say nothing. */
const FILLER_REMARKS = new Set(['approved.', 'cancelled.']);

/** The remarks of a decision or cancellation, or null when none were given (old filler included). */
export function remarksText(a: Pick<LeaveApplication, 'approverRemarks'>): string | null {
  const text = a.approverRemarks?.trim();
  return text && !FILLER_REMARKS.has(text.toLowerCase()) ? text : null;
}
