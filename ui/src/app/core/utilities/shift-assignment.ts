import { addDays } from '../../shared/utilities/date.util';

/** Most employees one shift assignment may change (the API's page cap). */
export const MAX_SHIFT_ASSIGNMENT_EMPLOYEES = 200;
/** How far ahead a shift move may be scheduled, in days. */
export const MAX_SHIFT_ASSIGNMENT_DAYS_AHEAD = 365;

/** An employee's current shift and scheduled move (both `next…` set, or both null). */
export interface EmployeeShiftState {
  shiftId: number | null;
  nextShiftId: number | null;
  nextShiftFrom: string | null;
}

/** Last day a shift move may start, counted from the business date `today` (yyyy-MM-dd). */
export function latestShiftStart(today: string): string {
  return addDays(today, MAX_SHIFT_ASSIGNMENT_DAYS_AHEAD);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The API's message for an unusable start date (`effectiveFrom`), or '' when it is accepted: a
 * yyyy-MM-dd date from `today` up to a year ahead.
 */
export function shiftStartError(effectiveFrom: string | null | undefined, today: string): string {
  if (!effectiveFrom || !ISO_DATE.test(effectiveFrom)) return 'Enter the date the shift starts.';
  if (effectiveFrom < today) return 'The start date cannot be before today.';
  if (effectiveFrom > latestShiftStart(today)) {
    return 'The start date cannot be more than a year ahead.';
  }
  return '';
}

/**
 * True when assigning `shiftId` from `effectiveFrom` would change nothing, so the server skips the
 * employee: already on the shift with nothing scheduled, or already scheduled for the same shift and
 * date. (On the shift with a move elsewhere scheduled is a change: the move is cancelled.)
 */
export function isUnchangedShiftAssignment(
  state: EmployeeShiftState,
  shiftId: number,
  effectiveFrom: string,
): boolean {
  if (state.nextShiftFrom === null) {
    return state.shiftId === shiftId;
  }
  return state.nextShiftId === shiftId && state.nextShiftFrom === effectiveFrom;
}

/** One step of a shift timeline, as far as the day-by-day lookup needs it. */
export interface ShiftTimelineStep {
  /** Null: the shift was removed from this date. */
  shiftId: number | null;
  /** yyyy-MM-dd */
  effectiveFrom: string;
}

/**
 * The shift in force on `date` (yyyy-MM-dd), the API's work-schedule rule: the latest step starting
 * on or before the day (applied or still scheduled) decides; before the first step, or with no
 * steps, it is the employee's current shift. `timeline` must be oldest first.
 */
export function shiftOnDate(
  timeline: readonly ShiftTimelineStep[],
  currentShiftId: number | null,
  date: string,
): number | null {
  for (let i = timeline.length - 1; i >= 0; i--) {
    if (timeline[i].effectiveFrom <= date) return timeline[i].shiftId;
  }
  return currentShiftId;
}
