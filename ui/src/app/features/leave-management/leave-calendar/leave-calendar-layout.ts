import { LeaveCalendarDay, LeaveCalendarEntry } from '../../../core/models/leave.models';

/** Which leave the calendar shows: everything, only approved, or only leave waiting for a decision. */
export type CalendarStatusFilter = 'all' | 'approved' | 'waiting';

/** Lanes of bars drawn in one week; leave beyond them is counted as "+N more" under its days. */
export const MAX_LANES = 4;

/** One leave drawn as a single bar across the days of one week. */
export interface CalendarBar {
  entry: LeaveCalendarEntry;
  /** First column (0 = Monday). */
  col: number;
  /** Number of days the bar covers in this week. */
  span: number;
  /** Row of bars, from 0. */
  lane: number;
  /** The leave started before this week. */
  continuesBefore: boolean;
  /** The leave goes on after this week. */
  continuesAfter: boolean;
}

export interface CalendarWeek {
  days: LeaveCalendarDay[];
  /** Bars that fit in {@link MAX_LANES}. */
  bars: CalendarBar[];
  /** Lanes in use (at most the lane limit). */
  lanes: number;
  /** Per column with hidden leave, how many people are not drawn. */
  more: { col: number; count: number }[];
}

/** Keeps the entries the status filter asks for. */
export function filterByStatus(
  days: readonly LeaveCalendarDay[],
  status: CalendarStatusFilter,
): LeaveCalendarDay[] {
  if (status === 'all') return [...days];
  const keep: LeaveCalendarEntry['status'] = status === 'approved' ? 'Approved' : 'Submitted';
  return days.map((day) => ({ ...day, entries: day.entries.filter((e) => e.status === keep) }));
}

/**
 * Splits Monday to Sunday days into weeks and lays each leave out as one bar per week. Leave that
 * runs on from the previous week comes first (so a long leave keeps its lane), then by first day,
 * longer first, then by name. Each bar takes the first lane free on all of its days.
 */
export function layoutWeeks(
  days: readonly LeaveCalendarDay[],
  maxLanes = MAX_LANES,
): CalendarWeek[] {
  const weeks: CalendarWeek[] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(layoutWeek(days.slice(i, i + 7), maxLanes));
  }
  return weeks;
}

function layoutWeek(days: LeaveCalendarDay[], maxLanes: number): CalendarWeek {
  const spans = new Map<number, { entry: LeaveCalendarEntry; first: number; last: number }>();
  days.forEach((day, index) => {
    for (const entry of day.entries) {
      const span = spans.get(entry.applicationId);
      if (span) span.last = index;
      else spans.set(entry.applicationId, { entry, first: index, last: index });
    }
  });

  const segments = [...spans.values()]
    .map(({ entry, first, last }) => ({
      entry,
      col: first,
      span: last - first + 1,
      continuesBefore: entry.startDate < days[first].date,
      continuesAfter: entry.endDate > days[last].date,
    }))
    .sort(
      (a, b) =>
        Number(b.continuesBefore) - Number(a.continuesBefore) ||
        a.col - b.col ||
        b.span - a.span ||
        a.entry.employeeName.localeCompare(b.entry.employeeName) ||
        a.entry.applicationId - b.entry.applicationId,
    );

  const laneEnds: number[] = [];
  const hidden = new Array<number>(days.length).fill(0);
  const bars: CalendarBar[] = [];
  for (const segment of segments) {
    let lane = laneEnds.findIndex((end) => end < segment.col);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = segment.col + segment.span - 1;
    if (lane < maxLanes) {
      bars.push({ ...segment, lane });
    } else {
      for (let c = segment.col; c < segment.col + segment.span; c++) hidden[c]++;
    }
  }

  return {
    days,
    bars,
    lanes: Math.min(laneEnds.length, maxLanes),
    more: hidden.flatMap((count, col) => (count > 0 ? [{ col, count }] : [])),
  };
}

/** "Annual Leave" → "Annual": the short label drawn on a bar. */
export function shortTypeName(name: string): string {
  return name.replace(/\s+leave$/i, '').trim() || name;
}

/** The leave of one day for the side panel: earliest start first, then by name. */
export function dayEntries(day: LeaveCalendarDay): LeaveCalendarEntry[] {
  return [...day.entries].sort(
    (a, b) =>
      a.startDate.localeCompare(b.startDate) || a.employeeName.localeCompare(b.employeeName),
  );
}
