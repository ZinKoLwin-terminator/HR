import { dayOfWeek } from '../../shared/utilities/date.util';
import { AttendanceStatus, Holiday, Shift } from '../models/attendance.models';
import { HalfDayPeriod } from '../models/leave.models';
import { holidayAppliesTo } from './holiday-scope';

export interface DerivedAttendance {
  status: AttendanceStatus;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
}

type ShiftRules = Pick<
  Shift,
  'startTime' | 'endTime' | 'breakMinutes' | 'graceMinutes' | 'isNightShift' | 'secondHalfStart'
>;

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** Minutes after the scheduled end before overtime starts counting, when no policy says otherwise. */
export const OVERTIME_THRESHOLD_MINUTES = 30;
/** Worked time below this (with a check-out) is treated as a half day. */
export const HALF_DAY_MAX_MINUTES = 240;

const MINUTES_PER_DAY = 1440;

/** Statuses that never carry late or early-leave minutes, whatever the recorded times are. */
const NEVER_LATE: readonly AttendanceStatus[] = [
  'Present',
  'Absent',
  'On Leave',
  'Holiday',
  'Weekend',
];

/** True when the shift ends on the day after it starts. */
export function runsOvernight(
  shift: Pick<Shift, 'startTime' | 'endTime' | 'isNightShift'>,
): boolean {
  return shift.isNightShift && toMinutes(shift.endTime) <= toMinutes(shift.startTime);
}

/**
 * When the employee is due, in minutes from midnight of the day the shift starts (above 1440 after
 * midnight): the start of the shift, or of its second half for approved morning leave.
 */
export function expectedStartMinutes(
  shift: Pick<Shift, 'startTime' | 'endTime' | 'isNightShift' | 'secondHalfStart'>,
  leaveHalf: HalfDayPeriod | null = null,
): number {
  const start = toMinutes(shift.startTime);
  if (leaveHalf !== 'Morning') {
    return start;
  }
  if (shift.secondHalfStart) {
    const second = toMinutes(shift.secondHalfStart);
    return second < start && runsOvernight(shift) ? second + MINUTES_PER_DAY : second;
  }
  const end = toMinutes(shift.endTime) + (runsOvernight(shift) ? MINUTES_PER_DAY : 0);
  return start + Math.floor((end - start) / 2);
}

/** The check-in on the same axis: after midnight on an overnight shift belongs to the night before. */
function arrivalMinutes(
  shift: Pick<Shift, 'startTime' | 'endTime' | 'isNightShift'>,
  checkIn: string,
): number {
  const at = toMinutes(checkIn);
  return runsOvernight(shift) && at < toMinutes(shift.endTime) ? at + MINUTES_PER_DAY : at;
}

/** Minutes late for a check-in: 0 within the grace period, otherwise counted from when due. */
export function lateMinutesFor(
  shift: Pick<Shift, 'startTime' | 'endTime' | 'isNightShift' | 'graceMinutes' | 'secondHalfStart'>,
  checkIn: string,
  leaveHalf: HalfDayPeriod | null = null,
): number {
  const due = expectedStartMinutes(shift, leaveHalf);
  const late = arrivalMinutes(shift, checkIn) - due;
  return late > shift.graceMinutes ? late : 0;
}

/**
 * Sample attendance rules, shared by check-in/out, adjustments and the data generator:
 *  - Late: checked in after start + grace; late minutes are counted from the shift start.
 *  - Worked = (check-out − check-in) − break; half-day when worked < 4 h.
 *  - Early leave: minutes before the scheduled end. Overtime: minutes after the end when more
 *    than the punch threshold of the overtime policy (30 by default). Shown only, never paid.
 * Night shifts roll the end (and a check-out earlier than check-in) into the next day; a check-in
 * after midnight and before the end is late for the night before.
 * A requested status that is not a late one (e.g. Present) clears the late and early minutes.
 * `leaveHalf`: the half of the day on approved leave; after morning leave, late counts from the
 * second half of the shift.
 */
export function deriveAttendance(
  shift: ShiftRules,
  checkIn: string | null,
  checkOut: string | null,
  forcedStatus?: AttendanceStatus | null,
  leaveHalf: HalfDayPeriod | null = null,
  overtimeThreshold = OVERTIME_THRESHOLD_MINUTES,
): DerivedAttendance {
  if (!checkIn) {
    return {
      status: forcedStatus ?? 'Absent',
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    };
  }
  const start = toMinutes(shift.startTime);
  let end = toMinutes(shift.endTime);
  if (shift.isNightShift && end <= start) {
    end += MINUTES_PER_DAY;
  }
  const inAt = arrivalMinutes(shift, checkIn);
  const excused = forcedStatus != null && NEVER_LATE.includes(forcedStatus);
  const late = excused ? 0 : lateMinutesFor(shift, checkIn, leaveHalf);

  if (!checkOut) {
    return {
      status: forcedStatus ?? (late > 0 ? 'Late' : 'Present'),
      workedMinutes: 0,
      lateMinutes: late,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  let outAt = toMinutes(checkOut);
  if (outAt < inAt) {
    outAt += MINUTES_PER_DAY; // crossed midnight
  }
  const grossMinutes = outAt - inAt;
  const halfDay =
    forcedStatus === 'Half Day' ||
    (forcedStatus == null && grossMinutes - shift.breakMinutes < HALF_DAY_MAX_MINUTES);
  const worked = Math.max(0, grossMinutes - (halfDay ? 0 : shift.breakMinutes));
  const after = outAt - end;
  return {
    status: forcedStatus ?? (halfDay ? 'Half Day' : late > 0 ? 'Late' : 'Present'),
    workedMinutes: worked,
    lateMinutes: late,
    earlyLeaveMinutes: halfDay || excused ? 0 : Math.max(0, end - outAt),
    overtimeMinutes: after > overtimeThreshold ? after : 0,
  };
}

/** Why a date is not a working day for an employee: a holiday, or not one of the shift's days. */
export interface DayOff {
  status: 'Holiday' | 'Weekend';
  /** The holiday on that date, when there is one. */
  holiday: Pick<Holiday, 'name' | 'type'> | null;
}

/**
 * Same rule as the API's punch handler: a holiday on the date that applies to the employee's
 * company wins (see {@link holidayAppliesTo}), then the shift's working days decide (no shift:
 * every day is a working day). Working on a day off is recorded as Present, with no late or
 * early-leave minutes. Returns null on a working day.
 *
 * `shift` is the day's working-weekday rule: pass `dayRulesFor(day, shift)` from
 * `shift-rotation.ts`, so on a rotation the cycle decides (an Off step is a Weekend, a working step
 * works any weekday) and the shift's own weekdays are ignored.
 */
export function dayOffOn(
  date: string,
  shift: Pick<Shift, 'workDays'> | null | undefined,
  holidays: readonly Pick<Holiday, 'date' | 'name' | 'type' | 'companyId'>[],
  companyId: number | null | undefined,
): DayOff | null {
  const holiday = holidays.find((h) => h.date === date && holidayAppliesTo(h, companyId));
  if (holiday) {
    return { status: 'Holiday', holiday: { name: holiday.name, type: holiday.type } };
  }
  return shift && !shift.workDays.includes(dayOfWeek(date))
    ? { status: 'Weekend', holiday: null }
    : null;
}

/** Minutes between two HH:mm times (rolls over midnight when end < start). */
export function minutesBetween(start: string, end: string): number {
  const diff = toMinutes(end) - toMinutes(start);
  return diff >= 0 ? diff : diff + 1440;
}
