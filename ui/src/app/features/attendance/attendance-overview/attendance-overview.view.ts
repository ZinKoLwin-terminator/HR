import { AttendanceTrendDay, DepartmentAttendance } from '../../../core/models/attendance.models';
import { dayOfWeek, formatDuration, parseIsoDate } from '../../../shared/utilities/date.util';

/** Pure view helpers for the attendance dashboard: rates, bar segments and chart columns. */

export type AttendanceKind = 'present' | 'late' | 'half' | 'leave' | 'absent';

export interface Segment {
  kind: AttendanceKind;
  label: string;
  count: number;
  /** Share of the bar (or column) in percent. */
  percent: number;
}

/** Display order of the stacked bars, left to right (or bottom to top). */
export const ATTENDANCE_KINDS: readonly { kind: AttendanceKind; label: string }[] = [
  { kind: 'present', label: 'Present' },
  { kind: 'late', label: 'Late' },
  { kind: 'half', label: 'Half day' },
  { kind: 'leave', label: 'On leave' },
  { kind: 'absent', label: 'Absent' },
];

type Counts = Pick<AttendanceTrendDay, 'present' | 'late' | 'halfDay' | 'absent' | 'onLeave'>;

const countOf = (c: Counts, kind: AttendanceKind): number => {
  switch (kind) {
    case 'present':
      return c.present;
    case 'late':
      return c.late;
    case 'half':
      return c.halfDay;
    case 'leave':
      return c.onLeave;
    case 'absent':
      return c.absent;
  }
};

/** Present (on time), late or half day: everyone who checked in. */
export const checkedInOf = (c: Counts): number => c.present + c.late + c.halfDay;

/** Scheduled people not on approved leave: those expected to check in. */
export const expectedOf = (c: Counts & { scheduled: number }): number =>
  Math.max(0, c.scheduled - c.onLeave);

/** Checked in ÷ expected, as a whole percent; `null` when nobody was expected. */
export function attendanceRate(c: Counts & { scheduled: number }): number | null {
  const expected = expectedOf(c);
  return expected > 0 ? Math.round((checkedInOf(c) / expected) * 100) : null;
}

/** Non-empty segments of a stacked bar, each `count / scale` of its length. */
export function segmentsOf(c: Counts, scale: number): Segment[] {
  return ATTENDANCE_KINDS.map(({ kind, label }) => {
    const count = countOf(c, kind);
    return { kind, label, count, percent: scale > 0 ? (count / scale) * 100 : 0 };
  }).filter((s) => s.count > 0);
}

export interface DepartmentRow {
  id: number;
  name: string;
  checkedIn: number;
  total: number;
  /** Scaled to the largest department, so bar lengths compare headcounts. */
  segments: Segment[];
  label: string;
}

export function departmentRows(departments: readonly DepartmentAttendance[]): DepartmentRow[] {
  const largest = Math.max(0, ...departments.map((d) => d.total));
  return departments.map((d) => {
    const checkedIn = checkedInOf(d);
    const parts = segmentsOf(d, d.total)
      .map((s) => `${s.count} ${s.label.toLowerCase()}`)
      .join(', ');
    return {
      id: d.departmentId,
      name: d.department,
      checkedIn,
      total: d.total,
      segments: segmentsOf(d, largest),
      label: `${d.department}: ${checkedIn} of ${d.total} checked in${parts ? ` (${parts})` : ''}`,
    };
  });
}

const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export interface TrendColumn {
  date: string;
  weekday: string;
  day: number;
  scheduled: number;
  /** Column height as a percent of the busiest day. */
  height: number;
  /** Bottom to top, each a percent of the column. */
  segments: Segment[];
  rate: number | null;
  selected: boolean;
  label: string;
}

export function trendColumns(
  trend: readonly AttendanceTrendDay[],
  selected: string,
  formatDay: (date: string) => string,
): TrendColumn[] {
  const busiest = Math.max(0, ...trend.map((t) => t.scheduled));
  return trend.map((t) => {
    const rate = attendanceRate(t);
    const parts = segmentsOf(t, t.scheduled)
      .map((s) => `${s.count} ${s.label.toLowerCase()}`)
      .join(', ');
    return {
      date: t.date,
      weekday: WEEKDAY_LETTERS[dayOfWeek(t.date)],
      day: parseIsoDate(t.date).getDate(),
      scheduled: t.scheduled,
      height: busiest > 0 ? (t.scheduled / busiest) * 100 : 0,
      segments: segmentsOf(t, t.scheduled),
      rate,
      selected: t.date === selected,
      label:
        t.scheduled > 0
          ? `${formatDay(t.date)}: ${t.scheduled} scheduled, ${parts}` +
            (rate === null ? '' : `, ${rate}% checked in`)
          : `${formatDay(t.date)}: nobody scheduled`,
    };
  });
}

/** The latest day before `date` on which somebody was scheduled. */
export function latestScheduledBefore(
  trend: readonly AttendanceTrendDay[],
  date: string,
): string | null {
  const earlier = trend.filter((t) => t.date < date && t.scheduled > 0);
  return earlier.at(-1)?.date ?? null;
}

/** "34 min" under an hour, "1h 09m" from an hour. */
export const delayLabel = (minutes: number): string =>
  minutes >= 60 ? formatDuration(minutes) : `${minutes} min`;

export const isWeekend = (date: string): boolean => [0, 6].includes(dayOfWeek(date));
