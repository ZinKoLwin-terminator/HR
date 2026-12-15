import { RotationPatternStep, Shift } from '../../../core/models/attendance.models';
import {
  resolveScheduledDay,
  scheduleContext,
  weekdayOf,
} from '../../../core/utilities/shift-rotation';
import { addDays } from '../../../shared/utilities/date.util';

/** Longest code and name the API accepts. */
export const PATTERN_CODE_MAX = 20;
export const PATTERN_NAME_MAX = 60;

/**
 * A free code for a copy: `CODE-2`, `CODE-3`, … (shortened to fit 20 characters), compared without
 * regard to case like the server's uniqueness check.
 */
export function copyCode(code: string, taken: readonly string[]): string {
  const used = new Set(taken.map((c) => c.toUpperCase()));
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`;
    const candidate = `${code.slice(0, PATTERN_CODE_MAX - suffix.length)}${suffix}`.toUpperCase();
    if (!used.has(candidate)) return candidate;
  }
  return '';
}

/** "Name (copy)", shortened to fit 60 characters. */
export function copyName(name: string): string {
  const suffix = ' (copy)';
  return `${name.slice(0, PATTERN_NAME_MAX - suffix.length)}${suffix}`;
}

/** One cell of the preview grid. */
export interface PreviewCell {
  date: string;
  /** Day of the month. */
  day: number;
  shift: Pick<Shift, 'id' | 'code' | 'name' | 'color'> | null;
  /** The anchor: the cycle's first day. */
  isAnchor: boolean;
}

/**
 * Four weeks (Monday first) around the cycle start, worked out with the same resolver the
 * schedules and attendance rules use: a rotation row starting on the grid's first day, anchored on
 * `anchor`. Days before the anchor count backwards through the cycle. Empty while the steps are not
 * usable (no days).
 */
export function previewWeeks(
  steps: readonly Pick<RotationPatternStep, 'sequence' | 'shiftId' | 'days'>[],
  anchor: string,
  shifts: readonly Pick<Shift, 'id' | 'code' | 'name' | 'color' | 'workDays'>[],
  weeks = 4,
): PreviewCell[][] {
  if (!steps.length || steps.some((s) => !(s.days >= 1))) return [];
  const monday = addDays(anchor, -((weekdayOf(anchor) + 6) % 7));
  const context = scheduleContext([{ id: 0, steps }], shifts);
  const row = {
    id: 1,
    effectiveFrom: monday,
    shiftId: null,
    rotationPatternId: 0,
    rotationAnchorDate: anchor,
  };
  const byId = new Map(shifts.map((s) => [s.id, s]));
  const result: PreviewCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const week: PreviewCell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = addDays(monday, w * 7 + d);
      const { shiftId } = resolveScheduledDay([row], null, date, context);
      week.push({
        date,
        day: Number(date.slice(8, 10)),
        shift:
          shiftId === null
            ? null
            : (byId.get(shiftId) ?? {
                id: shiftId,
                code: `#${shiftId}`,
                name: `Shift #${shiftId}`,
                color: '#64748b',
              }),
        isAnchor: date === anchor,
      });
    }
    result.push(week);
  }
  return result;
}
