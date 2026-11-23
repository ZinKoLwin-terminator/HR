import { WEEKDAYS, describeWorkDays } from '../../../core/constants/weekdays';

/** Minutes in a day. */
export const DAY_MINUTES = 24 * 60;

/** Colours offered for a shift (calendar, bars and day chips). */
export const SHIFT_COLORS: readonly string[] = [
  '#0f3d64',
  '#0f9d76',
  '#14b8a6',
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#d97706',
  '#64748b',
];

/** "HH:mm" → minutes after midnight; NaN for an empty or malformed value. */
export function toMinutes(time: string | null | undefined): number {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : Number.NaN;
}

/** A shift ends the next day when its end time is not after its start time. */
export function isOvernight(start: string, end: string): boolean {
  const s = toMinutes(start);
  const e = toMinutes(end);
  return !Number.isNaN(s) && !Number.isNaN(e) && e <= s;
}

/** Minutes from start to end (across midnight for an overnight shift). */
export function scheduledMinutes(start: string, end: string): number {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e)) {
    return 0;
  }
  return e > s ? e - s : e + DAY_MINUTES - s;
}

/** Scheduled time minus the unpaid break (never negative). */
export function workMinutes(start: string, end: string, breakMinutes: number): number {
  return Math.max(0, scheduledMinutes(start, end) - (Number(breakMinutes) || 0));
}

/** 510 → "8h 30m", 480 → "8h", 45 → "45m". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** Adds minutes to "HH:mm", wrapping past midnight ("06:00" + 10 → "06:10"). */
export function addMinutes(time: string, minutes: number): string {
  const total = (((toMinutes(time) + minutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** A piece of a shift on a 0–24 h axis, in percent. */
export interface DaySegment {
  left: number;
  width: number;
  /** The piece that continues from the previous day (overnight shift, morning part). */
  carried: boolean;
}

/** One segment for a same-day shift, two (evening and next morning) for an overnight one. */
export function daySegments(start: string, end: string): DaySegment[] {
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (Number.isNaN(s) || Number.isNaN(e)) {
    return [];
  }
  const pct = (m: number) => (m / DAY_MINUTES) * 100;
  if (e > s) {
    return [{ left: pct(s), width: pct(e - s), carried: false }];
  }
  const pieces: DaySegment[] = [];
  if (e > 0) pieces.push({ left: 0, width: pct(e), carried: true });
  pieces.push({ left: pct(s), width: pct(DAY_MINUTES - s), carried: false });
  return pieces;
}

/** "Mon – Sat" style summary (spaced en dash), or a comma list. */
export function workDaysLabel(days: readonly number[]): string {
  return describeWorkDays(days).replace('–', ' – ');
}

/** "Mon – Sat · 6 days a week". */
export function workDaysSentence(days: readonly number[]): string {
  if (!days.length) {
    return 'No working days chosen';
  }
  if (days.length === 7) {
    return 'Every day · 7 days a week';
  }
  return `${workDaysLabel(days)} · ${days.length} day${days.length === 1 ? '' : 's'} a week`;
}

/** Monday-first weekday letters for the day chips. */
export const DAY_LETTERS = WEEKDAYS.map((d) => ({
  value: d.value,
  letter: d.short[0],
  short: d.short,
  label: d.label,
}));

/** Readable text colour (dark or white) on a background colour. */
export function contrastText(hex: string): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!match) return '#fff';
  const n = parseInt(match[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#0f172a' : '#fff';
}

/** Hours of the day (0–24) covered by at least one of the shifts, and the uncovered ranges. */
export function coverage(shifts: readonly { startTime: string; endTime: string }[]): {
  hours: number;
  gaps: { from: string; to: string }[];
} {
  const covered = new Array<boolean>(DAY_MINUTES).fill(false);
  for (const shift of shifts) {
    const s = toMinutes(shift.startTime);
    const len = scheduledMinutes(shift.startTime, shift.endTime);
    if (Number.isNaN(s)) continue;
    for (let i = 0; i < len; i++) covered[(s + i) % DAY_MINUTES] = true;
  }
  const gaps: { from: number; to: number }[] = [];
  for (let m = 0; m < DAY_MINUTES; m++) {
    if (covered[m]) continue;
    const last = gaps[gaps.length - 1];
    if (last && last.to === m) last.to = m + 1;
    else gaps.push({ from: m, to: m + 1 });
  }
  // A gap running through midnight is one range (e.g. 23:00 – 06:00).
  if (gaps.length > 1 && gaps[0].from === 0 && gaps[gaps.length - 1].to === DAY_MINUTES) {
    const tail = gaps.pop()!;
    gaps[0] = { from: tail.from, to: gaps[0].to + DAY_MINUTES };
  }
  const fmt = (m: number) => addMinutes('00:00', m % DAY_MINUTES);
  const coveredMinutes = covered.filter(Boolean).length;
  return {
    hours: Math.round((coveredMinutes / 60) * 10) / 10,
    gaps: gaps.map((g) => ({ from: fmt(g.from), to: fmt(g.to) })),
  };
}
