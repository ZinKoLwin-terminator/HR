import { SalaryAssignment } from '../../../core/models/payroll.models';
import { addDays, diffInDays } from '../../../shared/utilities/date.util';

/** Why a salary row was added. Not an API field: it is written at the start of `remarks`. */
export type SalaryReason = 'Starting salary' | 'Annual revision' | 'Promotion' | 'Correction';

export const SALARY_REASONS: readonly SalaryReason[] = [
  'Starting salary',
  'Annual revision',
  'Promotion',
  'Correction',
];

/** Between the reason and the free text in `remarks`. */
export const REASON_SEPARATOR = ' · ';

/** The API's limit on `remarks` (reason included). */
export const REMARKS_MAX = 120;

export interface ParsedRemarks {
  reason: SalaryReason | null;
  note: string;
}

/** Splits `remarks` into a known reason at its start and the rest. */
export function parseRemarks(remarks: string | null | undefined): ParsedRemarks {
  const text = (remarks ?? '').trim();
  for (const reason of SALARY_REASONS) {
    if (text === reason) return { reason, note: '' };
    if (text.startsWith(reason + REASON_SEPARATOR)) {
      return { reason, note: text.slice(reason.length + REASON_SEPARATOR.length).trim() };
    }
  }
  return { reason: null, note: text };
}

/** `remarks` as saved: "Annual revision · note", the reason alone, or the note alone. */
export function composeRemarks(reason: SalaryReason | null, note: string): string {
  const rest = note.trim();
  if (!reason) return rest;
  return rest ? `${reason}${REASON_SEPARATOR}${rest}` : reason;
}

/** Room left for the note once the reason is in front of it. */
export function noteMaxLength(reason: SalaryReason | null): number {
  return reason ? REMARKS_MAX - reason.length - REASON_SEPARATOR.length : REMARKS_MAX;
}

export type SalaryState = 'Current' | 'Scheduled' | 'Past';

/** One salary row with what the list shows about it. */
export interface SalaryRow {
  assignment: SalaryAssignment;
  state: SalaryState;
  /** The employee's row before this one by date, if any. */
  previous: SalaryAssignment | null;
  /** Change against `previous` in percent (one decimal); null for a first salary. */
  changePercent: number | null;
  /** For the current row: the date of the employee's next scheduled row. */
  nextChange: string | null;
  reason: SalaryReason | null;
  note: string;
}

/** Rounds to one decimal, halves away from zero (as the API does). */
export function roundPercent(value: number): number {
  return (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;
}

export function changePercent(previous: number | null | undefined, basic: number): number | null {
  if (!previous || previous <= 0) return null;
  return roundPercent(((basic - previous) / previous) * 100);
}

/**
 * Every assignment with its state on `today`: the latest row on or before today is Current, later
 * rows are Scheduled, older ones Past. Ties on the date go to the higher id.
 */
export function buildRows(assignments: readonly SalaryAssignment[], today: string): SalaryRow[] {
  const byEmployee = new Map<number, SalaryAssignment[]>();
  for (const a of assignments) {
    const list = byEmployee.get(a.employeeId) ?? [];
    list.push(a);
    byEmployee.set(a.employeeId, list);
  }
  const rows: SalaryRow[] = [];
  for (const list of byEmployee.values()) {
    list.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id - b.id);
    let currentIndex = -1;
    list.forEach((a, i) => {
      if (a.effectiveFrom <= today) currentIndex = i;
    });
    const next = list.find((a) => a.effectiveFrom > today) ?? null;
    list.forEach((assignment, i) => {
      const previous = i > 0 ? list[i - 1] : null;
      const state: SalaryState =
        assignment.effectiveFrom > today ? 'Scheduled' : i === currentIndex ? 'Current' : 'Past';
      rows.push({
        assignment,
        state,
        previous,
        changePercent: changePercent(previous?.basicSalary, assignment.basicSalary),
        nextChange: state === 'Current' ? (next?.effectiveFrom ?? null) : null,
        ...parseRemarks(assignment.remarks),
      });
    });
  }
  return rows;
}

export interface SalaryKpis {
  /** Sum of current basic salaries. */
  monthlyBasic: number;
  /** Employees with a current salary. */
  withSalary: number;
  scheduled: number;
  /** Date of the earliest scheduled row. */
  nextScheduled: string | null;
  /** Average change of the rows effective this year (to today) that revise an earlier salary. */
  averageChange: number | null;
  revisions: number;
}

export function salaryKpis(rows: readonly SalaryRow[], today: string): SalaryKpis {
  const current = rows.filter((r) => r.state === 'Current');
  const scheduled = rows
    .filter((r) => r.state === 'Scheduled')
    .map((r) => r.assignment.effectiveFrom)
    .sort();
  const year = today.slice(0, 4);
  const changes = rows
    .filter(
      (r) =>
        r.changePercent !== null &&
        r.assignment.effectiveFrom.startsWith(year) &&
        r.assignment.effectiveFrom <= today,
    )
    .map((r) => r.changePercent as number);
  return {
    monthlyBasic: current.reduce((sum, r) => sum + r.assignment.basicSalary, 0),
    withSalary: current.length,
    scheduled: scheduled.length,
    nextScheduled: scheduled[0] ?? null,
    averageChange: changes.length
      ? roundPercent(changes.reduce((sum, c) => sum + c, 0) / changes.length)
      : null,
    revisions: changes.length,
  };
}

/** 0–100 within the band, clamped; 0 when the band has no width. */
export function bandPosition(basic: number, min: number, max: number): number {
  if (!(max > min)) return 0;
  return Math.min(100, Math.max(0, Math.round(((basic - min) / (max - min)) * 100)));
}

export function inBand(basic: number, min: number, max: number): boolean {
  return basic >= min && basic <= max;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1 Dec 2026", or "1 Dec" without the year. */
export function dayMonth(iso: string, withYear = true): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return withYear ? `${d} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]}`;
}

/** "today", "5 days ago", "in 8 days", "2 months ago", "3 years ago". */
export function relativeDate(iso: string, today: string): string {
  const days = diffInDays(today, iso);
  if (days === 0) return 'today';
  const past = days < 0;
  const n = Math.abs(days);
  let text: string;
  if (n === 1) text = '1 day';
  else if (n < 45) text = `${n} days`;
  else if (n < 365) text = `${Math.round(n / 30.4)} months`;
  else {
    const years = Math.round(n / 365);
    text = years === 1 ? '1 year' : `${years} years`;
  }
  return past ? (n === 1 ? 'yesterday' : `${text} ago`) : n === 1 ? 'tomorrow' : `in ${text}`;
}

/** "40.7M", "850K", "900" for the payroll tile. */
export function compactAmount(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${trim(value / 1_000_000_000)}B`;
  if (abs >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (abs >= 1_000) return `${trim(value / 1_000)}K`;
  return String(Math.round(value));
}

function trim(value: number): string {
  return value.toFixed(1).replace(/\.0$/, '');
}

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** "1,234,500" (up to two decimals, no currency). */
export function amount(value: number): string {
  return NUMBER.format(value);
}

/** "+7.7%", "–3.0%", "0%". */
export function percentText(value: number): string {
  if (value === 0) return '0%';
  return `${value > 0 ? '+' : '–'}${Math.abs(value).toFixed(1)}%`;
}

/** The last day the row before applies when a row starts on `date`. */
export function dayBefore(date: string): string {
  return addDays(date, -1);
}
