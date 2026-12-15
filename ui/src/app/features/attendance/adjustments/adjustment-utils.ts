import { AttendanceAdjustment, Shift } from '../../../core/models/attendance.models';
import { minutesBetween } from '../../../core/utilities/attendance-calc';
import { formatDuration } from '../../../shared/utilities/date.util';

/** Quick picks for the reason of a new request. */
export const ADJUSTMENT_REASONS = [
  'Forgot to check in',
  'Forgot to check out',
  'Device was offline',
  'Working off site',
  'Medical appointment',
] as const;

export function adjustmentRef(a: Pick<AttendanceAdjustment, 'id'>): string {
  return `ADJ-${String(a.id).padStart(4, '0')}`;
}

type Times = Pick<
  AttendanceAdjustment,
  | 'currentCheckIn'
  | 'currentCheckOut'
  | 'requestedCheckIn'
  | 'requestedCheckOut'
  | 'requestedStatus'
>;

/** The shift rules needed to tell whether a check-in is late. */
export type LateRule = Pick<Shift, 'startTime' | 'graceMinutes'>;

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** "41 min", "1h 05m"; signed with + / − when asked. */
export function minutesLabel(minutes: number, signed = false): string {
  const size = Math.abs(minutes);
  const text = size < 60 ? `${size} min` : formatDuration(size);
  return signed ? `${minutes < 0 ? '−' : '+'}${text}` : text;
}

/** Time between check-in and check-out (rolls over midnight); null when either is missing. */
export function timeAtWork(checkIn: string | null, checkOut: string | null): number | null {
  return checkIn && checkOut ? minutesBetween(checkIn, checkOut) : null;
}

/** One line of a correction: what was recorded, what is asked for, and a short note. */
export interface AdjustmentChange {
  label: 'Check-in' | 'Check-out' | 'Time at work' | 'Status';
  recorded: string;
  requested: string;
  changed: boolean;
  /** "−41 min", "no change" or "added"; empty when there is nothing to say. */
  note: string;
}

/**
 * Check-in, check-out and time at work (always), then the status (when one is set). An empty
 * requested time keeps the recorded one.
 */
export function adjustmentChanges(a: Times): AdjustmentChange[] {
  const time = (
    label: 'Check-in' | 'Check-out',
    current: string | null,
    wanted: string | null,
  ): AdjustmentChange => {
    const missing = label === 'Check-in' ? 'no check-in' : 'no check-out';
    const changed = !!wanted && wanted !== current;
    return {
      label,
      recorded: current ?? missing,
      requested: wanted ?? current ?? missing,
      changed,
      note: !changed
        ? 'no change'
        : current
          ? minutesLabel(toMinutes(wanted) - toMinutes(current), true)
          : 'added',
    };
  };
  const before = timeAtWork(a.currentCheckIn, a.currentCheckOut);
  const after = timeAtWork(
    a.requestedCheckIn ?? a.currentCheckIn,
    a.requestedCheckOut ?? a.currentCheckOut,
  );
  const lines: AdjustmentChange[] = [
    time('Check-in', a.currentCheckIn, a.requestedCheckIn),
    time('Check-out', a.currentCheckOut, a.requestedCheckOut),
    {
      label: 'Time at work',
      recorded: before === null ? '—' : formatDuration(before),
      requested: after === null ? '—' : formatDuration(after),
      changed: before !== after,
      note: '',
    },
  ];
  if (a.requestedStatus) {
    lines.push({
      label: 'Status',
      recorded: 'From the times',
      requested: a.requestedStatus,
      changed: true,
      note: '',
    });
  }
  return lines;
}

export type EffectKind =
  'new-record' | 'missing-in' | 'missing-out' | 'late-removed' | 'late-added' | 'status' | 'worked';

/** What approving a request does to the day, as short labels. */
export interface AdjustmentEffect {
  kind: EffectKind;
  label: string;
}

/**
 * The effects of a request: a missing punch filled, a late mark removed or added (needs the
 * shift), a status set, or the change in time at work (only when both days are complete and no
 * status is set). `noRecord`: the day has no attendance record yet, so approving creates it: only
 * "Creates the attendance record" is shown then (with the status chip), no missing punches.
 */
export function adjustmentEffects(
  a: Times,
  shift: LateRule | null,
  noRecord = false,
): AdjustmentEffect[] {
  const effects: AdjustmentEffect[] = [];
  const newIn = a.requestedCheckIn ?? a.currentCheckIn;
  const newOut = a.requestedCheckOut ?? a.currentCheckOut;
  if (noRecord) {
    // Nothing is missing from a record that does not exist yet: approval creates it.
    effects.push({ kind: 'new-record', label: 'Creates the attendance record' });
  } else {
    if (!a.currentCheckIn && newIn) effects.push({ kind: 'missing-in', label: 'Missing check-in' });
    if (!a.currentCheckOut && newOut) {
      effects.push({ kind: 'missing-out', label: 'Missing check-out' });
    }
  }
  if (shift && a.currentCheckIn && newIn) {
    const lateAfter = toMinutes(shift.startTime) + shift.graceMinutes;
    const wasLate = toMinutes(a.currentCheckIn) > lateAfter;
    const isLate = toMinutes(newIn) > lateAfter;
    if (wasLate && !isLate) effects.push({ kind: 'late-removed', label: 'Removes late mark' });
    if (!wasLate && isLate) effects.push({ kind: 'late-added', label: 'Adds a late mark' });
  }
  if (a.requestedStatus) {
    effects.push({
      kind: 'status',
      label:
        a.requestedStatus === 'Half Day' ? 'Half day' : `Marks ${a.requestedStatus.toLowerCase()}`,
    });
  } else {
    const before = timeAtWork(a.currentCheckIn, a.currentCheckOut);
    const after = timeAtWork(newIn, newOut);
    if (before !== null && after !== null && before !== after) {
      effects.push({ kind: 'worked', label: `${minutesLabel(after - before, true)} worked` });
    }
  }
  return effects;
}
