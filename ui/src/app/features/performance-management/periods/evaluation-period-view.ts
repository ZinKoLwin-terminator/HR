import {
  EvaluationPeriod,
  EvaluationPeriodStatus,
  KpiFrequency,
  Scorecard,
} from '../../../core/models/kpi.models';
import { addDays, addMonths, diffInDays, endOfMonth } from '../../../shared/utilities/date.util';

/**
 * Pure helpers of the Evaluation periods screen: dates in words, scorecard progress per period,
 * the quick-fill slots, the form checks and the timeline geometry. The rules mirror the API's
 * `EvaluationPeriod` and `EvaluationPeriodRules`; the server still decides.
 */

export const PERIOD_NAME_MAX = 100;
/** The default submission window: the due date quick fill sets, after the end date. */
export const DEFAULT_SUBMISSION_DAYS = 14;

/** Period names are unique in a company regardless of case and outer spaces. */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// ---- What each status allows ----------------------------------------------------------------

/**
 * Whether a period can still be edited (Draft: every field; Active: name and due date). Completed
 * and Closed periods are read-only.
 */
export const canEditPeriod = (p: Pick<EvaluationPeriod, 'status'>): boolean =>
  p.status === 'Draft' || p.status === 'Active';

/** Only a Draft period can be deleted. */
export const canDeletePeriod = (p: Pick<EvaluationPeriod, 'status'>): boolean =>
  p.status === 'Draft';

/**
 * Company, type, dates and the HR review setting are fixed once the period is Active
 * (`EvaluationPeriod.CheckEdit`): only the name and the submission due date can change then.
 */
export const fieldsLocked = (status: EvaluationPeriodStatus | null): boolean =>
  status !== null && status !== 'Draft';

/** The edit rule in words, for the form note. Null when everything is editable. */
export function periodFormNotice(status: EvaluationPeriodStatus | null): string | null {
  return status === 'Active'
    ? 'This period is Active: only its name and submission due date can be changed. Company, type, dates and the HR review setting are fixed.'
    : null;
}

/** The lifecycle, with what each step means, in order. */
export const PERIOD_STEPS: readonly { status: EvaluationPeriodStatus; text: string }[] = [
  { status: 'Draft', text: 'Set up; KPIs can be assigned' },
  { status: 'Active', text: 'Results are recorded and submitted' },
  { status: 'Completed', text: 'Period ended; reviews finish' },
  { status: 'Closed', text: 'Locked; scores are final' },
];

export type PeriodCommand = 'activate' | 'complete' | 'close';

export interface PeriodCommandInfo {
  command: PeriodCommand;
  label: string;
  icon: string;
  title: string;
  message: (p: EvaluationPeriod) => string;
  confirmText: string;
  done: string;
  destructive: boolean;
}

const COMMANDS: Record<'Draft' | 'Active' | 'Completed', PeriodCommandInfo> = {
  Draft: {
    command: 'activate',
    label: 'Activate period',
    icon: 'play_circle',
    title: 'Activate this period?',
    message: (p) =>
      `"${p.name}" becomes Active: employees can enter and submit their results. Its company, type, dates and HR review setting can no longer be changed.`,
    confirmText: 'Activate',
    done: 'activated',
    destructive: false,
  },
  Active: {
    command: 'complete',
    label: 'Complete period',
    icon: 'task_alt',
    title: 'Complete this period?',
    message: (p) =>
      `"${p.name}" becomes Completed: results can no longer be entered or submitted (except on a scorecard a reviewer returns) and no KPIs can be assigned. Reviews can still be finished. It cannot be edited any more.`,
    confirmText: 'Complete',
    done: 'completed',
    destructive: false,
  },
  Completed: {
    command: 'close',
    label: 'Close period',
    icon: 'lock',
    title: 'Close this period?',
    message: (p) =>
      `"${p.name}" becomes final: nothing in it can be changed or reviewed afterwards. Every scorecard still in review or returned to the employee must be finished first. This cannot be undone.`,
    confirmText: 'Close period',
    done: 'closed',
    destructive: true,
  },
};

/** The next step of a period's lifecycle, or null once it is Closed. */
export function nextCommand(status: EvaluationPeriodStatus): PeriodCommandInfo | null {
  return status === 'Closed' ? null : COMMANDS[status];
}

// ---- Dates in words -------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parts = (iso: string) => ({
  y: Number(iso.slice(0, 4)),
  m: Number(iso.slice(5, 7)),
  d: Number(iso.slice(8, 10)),
});

/** "14 Jan 2027". */
export function longDate(iso: string): string {
  const { y, m, d } = parts(iso);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "1 Oct – 31 Dec 2026", or "1 Nov 2026 – 31 Jan 2027" across a year end. */
export function dateRange(start: string, end: string): string {
  const a = parts(start);
  const b = parts(end);
  return a.y === b.y
    ? `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`
    : `${longDate(start)} – ${longDate(end)}`;
}

/** Days in a period, both ends included. */
export const periodDays = (start: string, end: string): number => diffInDays(start, end) + 1;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Where a period stands against today, for the line under its dates. */
export function relativeText(p: EvaluationPeriod, today: string): string {
  if (today < p.startDate) {
    const n = diffInDays(today, p.startDate);
    return n === 1 ? 'Starts tomorrow' : `Starts in ${n} days`;
  }
  if (today <= p.endDate) {
    const left = diffInDays(today, p.endDate);
    return left === 0 ? 'Ends today' : `${plural(left, 'day')} left`;
  }
  return `Ended ${longDate(p.endDate)}`;
}

/** Day x of y while today is inside the period. */
export function periodProgress(
  p: Pick<EvaluationPeriod, 'startDate' | 'endDate'>,
  today: string,
): { day: number; total: number; left: number; pct: number } {
  const total = periodDays(p.startDate, p.endDate);
  const day = Math.min(Math.max(diffInDays(p.startDate, today) + 1, 0), total);
  return {
    day,
    total,
    left: Math.max(diffInDays(today, p.endDate), 0),
    pct: Math.round((day / total) * 1000) / 10,
  };
}

/** "14 days after the end", "on the end date", "5 days before the end". */
export function dueOffsetText(end: string, due: string): string {
  const n = diffInDays(end, due);
  if (n === 0) return 'on the end date';
  return n > 0 ? `${plural(n, 'day')} after the end` : `${plural(-n, 'day')} before the end`;
}

// ---- Scorecards per period ------------------------------------------------------------------

/**
 * The scorecard funnel of one period. Each stage counts the scorecards that have reached it:
 * Submitted includes those in review, approved, finalized or rejected (a Returned one waits for
 * the employee again, so it is not counted); Manager approved includes Finalized ones (without an
 * HR review the manager's approval finalizes).
 */
export interface ScorecardFunnel {
  assigned: number;
  submitted: number;
  approved: number;
  finalized: number;
  /** Average overall score of the finalized scorecards, one decimal; null when none has one. */
  averageScore: number | null;
}

const SUBMITTED = new Set([
  'Submitted',
  'Under Review',
  'Resubmitted',
  'Approved',
  'Finalized',
  'Rejected',
]);

export const EMPTY_FUNNEL: ScorecardFunnel = {
  assigned: 0,
  submitted: 0,
  approved: 0,
  finalized: 0,
  averageScore: null,
};

export function scorecardFunnels(
  scorecards: Pick<Scorecard, 'periodId' | 'status' | 'overallScore'>[],
): Map<number, ScorecardFunnel> {
  const byPeriod = new Map<number, ScorecardFunnel & { scoreSum: number; scored: number }>();
  for (const s of scorecards) {
    let f = byPeriod.get(s.periodId);
    if (!f) {
      f = { ...EMPTY_FUNNEL, scoreSum: 0, scored: 0 };
      byPeriod.set(s.periodId, f);
    }
    f.assigned++;
    if (SUBMITTED.has(s.status)) f.submitted++;
    if (s.status === 'Approved' || s.status === 'Finalized') f.approved++;
    if (s.status === 'Finalized') {
      f.finalized++;
      if (s.overallScore !== null) {
        f.scoreSum += s.overallScore;
        f.scored++;
      }
    }
  }
  const result = new Map<number, ScorecardFunnel>();
  for (const [id, f] of byPeriod) {
    result.set(id, {
      assigned: f.assigned,
      submitted: f.submitted,
      approved: f.approved,
      finalized: f.finalized,
      averageScore: f.scored ? Math.round((f.scoreSum / f.scored) * 10) / 10 : null,
    });
  }
  return result;
}

/** The Scorecards cell of the list: a line of text and, when there is one, a progress share. */
export function scorecardSummary(
  status: EvaluationPeriodStatus,
  f: ScorecardFunnel | null,
): { text: string; pct: number | null } {
  if (!f) return { text: '–', pct: null };
  if (f.assigned === 0) {
    return { text: status === 'Draft' ? 'Not started' : 'No scorecards', pct: null };
  }
  const share = (n: number) => Math.round((n / f.assigned) * 100);
  switch (status) {
    case 'Draft':
      return { text: `${plural(f.assigned, 'scorecard')} assigned`, pct: null };
    case 'Active':
      return { text: `${f.submitted} of ${f.assigned} submitted`, pct: share(f.submitted) };
    case 'Completed':
      return { text: `${f.finalized} of ${f.assigned} finalized`, pct: share(f.finalized) };
    case 'Closed':
      return {
        text:
          f.averageScore === null
            ? `${f.finalized} finalized`
            : `${f.finalized} finalized · avg ${f.averageScore.toFixed(1)}`,
        pct: share(f.finalized),
      };
  }
}

// ---- Quick fill ------------------------------------------------------------------------------

export interface PeriodSlot {
  /** "Q1", "H2", "Jan", "Year". */
  key: string;
  name: string;
  start: string;
  end: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The standard periods of a type in a year; Custom has none. */
export function periodSlots(type: KpiFrequency, year: number): PeriodSlot[] {
  const span = (key: string, name: string, firstMonth: number, months: number): PeriodSlot => {
    const start = `${year}-${pad(firstMonth)}-01`;
    return { key, name, start, end: endOfMonth(addMonths(start, months - 1)) };
  };
  switch (type) {
    case 'Monthly':
      return MONTHS.map((m, i) => span(m, `${m} ${year}`, i + 1, 1));
    case 'Quarterly':
      return [1, 2, 3, 4].map((q) => span(`Q${q}`, `${year} Q${q}`, q * 3 - 2, 3));
    case 'Half-Yearly':
      return [1, 2].map((h) => span(`H${h}`, `${year} H${h}`, h * 6 - 5, 6));
    case 'Yearly':
      return [span('Year', String(year), 1, 12)];
    case 'Custom':
      return [];
  }
}

/** True when the two date ranges share at least one day (both ends inclusive). */
export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string): boolean =>
  aStart <= bEnd && aEnd >= bStart;

/** Whether a slot is taken: a period of the same type overlaps it, or one already has its name. */
export function slotTaken(
  slot: PeriodSlot,
  type: KpiFrequency,
  others: EvaluationPeriod[],
): boolean {
  return others.some(
    (p) =>
      sameName(p.name, slot.name) ||
      (p.periodType === type && overlaps(slot.start, slot.end, p.startDate, p.endDate)),
  );
}

/**
 * The first free standard period of a type from today's on (the one a new period is prefilled
 * with), looking two years ahead. Null for Custom, or when every slot is taken.
 */
export function firstFreeSlot(
  type: KpiFrequency,
  today: string,
  others: EvaluationPeriod[],
): PeriodSlot | null {
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1, year + 2]) {
    const free = periodSlots(type, y).find((s) => s.end >= today && !slotTaken(s, type, others));
    if (free) return free;
  }
  return null;
}

/** The due date quick fill sets. */
export const defaultDueDate = (end: string): string => addDays(end, DEFAULT_SUBMISSION_DAYS);

// ---- Form checks -----------------------------------------------------------------------------

export interface PeriodFormValues {
  companyId: number | null;
  name: string;
  periodType: KpiFrequency;
  startDate: string | null;
  endDate: string | null;
  submissionDueDate: string | null;
}

export type PeriodField = keyof PeriodFormValues;

export type CheckTone = 'ok' | 'error' | 'warning' | 'info';

export interface PeriodCheck {
  tone: CheckTone;
  text: string;
}

export interface PeriodFormCheck {
  /** Blocking problems per field; `required` ones only show after Save. */
  errors: Partial<Record<PeriodField, { text: string; required?: boolean }>>;
  /** The period of the same type the dates clash with (the first by start date). */
  clash: EvaluationPeriod | null;
  /** The checklist of the Check panel. */
  checks: PeriodCheck[];
}

/**
 * Checks the form can make before saving, over the periods already loaded for the company (the
 * edited one left out): required fields, the date order, a unique name and no overlap with a period
 * of the same type. Like the server, the overlap is only checked when company, type or dates
 * changed from the saved period. A due date before the end date is allowed (late submission is
 * possible either way), so it is a warning, not an error.
 */
export function checkPeriodForm(
  v: PeriodFormValues,
  ctx: {
    others: EvaluationPeriod[];
    companyName: string;
    original: EvaluationPeriod | null;
  },
): PeriodFormCheck {
  const errors: PeriodFormCheck['errors'] = {};
  const checks: PeriodCheck[] = [];
  const name = v.name.trim();
  const company = ctx.companyName || 'this company';

  if (v.companyId === null) errors.companyId = { text: 'Choose a company', required: true };
  if (!name) errors.name = { text: 'Enter a period name', required: true };
  else if (name.length > PERIOD_NAME_MAX)
    errors.name = { text: `Use at most ${PERIOD_NAME_MAX} characters` };
  if (!v.startDate) errors.startDate = { text: 'Choose a start date', required: true };
  if (!v.endDate) errors.endDate = { text: 'Choose an end date', required: true };

  const datesOk = !!v.startDate && !!v.endDate && v.endDate > v.startDate;
  if (v.startDate && v.endDate && !datesOk) {
    errors.endDate = { text: 'Must be after the start date' };
    checks.push({ tone: 'error', text: 'The end date must be after the start date' });
  }

  // Overlap with a period of the same type.
  let clash: EvaluationPeriod | null = null;
  const o = ctx.original;
  const datesChanged =
    !o ||
    o.companyId !== v.companyId ||
    o.periodType !== v.periodType ||
    o.startDate !== v.startDate ||
    o.endDate !== v.endDate;
  if (datesOk && v.companyId !== null) {
    clash =
      ctx.others
        .filter(
          (p) =>
            p.periodType === v.periodType &&
            overlaps(v.startDate!, v.endDate!, p.startDate, p.endDate),
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id - b.id)[0] ?? null;
    if (clash && datesChanged) {
      errors.startDate = { text: `Overlaps ${clash.name}` };
      checks.push({
        tone: 'error',
        text: `Overlaps ${clash.name} (${dateRange(clash.startDate, clash.endDate)}). Periods of the same type can't overlap.`,
      });
    } else {
      clash = null;
      checks.push({ tone: 'ok', text: `No overlap with other ${v.periodType} periods` });
    }
  }

  // A unique name in the company.
  if (name && v.companyId !== null) {
    if (ctx.others.some((p) => sameName(p.name, name))) {
      errors.name = { text: `${name} already exists in ${company}` };
      checks.push({ tone: 'error', text: `${name} already exists in ${company}` });
    } else if (!errors.name) {
      checks.push({ tone: 'ok', text: `Name is unique in ${company}` });
    }
  }

  // The submission due date.
  const due = v.submissionDueDate;
  if (due && v.startDate && due < v.startDate) {
    errors.submissionDueDate = { text: 'Must be on or after the start date' };
    checks.push({ tone: 'error', text: 'The submission due date is before the period starts' });
  } else if (due && v.endDate && datesOk) {
    checks.push(
      due < v.endDate
        ? {
            tone: 'warning',
            text: `Submissions are due ${longDate(due)}, before the period ends. Employees usually submit after the end.`,
          }
        : {
            tone: 'ok',
            text: `Submissions due ${longDate(due)}, ${dueOffsetText(v.endDate, due)}`,
          },
    );
  } else if (!due) {
    checks.push({
      tone: 'info',
      text: 'No submission due date: no scorecard will be flagged late',
    });
  }

  return { errors, clash, checks };
}

// ---- Timeline geometry -----------------------------------------------------------------------

export interface TimelineWindow {
  start: string;
  end: string;
  days: number;
  months: { label: string; year: number | null; left: number }[];
}

/**
 * Two calendar years around today: from January of the year that was current six months ago, so
 * today always sits in the middle part of the window.
 */
export function timelineWindow(today: string): TimelineWindow {
  const year = Number(addMonths(today, -6).slice(0, 4));
  const start = `${year}-01-01`;
  const end = `${year + 1}-12-31`;
  const days = periodDays(start, end);
  const months = Array.from({ length: 24 }, (_, i) => {
    const first = addMonths(start, i);
    return {
      label: MONTHS[i % 12],
      year: i % 12 === 0 ? year + i / 12 : null,
      left: (diffInDays(start, first) / days) * 100,
    };
  });
  return { start, end, days, months };
}

/** Where a date range sits in a window, in percent; null when it is wholly outside. */
export function barGeometry(
  start: string,
  end: string,
  w: { start: string; end: string },
): { left: number; width: number } | null {
  if (end < w.start || start > w.end) return null;
  const days = periodDays(w.start, w.end);
  const from = start < w.start ? w.start : start;
  const to = end > w.end ? w.end : end;
  return {
    left: (diffInDays(w.start, from) / days) * 100,
    width: (periodDays(from, to) / days) * 100,
  };
}

/** Today's position in a window in percent, or null outside it. */
export function todayOffset(today: string, w: { start: string; end: string }): number | null {
  if (today < w.start || today > w.end) return null;
  return ((diffInDays(w.start, today) + 0.5) / periodDays(w.start, w.end)) * 100;
}
