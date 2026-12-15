import { RotationPattern, RotationPatternStep, Shift } from '../models/attendance.models';

/**
 * The employee's scheduled day on a date: ONE resolver, the same rules as the API's domain
 * resolver. Nothing is stored per day; every consumer (work schedule, punches, overtime, attendance
 * bonus, fines) asks this function.
 *
 *  1. The row is the timeline row with the latest `effectiveFrom` on or before the date (applied or
 *     still scheduled; ties: the highest id).
 *  2. No row: the employee's current shift, working its weekdays.
 *  3. A Fixed row: its shift, working its weekdays.
 *  4. A Removed row: no shift.
 *  5. A Rotation row: the cycle step of the day, counted from the row's anchor. A step with a shift
 *     is a working day whatever the weekday; an Off step is a day off ("Off", shown as Weekend).
 *  6. Holidays are applied by the consumers, as before (they win over a working step).
 *
 * Date arithmetic uses day numbers only (`Date.UTC(y, m - 1, d) / 86400000`): no time zones.
 */

/** Where the day's shift comes from. */
export type ScheduledDaySource = 'Default' | 'Fixed' | 'Removed' | 'Rotation';

/** What a timeline row is: never read `shiftId` alone to decide it. */
export type TimelineRowKind = 'Fixed' | 'Rotation' | 'Removed';

/** One row of an employee's shift timeline, as far as the resolver needs it. */
export interface ScheduleTimelineRow {
  /** Tie-breaker for rows starting on the same day (higher wins); array order when left out. */
  id?: number;
  /** yyyy-MM-dd */
  effectiveFrom: string;
  shiftId: number | null;
  rotationPatternId?: number | null;
  /** yyyy-MM-dd, set with a rotation (on or before `effectiveFrom`). */
  rotationAnchorDate?: string | null;
}

export type RotationPatternSteps = Pick<RotationPattern, 'id'> & {
  steps: readonly Pick<RotationPatternStep, 'sequence' | 'shiftId' | 'days'>[];
};

export type ShiftWorkDays = Pick<Shift, 'id' | 'workDays'>;

/** The patterns and shifts the resolver looks ids up in. Build once per operation. */
export interface ScheduleContext {
  patterns: ReadonlyMap<number, RotationPatternSteps>;
  shifts: ReadonlyMap<number, ShiftWorkDays>;
  /**
   * Non-working weekdays when no shift decides (0 = Sunday): `isWorkDay` of a day without a shift,
   * or on a shift missing from `shifts`. Leave it out and such a day counts as a working day.
   */
  weekendDays?: readonly number[];
}

export interface ScheduledDay {
  /** The shift worked that day; null on a rotation Off day and without a shift. */
  shiftId: number | null;
  /**
   * Rotation: a step with a shift is true, an Off step false. Otherwise: the shift's weekdays, and
   * without a shift (or with a shift id that is not in the context, as the API) not on the
   * context's weekend. Holidays are not applied here.
   */
  isWorkDay: boolean;
  source: ScheduledDaySource;
  rotationPatternId: number | null;
}

const MS_PER_DAY = 86_400_000;
const EVERY_DAY: readonly number[] = [0, 1, 2, 3, 4, 5, 6];
const NO_DAY: readonly number[] = [];

/** Days since 1970-01-01 of a yyyy-MM-dd date (C#'s `DateOnly.DayNumber` minus a constant). */
export function dayNumber(date: string): number {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, (m ?? 1) - 1, d ?? 1) / MS_PER_DAY);
}

/** 0 = Sunday … 6 = Saturday, from the day number (no time zone involved). */
export function weekdayOf(date: string): number {
  // 1970-01-01 was a Thursday (4).
  return (((dayNumber(date) + 4) % 7) + 7) % 7;
}

export function timelineRowKind(row: Pick<ScheduleTimelineRow, 'shiftId' | 'rotationPatternId'>) {
  if (row.rotationPatternId != null) return 'Rotation' as const;
  return row.shiftId === null ? ('Removed' as const) : ('Fixed' as const);
}

/** The cycle length: the sum of the step days. */
export function cycleDaysOf(steps: readonly Pick<RotationPatternStep, 'days'>[]): number {
  return steps.reduce((sum, step) => sum + step.days, 0);
}

/** Steps in cycle order (by sequence). */
function ordered<T extends Pick<RotationPatternStep, 'sequence'>>(steps: readonly T[]): T[] {
  return [...steps].sort((a, b) => a.sequence - b.sequence);
}

/**
 * The step a rotation is on, `date` counted from `anchor` (the anchor is the first day of step 1;
 * dates before it count backwards through the cycle). Null for a pattern without days.
 */
export function rotationStepOn<
  T extends Pick<RotationPatternStep, 'sequence' | 'shiftId' | 'days'>,
>(steps: readonly T[], anchor: string, date: string): T | null {
  const length = cycleDaysOf(steps);
  if (length <= 0) return null;
  let index = (((dayNumber(date) - dayNumber(anchor)) % length) + length) % length;
  for (const step of ordered(steps)) {
    if (index < step.days) return step;
    index -= step.days;
  }
  return null;
}

/**
 * D3: the shift of the pattern's first working step. `hr.Employee.ShiftId` of a rotating employee,
 * set once when the rotation row is applied: a representative shift, never "today's shift".
 */
export function representativeShiftId(
  pattern:
    { steps: readonly Pick<RotationPatternStep, 'sequence' | 'shiftId'>[] } | null | undefined,
): number | null {
  if (!pattern) return null;
  return ordered(pattern.steps).find((s) => s.shiftId !== null)?.shiftId ?? null;
}

/** The row in force on `date`: latest `effectiveFrom` on or before it, ties the highest id. */
export function timelineRowOn<T extends ScheduleTimelineRow>(
  timeline: readonly T[],
  date: string,
): T | null {
  let best: T | null = null;
  let bestRank = -Infinity;
  for (let index = 0; index < timeline.length; index++) {
    const row = timeline[index];
    if (row.effectiveFrom > date) continue;
    const rank = row.id ?? index;
    if (
      best === null ||
      row.effectiveFrom > best.effectiveFrom ||
      (row.effectiveFrom === best.effectiveFrom && rank >= bestRank)
    ) {
      best = row;
      bestRank = rank;
    }
  }
  return best;
}

/** Builds the lookup maps of a {@link ScheduleContext}. */
export function scheduleContext(
  patterns: readonly RotationPatternSteps[],
  shifts: readonly ShiftWorkDays[],
  weekendDays?: readonly number[],
): ScheduleContext {
  return {
    patterns: new Map(patterns.map((p) => [p.id, p])),
    shifts: new Map(shifts.map((s) => [s.id, s])),
    weekendDays,
  };
}

/** The employee's scheduled day on `date` (yyyy-MM-dd); see the rules at the top of this file. */
export function resolveScheduledDay(
  timeline: readonly ScheduleTimelineRow[],
  currentShiftId: number | null,
  date: string,
  context: ScheduleContext,
): ScheduledDay {
  const row = timelineRowOn(timeline, date);
  if (!row) return byWeekdays(currentShiftId, 'Default', date, context);
  const kind = timelineRowKind(row);
  if (kind === 'Fixed') return byWeekdays(row.shiftId, 'Fixed', date, context);
  if (kind === 'Removed') return byWeekdays(null, 'Removed', date, context);

  const patternId = row.rotationPatternId!;
  const pattern = context.patterns.get(patternId);
  const step = pattern
    ? rotationStepOn(pattern.steps, row.rotationAnchorDate ?? row.effectiveFrom, date)
    : null;
  // A pattern that is missing or has no days cannot happen under the foreign keys: an Off day.
  const shiftId = step?.shiftId ?? null;
  return {
    shiftId,
    isWorkDay: shiftId !== null,
    source: 'Rotation',
    rotationPatternId: patternId,
  };
}

function byWeekdays(
  shiftId: number | null,
  source: ScheduledDaySource,
  date: string,
  context: ScheduleContext,
): ScheduledDay {
  const weekday = weekdayOf(date);
  // Like the API: a shift that is not in the catalog decides nothing, so the business weekend does.
  const shift = shiftId === null ? undefined : context.shifts.get(shiftId);
  return {
    shiftId,
    isWorkDay: shift
      ? shift.workDays.includes(weekday)
      : !(context.weekendDays ?? NO_DAY).includes(weekday),
    source,
    rotationPatternId: null,
  };
}

/**
 * The working weekdays the existing day-off rules (`dayOffOn`, `classifyOvertimeDay`,
 * `countBonusDays`) should see for the day: on a rotation every weekday on a working step and none
 * on an Off step, so the cycle decides and the shift's own weekdays are ignored (D2); otherwise the
 * shift in force (null without one: the consumer's own no-shift rule applies, as before).
 */
export function dayRulesFor(
  day: ScheduledDay,
  shift: Pick<Shift, 'workDays'> | null | undefined,
): Pick<Shift, 'workDays'> | null {
  if (day.source === 'Rotation') {
    return { workDays: [...(day.isWorkDay ? EVERY_DAY : NO_DAY)] };
  }
  return shift ?? null;
}

/** "A 7d · B 7d" style summary of the steps (Off for a day-off step). */
export function describeSteps(
  steps: readonly Pick<RotationPatternStep, 'sequence' | 'shiftId' | 'days'>[],
  codeOf: (shiftId: number) => string,
): string {
  return ordered(steps)
    .map((s) => `${s.shiftId === null ? 'Off' : codeOf(s.shiftId)} ${s.days}d`)
    .join(' · ');
}

/** One day of a pattern preview. */
export interface RotationPreviewDay {
  date: string;
  /** Null: Off. */
  shiftId: number | null;
  /** 1-based step sequence. */
  sequence: number;
}

/** The days from `from` for `days` days, as the resolver sees them with the given anchor. */
export function rotationPreview(
  steps: readonly Pick<RotationPatternStep, 'sequence' | 'shiftId' | 'days'>[],
  anchor: string,
  from: string,
  days: number,
): RotationPreviewDay[] {
  const start = dayNumber(from);
  const result: RotationPreviewDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = isoFromDayNumber(start + i);
    const step = rotationStepOn(steps, anchor, date);
    if (!step) return [];
    result.push({ date, shiftId: step.shiftId, sequence: step.sequence });
  }
  return result;
}

/** yyyy-MM-dd of a day number. */
export function isoFromDayNumber(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

/** The API's limits of a rotation pattern (`RotationPattern` and its request validator). */
export const ROTATION_PATTERN_LIMITS = {
  codeMaxLength: 20,
  nameMaxLength: 60,
  maxSteps: 366,
  minStepDays: 1,
  maxStepDays: 90,
  maxCycleDays: 366,
} as const;

/** The API's messages for the `steps` field. */
export const ROTATION_STEP_MESSAGES = {
  noWorkingStep: 'Add at least one working step.',
  tooManySteps: `A cycle can have at most ${ROTATION_PATTERN_LIMITS.maxSteps} steps.`,
  stepDays: `Each step lasts ${ROTATION_PATTERN_LIMITS.minStepDays} to ${ROTATION_PATTERN_LIMITS.maxStepDays} days.`,
  cycleTooLong: `A cycle can be at most ${ROTATION_PATTERN_LIMITS.maxCycleDays} days.`,
  inactiveShift: 'Choose an active shift.',
} as const;

/**
 * The one `steps` message of the API's `RotationPattern.Validate`, first match wins: no steps, more
 * than 366 steps, a step outside 1–90 days, a cycle over 366 days, no working step, a step on no
 * real shift (an id ≤ 0). Null when the steps pass. Whether the shifts exist and are active is a
 * later check that needs the shift records.
 */
export function rotationStepsError(
  steps: readonly Pick<RotationPatternStep, 'shiftId' | 'days'>[],
): string | null {
  const m = ROTATION_STEP_MESSAGES;
  const L = ROTATION_PATTERN_LIMITS;
  if (steps.length === 0) return m.noWorkingStep;
  if (steps.length > L.maxSteps) return m.tooManySteps;
  const badDays = (days: number) =>
    !Number.isInteger(days) || days < L.minStepDays || days > L.maxStepDays;
  if (steps.some((s) => badDays(s.days))) return m.stepDays;
  if (cycleDaysOf(steps) > L.maxCycleDays) return m.cycleTooLong;
  if (steps.every((s) => s.shiftId === null)) return m.noWorkingStep;
  if (steps.some((s) => s.shiftId !== null && s.shiftId <= 0)) return m.inactiveShift;
  return null;
}
