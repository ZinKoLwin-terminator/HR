import { Gender } from '../../../core/models/employee.models';
import { LeaveType } from '../../../core/models/leave.models';

/** Colours offered for a leave type (calendar chips, code tiles and usage bars). */
export const LEAVE_COLORS: readonly string[] = [
  '#3f6fd8',
  '#0f9d76',
  '#14b8a6',
  '#d84a3f',
  '#c77700',
  '#c2408f',
  '#8a4fd1',
  '#6b7280',
];

/** Who may take a leave type: `null` is everyone. */
export const ELIGIBILITY_OPTIONS: readonly { value: Gender | null; label: string }[] = [
  { value: null, label: 'Everyone' },
  { value: 'Female', label: 'Women only' },
  { value: 'Male', label: 'Men only' },
];

export function eligibilityLabel(gender: Gender | null): string {
  return ELIGIBILITY_OPTIONS.find((o) => o.value === gender)?.label ?? 'Everyone';
}

/** "Up to 10 days at a time", or "All at once if needed" when one request may use the whole year. */
export function longestRequestText(type: LeaveType): string {
  return type.maxConsecutiveDays >= type.defaultDaysPerYear
    ? 'All at once if needed'
    : `Up to ${type.maxConsecutiveDays} day${type.maxConsecutiveDays === 1 ? '' : 's'} at a time`;
}

/** List order: active first, then paid, then open to everyone, then as created. */
export function compareLeaveTypes(a: LeaveType, b: LeaveType): number {
  return (
    Number(a.status !== 'Active') - Number(b.status !== 'Active') ||
    Number(!a.isPaid) - Number(!b.isPaid) ||
    Number(a.eligibleGender !== null) - Number(b.eligibleGender !== null) ||
    a.id - b.id
  );
}

/** A light tint of a colour, for code tiles on the list. */
export function tint(color: string, percent = 12): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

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
