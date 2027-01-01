import { ShiftRef } from '../../../core/models/attendance.models';
import { OvertimeLimits } from '../../../core/models/overtime-policy.models';
import {
  OVERTIME_MAX_MINUTES,
  OVERTIME_MIN_MINUTES,
  overtimeRangeText,
} from '../../../core/utilities/overtime-calc';
import { timeToMinutes } from '../../../shared/utilities/date.util';

/** Quick picks for the reason of a new overtime entry. */
export const OVERTIME_REASONS = [
  'Urgent shipment',
  'Month-end processing',
  'Inventory count',
  'System maintenance',
] as const;

/** The small bar in the list is full at this many minutes. */
export const ROW_BAR_FULL_MINUTES = 240;

/** Used until (or unless) the limits of the employee's overtime policy are known. */
export const DEFAULT_OVERTIME_LIMITS: OvertimeLimits = {
  minMinutes: OVERTIME_MIN_MINUTES,
  maxMinutes: OVERTIME_MAX_MINUTES,
  isEligible: true,
  promptAfterCheckOut: true,
  showMissingRequest: true,
  promptMinMinutes: OVERTIME_MIN_MINUTES,
};

/** Same wording as the server's message on `endTime`. */
export function durationMessage(limits: OvertimeLimits): string {
  return `Duration must be between ${overtimeRangeText(limits.minMinutes, limits.maxMinutes)}.`;
}

/** "1.7 h" */
export function hours(minutes: number): string {
  return `${(minutes / 60).toFixed(1)} h`;
}

/** Minutes from start to end; an end before the start rolls into the next day. 0 when unset. */
export function overtimeMinutes(start: string | null | undefined, end: string | null | undefined) {
  if (!start || !end) return 0;
  const diff = timeToMinutes(end) - timeToMinutes(start);
  return diff >= 0 ? diff : diff + 1440;
}

interface Segment {
  /** % from the left */
  left: number;
  /** % of the width */
  width: number;
}

export interface OvertimeBar {
  shift: Segment | null;
  overtime: Segment;
  /** Where the overtime sits relative to the shift, e.g. "Overtime after shift end". */
  caption: string;
}

interface Span {
  start: number;
  end: number;
}

const span = (start: string, end: string): Span => {
  const s = timeToMinutes(start);
  let e = timeToMinutes(end);
  if (e <= s) e += 1440;
  return { start: s, end: e };
};

const gap = (a: Span, b: Span) => Math.max(0, b.start - a.end, a.start - b.end);

/**
 * The shift and the overtime on one axis, for the details bar: the shift in grey, the overtime in
 * teal. Overtime that belongs to the day before or after (night shifts) is moved next to the shift.
 */
export function overtimeBar(
  startTime: string,
  endTime: string,
  shift: Pick<ShiftRef, 'startTime' | 'endTime'> | null,
): OvertimeBar {
  const ot = span(startTime, endTime);
  if (!shift) {
    return { shift: null, overtime: { left: 0, width: 100 }, caption: '' };
  }
  const work = span(shift.startTime, shift.endTime);
  const placed = [-1440, 0, 1440]
    .map((offset) => ({ start: ot.start + offset, end: ot.end + offset }))
    .reduce((best, candidate) => (gap(candidate, work) < gap(best, work) ? candidate : best));
  const from = Math.min(work.start, placed.start);
  const total = Math.max(work.end, placed.end) - from || 1;
  const segment = (s: Span): Segment => ({
    left: ((s.start - from) / total) * 100,
    width: ((s.end - s.start) / total) * 100,
  });
  const caption =
    placed.start >= work.end
      ? 'Overtime after shift end'
      : placed.end <= work.start
        ? 'Overtime before shift start'
        : 'Overtime overlaps the shift';
  return { shift: segment(work), overtime: segment(placed), caption };
}
