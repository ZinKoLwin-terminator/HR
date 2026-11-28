import { Scorecard, ScorecardDetail, ScorecardItem } from '../../../core/models/kpi.models';
import { kpiAchievement, kpiWeightedScore } from '../../../core/utilities/kpi-calculation';
import { firstName, longDate, shortDate } from '../assignments/assignment-view';
import { num, withUnit } from '../templates/kpi-template-view';

/**
 * View arithmetic of the employee's My KPIs and My scorecard pages: how a KPI is scored in plain
 * words, the preview of what a typed result scores, the progress of a scorecard and the banner
 * that says what to do next. Pure functions, so the pages stay thin and the rules are tested once.
 * Every preview mirrors the server's calculator and is labelled as such; the server's figures win.
 */

// ---- How a KPI is scored, in plain words ----------------------------------------------------

type RuleFields = Pick<
  ScorecardItem,
  | 'scoringMethod'
  | 'direction'
  | 'maxAchievementPct'
  | 'maxRating'
  | 'rangeMin'
  | 'rangeMax'
  | 'unit'
>;

export interface PlainRule {
  icon: string;
  text: string;
}

const upTo = (cap: number | null): string => (cap === null ? '' : `, up to ${num(cap)}%`);

/**
 * "Lower is better. Hitting the target scores 100%, up to 120%.", "Enter a rating from 0 to 5.
 * 5 scores 100%.", "2 to 4 hours scores 100%; more or less scores less."
 */
export function plainRule(item: RuleFields): PlainRule {
  switch (item.scoringMethod) {
    case 'Rating Based': {
      const max = num(item.maxRating ?? 5);
      return { icon: 'star', text: `Enter a rating from 0 to ${max}. ${max} scores 100%.` };
    }
    case 'Boolean':
      return { icon: 'check', text: 'Done scores 100%; not done scores 0%.' };
    case 'Range Based':
      return {
        icon: 'sync_alt',
        text: `${num(item.rangeMin ?? 0)} to ${withUnit(item.rangeMax ?? 0, inputUnit(item))} scores 100%; ${isTime(item.unit) ? 'faster or slower' : 'more or less'} scores less.`,
      };
    default:
      switch (item.direction) {
        case 'Lower Is Better':
          return {
            icon: 'arrow_downward',
            text: `Lower is better. Hitting the target scores 100%${upTo(item.maxAchievementPct)}.`,
          };
        case 'Exact Target':
          return {
            icon: 'adjust',
            text: `Closest to the target is best. Hitting it exactly scores 100%${upTo(item.maxAchievementPct)}.`,
          };
        default:
          return {
            icon: 'arrow_upward',
            text: `Higher is better. Hitting the target scores 100%${upTo(item.maxAchievementPct)}.`,
          };
      }
  }
}

const TIME_UNITS = new Set(['hours', 'hrs', 'hour', 'minutes', 'mins', 'days']);
const isTime = (unit: string | null): boolean => TIME_UNITS.has(unit?.trim().toLowerCase() ?? '');

/** The unit shown inside a result input ("%", "tasks", "hrs"), or null. */
export function inputUnit(item: Pick<ScorecardItem, 'unit'>): string | null {
  const u = item.unit?.trim();
  if (!u) return null;
  return u === 'hours' ? 'hrs' : u;
}

/** The rating buttons (0 to the top of the scale), or null when the scale is not small whole numbers. */
export function ratingSteps(item: Pick<ScorecardItem, 'maxRating'>): number[] | null {
  const max = item.maxRating ?? 5;
  if (!Number.isInteger(max) || max < 1 || max > 10) return null;
  return Array.from({ length: max + 1 }, (_, i) => i);
}

// ---- What a result scores -------------------------------------------------------------------

export interface ItemScore {
  achievementPct: number;
  points: number;
  /** The achievement was cut at the KPI's cap. */
  capped: boolean;
  /** Worked out here from what is typed (not the server's figure). */
  preview: boolean;
}

/** A form value as a number, or null for "no result". */
export function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * What one KPI scores: the server's figures while the shown result is the saved one, otherwise a
 * preview from the calculator's mirror. Null without a (valid) result.
 */
export function itemScore(item: ScorecardItem, value: unknown): ItemScore | null {
  const actual = numberOrNull(value);
  if (actual === null) return null;
  const cap = item.maxAchievementPct;
  if (actual === item.actualValue && item.achievementPct !== null && item.weightedScore !== null) {
    return {
      achievementPct: item.achievementPct,
      points: item.weightedScore,
      capped: cap !== null && item.achievementPct >= cap,
      preview: false,
    };
  }
  const result = kpiAchievement(item, actual);
  if (!result.ok) return null;
  return {
    achievementPct: result.value,
    points: kpiWeightedScore(result.value, item.weight),
    capped: cap !== null && result.value >= cap,
    preview: true,
  };
}

export interface ScorecardProgress {
  total: number;
  entered: number;
  left: number;
  /** Points of the KPIs with a result. */
  points: number;
  /** The weight of the KPIs with a result: the points they could earn at 100%. */
  possible: number;
  /** Some figure is a preview. */
  preview: boolean;
}

/** Progress of the form: results entered, and points so far of the KPIs that have one. */
export function scorecardProgress(
  items: readonly ScorecardItem[],
  valueOf: (item: ScorecardItem) => unknown,
): ScorecardProgress {
  let entered = 0;
  let hundredths = 0;
  let possible = 0;
  let preview = false;
  for (const item of items) {
    if (numberOrNull(valueOf(item)) === null) continue;
    entered++;
    possible += Math.round(item.weight * 100);
    const score = itemScore(item, valueOf(item));
    if (score) {
      hundredths += Math.round(score.points * 100);
      preview ||= score.preview;
    }
  }
  return {
    total: items.length,
    entered,
    left: items.length - entered,
    points: hundredths / 100,
    possible: possible / 100,
    preview,
  };
}

// ---- Dates ----------------------------------------------------------------------------------

/** Whole days from `today` to `due` (both `yyyy-MM-dd`); negative once it has passed. */
export function daysUntil(due: string, today: string): number {
  const ms = Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Today as `yyyy-MM-dd` in local time. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "14 Jan 2027 · 51 days", "14 Jan 2027 · today", "14 Jan 2027 · 3 days late", or "No due date". */
export function dueText(due: string | null, today: string, submitted = false): string {
  if (!due) return 'No due date';
  if (submitted) return longDate(due);
  const days = daysUntil(due, today);
  if (days === 0) return `${longDate(due)} · today`;
  if (days > 0) return `${longDate(due)} · ${days} day${days === 1 ? '' : 's'}`;
  return `${longDate(due)} · ${-days} day${days === -1 ? '' : 's'} late`;
}

// ---- The banner -----------------------------------------------------------------------------

export type BannerTone = 'warn' | 'danger' | 'success' | 'info' | 'neutral';

export interface ScorecardBanner {
  tone: BannerTone;
  lead: string;
  text: string;
}

/**
 * What the employee is told above the KPIs: what is left while results can be entered, "Ready to
 * submit" once every KPI has one, and where the scorecard stands after that. A Returned scorecard
 * shows its reason in its own banner, and a read-only one the reason it is read-only.
 */
export function scorecardBanner(
  card: Pick<
    ScorecardDetail,
    'status' | 'reviewerName' | 'submittedOn' | 'overallScore' | 'ratingLabel'
  >,
  editable: boolean,
  left: number,
): ScorecardBanner | null {
  const reviewer = card.reviewerName ?? 'HR';
  if (editable) {
    if (left > 0) {
      return {
        tone: 'warn',
        lead: `${left} left.`,
        text: 'Enter a result for every KPI, add evidence if you have it, then submit. Scores marked Preview are estimates; the server calculates the official score when you save or submit.',
      };
    }
    return {
      tone: 'success',
      lead: 'Ready to submit.',
      text: `Every KPI has a result. Check them, then submit for review: ${reviewer} sees your results, comments and evidence.`,
    };
  }
  switch (card.status) {
    case 'Submitted':
    case 'Resubmitted': {
      const on = card.submittedOn ? ` ${shortDate(card.submittedOn)}` : '';
      return {
        tone: 'info',
        lead: `${card.status}${on}.`,
        text: `${reviewer} is reviewing your results. They’re locked unless returned to you; the official score is confirmed when the review is done.`,
      };
    }
    case 'Under Review':
      return {
        tone: 'info',
        lead: 'Under review.',
        text: `${reviewer} is reviewing your results. They’re locked unless returned to you; the official score is confirmed when the review is done.`,
      };
    case 'Approved':
      return {
        tone: 'info',
        lead: 'Approved.',
        text: `${firstName(reviewer)} approved your results. They now wait for the HR final review.`,
      };
    case 'Finalized': {
      const score =
        card.overallScore === null
          ? ''
          : ` Your score is ${card.overallScore.toFixed(2)}${card.ratingLabel ? ` · ${card.ratingLabel}` : ''}.`;
      return { tone: 'success', lead: 'Final.', text: `The review is complete.${score}` };
    }
    default:
      return null;
  }
}

// ---- The list -------------------------------------------------------------------------------

/** The employee can still work on it (Continue), or only look at it (View). */
export const canContinue = (row: Pick<Scorecard, 'status'>): boolean =>
  row.status === 'Draft' || row.status === 'Returned';

/** The scorecard the "Now" card is about: the newest one not yet closed, or null. */
export function currentScorecard(rows: readonly Scorecard[]): Scorecard | null {
  return rows.find((r) => r.status !== 'Finalized' && r.status !== 'Rejected') ?? null;
}

/** The finalized scores, oldest period first, for the score history chart. */
export function scoreHistory(rows: readonly Scorecard[]): Scorecard[] {
  return rows.filter((r) => r.status === 'Finalized' && r.overallScore !== null).reverse();
}
