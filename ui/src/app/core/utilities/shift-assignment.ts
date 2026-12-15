import { addDays } from '../../shared/utilities/date.util';
import { dayNumber } from './shift-rotation';

/** Most employees one shift assignment may change (the API's page cap). */
export const MAX_SHIFT_ASSIGNMENT_EMPLOYEES = 200;
/** How far ahead a shift move may be scheduled, in days. */
export const MAX_SHIFT_ASSIGNMENT_DAYS_AHEAD = 365;

/**
 * An employee's timeline as the list row shows it: the row in force today (a rotation, or else the
 * current shift) and the scheduled move (`nextShiftFrom` null: nothing scheduled).
 */
export interface EmployeeShiftState {
  shiftId: number | null;
  nextShiftId: number | null;
  nextShiftFrom: string | null;
  rotationPatternId?: number | null;
  rotationAnchorDate?: string | null;
  nextRotationPatternId?: number | null;
  nextRotationAnchorDate?: string | null;
}

/** What an assignment gives: a fixed shift, or a rotation from its cycle start (anchor). */
export interface ShiftAssignmentTarget {
  shiftId: number | null;
  rotationPatternId: number | null;
  /** Null with a fixed shift. */
  rotationAnchorDate: string | null;
}

/** Earliest cycle start, in days before the start date. */
export const MAX_ROTATION_ANCHOR_DAYS_BEFORE = 366;

/** The target of a request, the anchor defaulting to the start date (the API's rule). */
export function assignmentTarget(request: {
  shiftId: number | null;
  rotationPatternId?: number | null;
  rotationAnchorDate?: string | null;
  effectiveFrom: string;
}): ShiftAssignmentTarget {
  const rotationPatternId = request.rotationPatternId ?? null;
  return rotationPatternId === null
    ? { shiftId: request.shiftId, rotationPatternId: null, rotationAnchorDate: null }
    : {
        shiftId: null,
        rotationPatternId,
        rotationAnchorDate: request.rotationAnchorDate || request.effectiveFrom,
      };
}

/** Same kind, shift, pattern and anchor. */
export function sameAssignmentTarget(a: ShiftAssignmentTarget, b: ShiftAssignmentTarget): boolean {
  return (
    a.shiftId === b.shiftId &&
    a.rotationPatternId === b.rotationPatternId &&
    a.rotationAnchorDate === b.rotationAnchorDate
  );
}

/** The row in force today: a rotation when the list row says so, else the current shift. */
function currentTarget(state: EmployeeShiftState): ShiftAssignmentTarget {
  return state.rotationPatternId != null
    ? {
        shiftId: null,
        rotationPatternId: state.rotationPatternId,
        rotationAnchorDate: state.rotationAnchorDate ?? null,
      }
    : { shiftId: state.shiftId, rotationPatternId: null, rotationAnchorDate: null };
}

function scheduledTarget(state: EmployeeShiftState): ShiftAssignmentTarget {
  return state.nextRotationPatternId != null
    ? {
        shiftId: null,
        rotationPatternId: state.nextRotationPatternId,
        rotationAnchorDate: state.nextRotationAnchorDate ?? null,
      }
    : { shiftId: state.nextShiftId, rotationPatternId: null, rotationAnchorDate: null };
}

/** True when the row in force today already is the target (same kind, shift, pattern, anchor). */
export function isCurrentAssignment(
  state: EmployeeShiftState,
  target: ShiftAssignmentTarget,
): boolean {
  return sameAssignmentTarget(currentTarget(state), target);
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
 * True when the assignment would change nothing, so the server skips the employee: the row in force
 * today already is the target with nothing scheduled, or the same target is already scheduled for
 * the same date. The whole kind is compared (shift, pattern and anchor), never `shiftId` alone.
 * (On the target already with a move elsewhere scheduled is a change: the move is cancelled.)
 */
export function isUnchangedShiftAssignment(
  state: EmployeeShiftState,
  target: ShiftAssignmentTarget,
  effectiveFrom: string,
): boolean {
  if (state.nextShiftFrom === null) {
    return isCurrentAssignment(state, target);
  }
  return (
    state.nextShiftFrom === effectiveFrom && sameAssignmentTarget(scheduledTarget(state), target)
  );
}

/**
 * The API's message for an unusable cycle start (`rotationAnchorDate`), or '' when it is accepted:
 * empty (the start date is used), or a yyyy-MM-dd date on or before the start date and at most
 * 366 days earlier.
 */
export function rotationAnchorError(
  anchor: string | null | undefined,
  effectiveFrom: string | null | undefined,
): string {
  if (!anchor) return '';
  if (!ISO_DATE.test(anchor)) return 'Enter the date the cycle starts.';
  if (!effectiveFrom || !ISO_DATE.test(effectiveFrom)) return '';
  if (anchor > effectiveFrom) return 'The cycle start cannot be after the start date.';
  if (anchor < addDays(effectiveFrom, -MAX_ROTATION_ANCHOR_DAYS_BEFORE)) {
    return 'The cycle start can be at most 366 days before the start date.';
  }
  return '';
}

/**
 * The cycle start that keeps the selected employees' current phase when they are given the same
 * pattern again (a screen suggestion only: the server's default stays the start date). Every
 * selected employee must be on `rotationPatternId` today or have it scheduled, all with the same
 * anchor; otherwise null. An anchor the API would refuse for this start date (after it, or more
 * than 366 days before it) is moved by whole cycles to the latest date on or before the start
 * date: the same phase, so every day keeps its step.
 */
export function keptRotationAnchor(
  states: readonly EmployeeShiftState[],
  rotationPatternId: number | null,
  cycleDays: number,
  effectiveFrom: string | null,
): string | null {
  if (rotationPatternId === null || states.length === 0) return null;
  const anchors = new Set<string>();
  for (const state of states) {
    const own: string[] = [];
    if (state.rotationPatternId === rotationPatternId && state.rotationAnchorDate) {
      own.push(state.rotationAnchorDate);
    }
    if (state.nextRotationPatternId === rotationPatternId && state.nextRotationAnchorDate) {
      own.push(state.nextRotationAnchorDate);
    }
    if (own.length === 0) return null;
    own.forEach((anchor) => anchors.add(anchor));
    if (anchors.size > 1) return null;
  }
  const [anchor] = anchors;
  if (!effectiveFrom || !ISO_DATE.test(effectiveFrom) || !ISO_DATE.test(anchor)) return null;
  if (!rotationAnchorError(anchor, effectiveFrom)) return anchor;
  if (cycleDays <= 0) return null;
  const behind = dayNumber(effectiveFrom) - dayNumber(anchor);
  return addDays(effectiveFrom, -(((behind % cycleDays) + cycleDays) % cycleDays));
}
