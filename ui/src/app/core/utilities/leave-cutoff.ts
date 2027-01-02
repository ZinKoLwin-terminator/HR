import { addDays, minutesToTime } from '../../shared/utilities/date.util';
import { Shift } from '../models/attendance.models';
import { HalfDayPeriod } from '../models/leave.models';
import { expectedStartMinutes } from './attendance-calc';

/** The apply cutoff is at most 7 days before or after the shift starts. */
export const MAX_APPLY_CUTOFF_MINUTES = 7 * 24 * 60;

const MINUTES_PER_DAY = 1440;

/**
 * The moment from which leave whose first working day is `day` is too late (the API's LeaveCutoff):
 * the start of the shift, or of its second half for afternoon leave, plus the type's minutes.
 */
export function leaveDeadline(
  day: string,
  shift: Pick<Shift, 'startTime' | 'endTime' | 'isNightShift' | 'secondHalfStart'>,
  half: HalfDayPeriod | null,
  cutoffMinutes: number,
): { date: string; time: string } {
  // Afternoon leave starts where morning leave ends.
  const at = expectedStartMinutes(shift, half === 'Afternoon' ? 'Morning' : null) + cutoffMinutes;
  return { date: addDays(day, Math.floor(at / MINUTES_PER_DAY)), time: minutesToTime(at) };
}

/** "At shift start", "1 hour before shift start", "45 minutes after shift start" or "Any time". */
export function applyCutoffText(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return 'Any time';
  if (minutes === 0) return 'At shift start';
  const size = Math.abs(minutes);
  const [amount, unit] = size % 60 === 0 ? [size / 60, 'hour'] : [size, 'minute'];
  return `${amount} ${unit}${amount === 1 ? '' : 's'} ${minutes < 0 ? 'before' : 'after'} shift start`;
}
