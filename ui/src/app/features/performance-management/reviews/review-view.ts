import { Scorecard, ScorecardDetail, ScorecardItem } from '../../../core/models/kpi.models';
import { firstName, itemActual, longDate } from '../assignments/assignment-view';
import { daysUntil } from '../my-kpis/my-kpis-view';

/**
 * Display rules of the reviewer's screens (the KPI reviews list, the review page and its decision
 * dialogs). Pure functions: every figure shown is the server's; these only word and arrange it.
 */

/** A scorecard that has waited longer than this many days is flagged on the list. */
export const LONG_WAIT_DAYS = 7;

/** Whole days from the submission to `today` (both ISO dates), never below 0. */
export function waitingDays(submittedOn: string, today: string): number {
  return Math.max(0, -daysUntil(submittedOn, today));
}

export interface WaitText {
  text: string;
  /** Waited longer than a week. */
  long: boolean;
}

/** "Today", "Waiting 1 day", "Waiting 9 days"; null before the scorecard is submitted. */
export function waitText(submittedOn: string | null, today: string): WaitText | null {
  if (!submittedOn) return null;
  const days = waitingDays(submittedOn, today);
  if (days === 0) return { text: 'Today', long: false };
  return { text: `Waiting ${days} day${days === 1 ? '' : 's'}`, long: days > LONG_WAIT_DAYS };
}

/**
 * The line beside the tabs: how many of the listed scorecards waited more than a week, and the
 * results due date when they all belong to one period. Empty when there is nothing to say.
 */
export function queueSummary(
  rows: readonly Pick<Scorecard, 'submittedOn' | 'periodName' | 'submissionDueDate'>[],
  today: string,
): string {
  const parts: string[] = [];
  const long = rows.filter((r) => waitText(r.submittedOn, today)?.long).length;
  if (long > 0) parts.push(`${long} ${long === 1 ? 'has' : 'have'} waited more than a week`);
  const periods = new Set(rows.map((r) => r.periodName));
  const due = rows[0]?.submissionDueDate;
  if (periods.size === 1 && due && rows.every((r) => r.submissionDueDate === due)) {
    parts.push(`${rows[0].periodName} results are due ${longDate(due)}`);
  }
  return parts.join(' · ');
}

/** The rating buttons, 1 to 5, and what each means (their tooltip and accessible name). */
export const RATING_WORDS: readonly { value: number; word: string }[] = [
  { value: 1, word: 'Well below expectations' },
  { value: 2, word: 'Below expectations' },
  { value: 3, word: 'Meets expectations' },
  { value: 4, word: 'Above expectations' },
  { value: 5, word: 'Far above expectations' },
];

/** The meaning of a whole rating, or null (no rating, or one with decimals saved through the API). */
export function ratingWord(value: number | null | undefined): string | null {
  return RATING_WORDS.find((r) => r.value === value)?.word ?? null;
}

/** The employee's result as the reviewer reads it: "96%", "52,000 MMK", "4 of 5", "Done". */
export function resultText(
  item: Pick<ScorecardItem, 'actualValue' | 'scoringMethod' | 'unit' | 'maxRating'>,
): string | null {
  if (item.actualValue === null) return null;
  if (item.scoringMethod === 'Rating Based') {
    const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return `${fmt(item.actualValue)} of ${fmt(item.maxRating ?? 5)}`;
  }
  return itemActual(item);
}

/** "2,000 off target" for an exact-target KPI that missed, else null. */
export function offTarget(
  item: Pick<ScorecardItem, 'actualValue' | 'target' | 'direction' | 'scoringMethod'>,
): string | null {
  if (item.actualValue === null || item.direction !== 'Exact Target') return null;
  if (item.scoringMethod !== 'Direct Percentage' && item.scoringMethod !== 'Capped Percentage') {
    return null;
  }
  const gap = Math.abs(item.actualValue - item.target);
  if (gap === 0) return null;
  return `${gap.toLocaleString('en-US', { maximumFractionDigits: 4 })} off target`;
}

/** Evidence files on the whole scorecard. */
export const evidenceCount = (card: Pick<ScorecardDetail, 'items'>): number =>
  card.items.reduce((sum, item) => sum + item.attachments.length, 0);

/** "Your turn." banner of the manager stage: what to do, and what Approve will lead to. */
export function yourTurnText(
  card: Pick<ScorecardDetail, 'requiresHrReview' | 'periodName'>,
): string {
  const next = card.requiresHrReview
    ? `Approving sends it to HR for the final review, because ${card.periodName} has an HR final review.`
    : `Approving finalizes the scorecard, because ${card.periodName} has no HR final review.`;
  return `Check each result and its evidence, add ratings and feedback, then approve, return or reject. ${next}`;
}

/**
 * Quick reasons offered in the Return dialog (a click adds one to the reason): recheck a KPI that
 * missed its target, add evidence to one that has none. At most three.
 */
export function returnSuggestions(
  items: readonly Pick<ScorecardItem, 'kpiName' | 'achievementPct' | 'attachments'>[],
): string[] {
  const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
  const recheck = items
    .filter((i) => i.achievementPct !== null && i.achievementPct < 100)
    .map((i) => `Recheck the ${lower(i.kpiName)} figure`);
  const evidence = items
    .filter((i) => i.attachments.length === 0)
    .map((i) => `Add evidence for ${lower(i.kpiName)}`);
  return [...recheck, ...evidence].slice(0, 3);
}

/** Adds a quick reason to what is typed, one per line, never twice. */
export function appendReason(text: string, reason: string): string {
  const lines = text.split('\n').map((l) => l.trim());
  if (lines.includes(reason)) return text;
  const trimmed = text.trimEnd();
  return trimmed === '' ? reason : `${trimmed}\n${reason}`;
}

export type DecisionKind = 'approve' | 'return' | 'reject' | 'finalize';
export type DecisionTone = 'success' | 'warning' | 'danger';

/** One line of a decision dialog's "what happens" box. */
export interface DecisionPoint {
  icon: 'check' | 'alert' | 'undo' | 'close' | 'dot';
  text: string;
}

const scoreLine = (card: Pick<ScorecardDetail, 'overallScore' | 'ratingLabel'>): string | null =>
  card.overallScore === null
    ? null
    : `Final score ${card.overallScore.toFixed(2)}${card.ratingLabel ? ` · ${card.ratingLabel}` : ''}.`;

/** What choosing a decision does, in three short lines, for its dialog. */
export function decisionPoints(
  kind: DecisionKind,
  card: Pick<
    ScorecardDetail,
    'employeeName' | 'periodName' | 'requiresHrReview' | 'overallScore' | 'ratingLabel'
  >,
): DecisionPoint[] {
  const who = firstName(card.employeeName);
  switch (kind) {
    case 'approve': {
      const score = scoreLine(card);
      const points: DecisionPoint[] = score ? [{ icon: 'check', text: score }] : [];
      if (card.requiresHrReview) {
        points.push(
          {
            icon: 'check',
            text: `${card.periodName} has an HR final review: HR finalizes it next.`,
          },
          { icon: 'alert', text: `${who} sees the result once HR has finalized it.` },
        );
      } else {
        points.push(
          {
            icon: 'check',
            text: `${card.periodName} has no HR final review, so approving finalizes the scorecard now.`,
          },
          {
            icon: 'alert',
            text: `It can’t be changed afterwards. ${who} sees the result and your feedback on My KPIs.`,
          },
        );
      }
      return points;
    }
    case 'finalize':
      return [
        ...(scoreLine(card) ? [{ icon: 'check' as const, text: scoreLine(card)! }] : []),
        { icon: 'check', text: 'The scorecard becomes Finalized and read-only.' },
        {
          icon: 'alert',
          text: `Your comment is saved as the HR comment. ${who} sees it on My KPIs.`,
        },
      ];
    case 'return':
      return [
        { icon: 'undo', text: `${who} can change results and evidence, then submit again.` },
        {
          icon: 'dot',
          text: 'The score and the review notes are cleared until it is resubmitted.',
        },
        { icon: 'dot', text: 'The plan (KPIs, targets, weights) stays the same.' },
      ];
    case 'reject':
      return [
        { icon: 'close', text: `Rejecting is final. ${who} can’t submit this scorecard again.` },
        { icon: 'alert', text: `No score is recorded for ${card.periodName}.` },
        { icon: 'undo', text: 'If something just needs fixing, use Return for revision instead.' },
      ];
  }
}

export const DECISION_TONE: Record<DecisionKind, DecisionTone> = {
  approve: 'success',
  finalize: 'success',
  return: 'warning',
  reject: 'danger',
};
