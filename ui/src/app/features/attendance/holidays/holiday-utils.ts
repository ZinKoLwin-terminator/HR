import { Holiday } from '../../../core/models/attendance.models';
import { diffInDays, todayIso } from '../../../shared/utilities/date.util';

/**
 * One holiday as people think of it: a run of consecutive dates with the same name, type and
 * company (the data keeps one record per date, e.g. a four-day festival is four records). Holidays
 * of different companies may share dates, so two groups can overlap.
 */
export interface HolidayGroup {
  /** Id of the first record (stable key). */
  id: number;
  name: string;
  type: Holiday['type'];
  /** The company it is for; null = every company (always null for Public). */
  companyId: number | null;
  /** yyyy-MM-dd of the first and last day. */
  start: string;
  end: string;
  /** The records, one per day, in date order. */
  days: Holiday[];
}

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** yyyy-MM-dd plus a number of days. */
export function addDays(iso: string, days: number): string {
  const date = parse(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(iso: string): number {
  return parse(iso).getUTCDay();
}

/** Monday to Friday. */
export function isWorkingDay(iso: string): boolean {
  const day = weekday(iso);
  return day !== 0 && day !== 6;
}

/** "Thu" */
export function weekdayShort(iso: string): string {
  return WEEKDAYS_SHORT[weekday(iso)];
}

/** "DEC" */
export function monthShort(iso: string): string {
  return MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3).toUpperCase();
}

/** "Thu, 24 December 2026" */
export function longDate(iso: string): string {
  return `${weekdayShort(iso)}, ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

/** "Thu, 24 December 2026", or "Mon, 13 – Thu, 16 April 2026" for a range. */
export function rangeLabel(start: string, end: string): string {
  if (start === end) return longDate(start);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  const startText = sameMonth
    ? `${weekdayShort(start)}, ${Number(start.slice(8, 10))}`
    : longDate(start).replace(
        / \d{4}$/,
        start.slice(0, 4) === end.slice(0, 4) ? '' : ` ${start.slice(0, 4)}`,
      );
  return `${startText} – ${longDate(end)}`;
}

/** Dates from start to end inclusive (at most 31). */
export function datesBetween(start: string, end: string): string[] {
  const count = Math.min(31, Math.max(0, diffInDays(start, end)) + 1);
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

/**
 * Groups records into holidays: consecutive dates with the same name, type and company. Records of
 * other companies on the same dates form their own groups. Sorted by start date, then company
 * (every company first).
 */
export function groupHolidays(holidays: readonly Holiday[]): HolidayGroup[] {
  const sorted = [...holidays].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.companyId ?? 0) - (b.companyId ?? 0),
  );
  const groups: HolidayGroup[] = [];
  /** The latest group per name + type + company, which the next day may extend. */
  const open = new Map<string, HolidayGroup>();
  for (const h of sorted) {
    const companyId = h.companyId ?? null;
    const key = JSON.stringify([h.name, h.type, companyId]);
    const last = open.get(key);
    if (last && addDays(last.end, 1) === h.date) {
      last.end = h.date;
      last.days.push(h);
    } else {
      const group: HolidayGroup = {
        id: h.id,
        name: h.name,
        type: h.type,
        companyId,
        start: h.date,
        end: h.date,
        days: [h],
      };
      groups.push(group);
      open.set(key, group);
    }
  }
  return groups;
}

/** "All companies" or the company's name (a fallback when the name is not available). */
export function companyLabel(
  companyId: number | null,
  companyNames: ReadonlyMap<number, string>,
): string {
  if (companyId === null) return 'All companies';
  return companyNames.get(companyId) ?? 'One company (name not available)';
}

/** Days of a holiday that fall on working days (Mon–Fri). */
export function workingDaysOff(group: Pick<HolidayGroup, 'start' | 'end'>): number {
  return datesBetween(group.start, group.end).filter(isWorkingDay).length;
}

/** "Today", "In 2 days", "Tomorrow", "Passed" (relative to today). */
export function whenLabel(group: Pick<HolidayGroup, 'start' | 'end'>, today = todayIso()): string {
  if (group.end < today) return 'Passed';
  if (group.start <= today) return 'Today';
  const days = diffInDays(today, group.start);
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

/** "1 day" / "5 days" */
export function daysLabel(count: number): string {
  return `${count} day${count === 1 ? '' : 's'}`;
}
