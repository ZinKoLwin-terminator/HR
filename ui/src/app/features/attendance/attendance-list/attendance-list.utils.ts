import { AttendanceListItem, AttendanceStatus } from '../../../core/models/attendance.models';
import {
  addDays,
  addMonths,
  endOfMonth,
  minutesToTime,
  startOfMonth,
  timeToMinutes,
  todayIso,
} from '../../../shared/utilities/date.util';

/** `all` = Attendance records; `late` / `early` = the two views of Late & early. */
export type AttendanceListMode = 'all' | 'late' | 'early';

export type PeriodKey = 'today' | '7d' | '14d' | '30d' | 'thisMonth' | 'lastMonth';

export const PERIODS: readonly { key: PeriodKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '14d', label: 'Last 14 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'thisMonth', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
];

/** Inclusive yyyy-MM-dd bounds of a period, counted back from `today`. */
export function periodRange(
  key: PeriodKey,
  today: string = todayIso(),
): { dateFrom: string; dateTo: string } {
  switch (key) {
    case 'today':
      return { dateFrom: today, dateTo: today };
    case '7d':
      return { dateFrom: addDays(today, -6), dateTo: today };
    case '14d':
      return { dateFrom: addDays(today, -13), dateTo: today };
    case '30d':
      return { dateFrom: addDays(today, -29), dateTo: today };
    case 'thisMonth':
      return { dateFrom: startOfMonth(today), dateTo: today };
    case 'lastMonth': {
      const start = addMonths(startOfMonth(today), -1);
      return { dateFrom: start, dateTo: endOfMonth(start) };
    }
  }
}

/** Minimum delay chips of the Late & early page (minutes; 0 = any). */
export const DELAYS: readonly { minutes: number; label: string }[] = [
  { minutes: 0, label: 'Any' },
  { minutes: 15, label: '15 min+' },
  { minutes: 30, label: '30 min+' },
  { minutes: 60, label: '1 hour+' },
];

/** "36 min" under an hour, else "1h 09m"; "—" for nothing. */
export function shortDuration(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '—';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** Colour family of a status (pills, chips and dots). */
export type StatusTone = 'present' | 'late' | 'half' | 'leave' | 'absent' | 'off';

const STATUS_INFO: Record<AttendanceStatus, { label: string; tone: StatusTone }> = {
  Present: { label: 'Present', tone: 'present' },
  Late: { label: 'Late', tone: 'late' },
  'Half Day': { label: 'Half day', tone: 'half' },
  'On Leave': { label: 'On leave', tone: 'leave' },
  Absent: { label: 'Absent', tone: 'absent' },
  Holiday: { label: 'Holiday', tone: 'off' },
  Weekend: { label: 'Weekend', tone: 'off' },
};

export function statusLabel(status: AttendanceStatus): string {
  return STATUS_INFO[status]?.label ?? status;
}

export function statusTone(status: AttendanceStatus): StatusTone {
  return STATUS_INFO[status]?.tone ?? 'off';
}

/** "09:00 – 18:00", or "" without a shift. */
export function shiftHours(item: Pick<AttendanceListItem, 'shiftStart' | 'shiftEnd'>): string {
  return item.shiftStart && item.shiftEnd ? `${item.shiftStart} – ${item.shiftEnd}` : '';
}

/** HH:mm after which a check-in counts as late (shift start + grace), or null without a shift. */
export function lateAfter(item: Pick<AttendanceListItem, 'shiftStart' | 'graceMinutes'>): string {
  return item.shiftStart
    ? minutesToTime(timeToMinutes(item.shiftStart) + (item.graceMinutes ?? 0))
    : '';
}

/** Width (0–1) of the delay bar of a late / early row: 90 minutes fills it. */
export function delayRatio(minutes: number): number {
  return Math.max(0, Math.min(minutes / 90, 1));
}

/**
 * Page buttons for a pager: every page when there are few, else the first, the last and the
 * neighbours of the current one, with `null` for a gap. Pages are 0-based.
 */
export function pageItems(current: number, count: number): (number | null)[] {
  if (count <= 8) return Array.from({ length: count }, (_, i) => i);
  const pages = new Set([0, count - 1, current - 1, current, current + 1]);
  if (current <= 3) [1, 2, 3, 4].forEach((p) => pages.add(p));
  if (current >= count - 4)
    [count - 5, count - 4, count - 3, count - 2].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 0 && p < count).sort((a, b) => a - b);
  const items: (number | null)[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) items.push(null);
    items.push(p);
  });
  return items;
}

/** A bar of the day timeline, as percentages of the axis. */
export interface TimelineSegment {
  kind: 'shift' | 'work' | 'late' | 'early';
  left: number;
  width: number;
}

/**
 * The day on one axis, from the earliest of shift start / check-in to the latest of shift end /
 * check-out: the shift bar, and the late (shift start → check-in), at-work (check-in → check-out)
 * and left-early (check-out → shift end) parts. Night shifts and check-outs after midnight are
 * moved to the next day. Null when there is nothing to draw.
 */
export function dayTimeline(
  item: Pick<
    AttendanceListItem,
    'shiftStart' | 'shiftEnd' | 'checkIn' | 'checkOut' | 'lateMinutes' | 'earlyLeaveMinutes'
  >,
): { shift: TimelineSegment | null; activity: TimelineSegment[] } | null {
  const DAY = 1440;
  const start = item.shiftStart ? timeToMinutes(item.shiftStart) : null;
  let end = item.shiftEnd ? timeToMinutes(item.shiftEnd) : null;
  if (start !== null && end !== null && end <= start) end += DAY;

  let checkIn = item.checkIn ? timeToMinutes(item.checkIn) : null;
  // A check-in long before a night shift's start belongs to the next day.
  if (checkIn !== null && start !== null && end !== null && end > DAY && checkIn < start - 720) {
    checkIn += DAY;
  }
  let checkOut = item.checkOut ? timeToMinutes(item.checkOut) : null;
  const reference = checkIn ?? start;
  if (checkOut !== null && reference !== null && checkOut < reference) checkOut += DAY;

  const points = [start, end, checkIn, checkOut].filter((p): p is number => p !== null);
  if (points.length < 2) return null;
  const from = Math.min(...points);
  const to = Math.max(...points);
  if (to <= from) return null;
  const segment = (kind: TimelineSegment['kind'], a: number, b: number): TimelineSegment => ({
    kind,
    left: ((a - from) / (to - from)) * 100,
    width: ((b - a) / (to - from)) * 100,
  });

  const activity: TimelineSegment[] = [];
  if (start !== null && checkIn !== null && item.lateMinutes > 0 && checkIn > start) {
    activity.push(segment('late', start, checkIn));
  }
  if (checkIn !== null && checkOut !== null && checkOut > checkIn) {
    activity.push(segment('work', checkIn, checkOut));
  }
  if (end !== null && checkOut !== null && item.earlyLeaveMinutes > 0 && checkOut < end) {
    activity.push(segment('early', checkOut, end));
  }
  return {
    shift: start !== null && end !== null ? segment('shift', start, end) : null,
    activity,
  };
}

/**
 * How the times of a record were made, for the records table: "Fingerprint", or "Fingerprint →
 * Mobile" when the check-out came another way. Empty when there is no check-in.
 */
export function sourcesText(
  item: Pick<AttendanceListItem, 'checkInSource' | 'checkOutSource'>,
): string {
  const { checkInSource: checkIn, checkOutSource: checkOut } = item;
  if (!checkIn) return checkOut ?? '';
  return checkOut && checkOut !== checkIn ? `${checkIn} → ${checkOut}` : checkIn;
}
