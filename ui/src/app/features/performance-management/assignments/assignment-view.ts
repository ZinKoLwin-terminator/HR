import {
  EvaluationPeriod,
  RatingBand,
  ReviewAction,
  Scorecard,
  ScorecardDetail,
  ScorecardItem,
  ScorecardStatus,
} from '../../../core/models/kpi.models';
import { KPI_WEIGHT_TOTAL, sumKpiWeights } from '../../../core/utilities/kpi-calculation';
import { BandTone, bandTones } from '../rating-bands/rating-band-view';
import { DIRECTION_CHOICES, num, withUnit } from '../templates/kpi-template-view';

/**
 * View arithmetic of the KPI assignments screens (list, assign dialog and plan): who acts next,
 * the workflow steps, the banner of a plan and how each KPI is scored. Pure functions, so the
 * screens stay thin and the rules are tested once.
 */

// ---- Names and dates ------------------------------------------------------------------------

/** The first word of a name, for short sentences ("Htet to fix and resubmit"). */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

const SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const LONG = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const STAMP = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const asDate = (iso: string): Date => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
/** `14 Jan` from `yyyy-MM-dd`. */
export const shortDate = (iso: string): string => SHORT.format(asDate(iso));
/** `14 Jan 2027` from `yyyy-MM-dd` (or an ISO date-time). */
export const longDate = (iso: string): string => LONG.format(asDate(iso));
/** `2 Oct 2026, 15:30` in local time, from an ISO date-time. */
export const stampText = (iso: string): string => STAMP.format(new Date(iso));

/** `1 Oct – 31 Dec 2026`. */
export function periodRange(p: Pick<EvaluationPeriod, 'startDate' | 'endDate'>): string {
  return `${shortDate(p.startDate)} – ${longDate(p.endDate)}`;
}

// ---- Statuses -------------------------------------------------------------------------------

export type StatusTone = 'info' | 'neutral' | 'warning' | 'review' | 'danger' | 'success';

export interface StatusMeta {
  status: ScorecardStatus;
  /** The card and pill label ("Under review"). */
  label: string;
  /** Whose turn it is. */
  turn: string;
  tone: StatusTone;
  /** Always shown as a card; the others only while some scorecard has them. */
  core: boolean;
}

/** In workflow order: the order of the status cards and of the list. */
export const STATUS_META: readonly StatusMeta[] = [
  { status: 'Planning', label: 'Planning', turn: 'HR sets KPIs', tone: 'info', core: true },
  { status: 'Draft', label: 'Draft', turn: 'Employee enters results', tone: 'neutral', core: true },
  { status: 'Submitted', label: 'Submitted', turn: 'Manager reviews', tone: 'warning', core: true },
  {
    status: 'Resubmitted',
    label: 'Resubmitted',
    turn: 'Manager reviews again',
    tone: 'warning',
    core: false,
  },
  {
    status: 'Under Review',
    label: 'Under review',
    turn: 'Manager reviewing',
    tone: 'review',
    core: true,
  },
  { status: 'Approved', label: 'Approved', turn: 'HR final review', tone: 'review', core: false },
  { status: 'Returned', label: 'Returned', turn: 'Employee fixes', tone: 'danger', core: true },
  { status: 'Rejected', label: 'Rejected', turn: 'Closed', tone: 'danger', core: false },
  { status: 'Finalized', label: 'Finalized', turn: 'Done', tone: 'success', core: true },
];

export const statusMeta = (status: ScorecardStatus): StatusMeta =>
  STATUS_META.find((m) => m.status === status) ?? STATUS_META[0];

const STATUS_ORDER = new Map(STATUS_META.map((m, i) => [m.status, i]));

/** Workflow order first, then by name. */
export function byWorkflow(a: Scorecard, b: Scorecard): number {
  return (
    (STATUS_ORDER.get(a.status) ?? 0) - (STATUS_ORDER.get(b.status) ?? 0) ||
    a.employeeName.localeCompare(b.employeeName) ||
    a.id - b.id
  );
}

export interface StatusCard extends StatusMeta {
  count: number;
}

/** The status cards: the core ones always, the others while some scorecard has them. */
export function statusCards(rows: readonly Scorecard[]): StatusCard[] {
  const counts = new Map<ScorecardStatus, number>();
  for (const row of rows) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  return STATUS_META.map((m) => ({ ...m, count: counts.get(m.status) ?? 0 })).filter(
    (c) => c.core || c.count > 0,
  );
}

// ---- The list -------------------------------------------------------------------------------

/** Whether a plan's weights are not exactly 100%. */
export const weightIsOff = (row: Pick<Scorecard, 'totalWeight'>): boolean =>
  row.totalWeight !== KPI_WEIGHT_TOTAL;

/** The weight bar, 0 to 100. */
export const weightBar = (weight: number): number => Math.max(0, Math.min(100, weight));

export type NextTone = 'warn' | 'danger' | 'link' | 'muted' | 'plain';

export interface NextStep {
  text: string;
  tone: NextTone;
}

/** The list's "Next step": what has to happen, and who does it. */
export function nextStep(row: Scorecard): NextStep {
  const who = firstName(row.employeeName);
  const reviewer = row.reviewerName ?? 'HR';
  switch (row.status) {
    case 'Planning': {
      const left = sumKpiWeights([KPI_WEIGHT_TOTAL, -row.totalWeight]);
      return left > 0
        ? { text: `Add ${num(left)}% more weight`, tone: 'warn' }
        : { text: 'Ready to finalize', tone: 'link' };
    }
    case 'Draft':
      return {
        text: row.submissionDueDate
          ? `${who} enters results · due ${shortDate(row.submissionDueDate)}`
          : `${who} enters results`,
        tone: 'plain',
      };
    case 'Submitted':
      return { text: `${reviewer} to review`, tone: 'plain' };
    case 'Resubmitted':
      return { text: `${reviewer} to review again`, tone: 'plain' };
    case 'Under Review':
      return { text: `${reviewer} reviewing`, tone: 'plain' };
    case 'Approved':
      return { text: 'HR final review', tone: 'link' };
    case 'Returned':
      return { text: `${who} to fix and resubmit`, tone: 'danger' };
    case 'Rejected':
      return { text: 'Rejected', tone: 'danger' };
    default:
      return { text: '—', tone: 'muted' };
  }
}

/** The text of the row button. */
export function rowAction(status: ScorecardStatus): string {
  if (status === 'Planning') return 'Plan';
  return status === 'Finalized' || status === 'Rejected' ? 'View' : 'Open';
}

/** What the score cell says before there is a score. */
export function scorePlaceholder(status: ScorecardStatus): string {
  return status === 'Planning' ? 'Plan not final' : 'No results yet';
}

/** Matches the employee code or name. */
export function matchesSearch(
  row: Pick<Scorecard, 'employeeCode' | 'employeeName'>,
  search: string,
) {
  const s = search.trim().toLowerCase();
  return (
    !s || row.employeeCode.toLowerCase().includes(s) || row.employeeName.toLowerCase().includes(s)
  );
}

/**
 * The period tabs: newest start first. The period chosen by default is the first Active one,
 * else the newest.
 */
export function periodTabs(periods: readonly EvaluationPeriod[]): EvaluationPeriod[] {
  return [...periods].sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id - a.id);
}

export function defaultPeriod(periods: readonly EvaluationPeriod[]): EvaluationPeriod | null {
  const tabs = periodTabs(periods);
  return tabs.find((p) => p.status === 'Active') ?? tabs[0] ?? null;
}

// ---- Rating bands ---------------------------------------------------------------------------

/** The tone of a rating label (by the band of that label), or null when no band has it. */
export function labelTone(label: string | null, bands: readonly RatingBand[]): BandTone | null {
  if (!label) return null;
  const band = bands.find((b) => b.label === label);
  return band ? (bandTones(bands).get(band.id) ?? null) : null;
}

// ---- The plan: workflow steps ---------------------------------------------------------------

export type StepState = 'done' | 'current' | 'problem' | 'todo';

export interface WorkflowStep {
  title: string;
  detail: string;
  state: StepState;
}

/**
 * Planning → Draft → Submitted → Manager review → HR review (when the period asks for one) or
 * Finalized. A returned scorecard shows step 2 as Returned, a rejected one step 4 as Rejected.
 */
export function workflowSteps(
  card: Pick<ScorecardDetail, 'status' | 'employeeName' | 'reviewerName' | 'requiresHrReview'>,
  reviewer: string | null = card.reviewerName,
): WorkflowStep[] {
  const who = firstName(card.employeeName);
  const steps: Omit<WorkflowStep, 'state'>[] = [
    { title: 'Planning', detail: 'HR sets KPIs' },
    { title: 'Draft', detail: `${who} enters results` },
    { title: 'Submitted', detail: 'Waiting for manager' },
    { title: 'Manager review', detail: reviewer ? `${reviewer} reviews` : 'HR reviews' },
    card.requiresHrReview
      ? { title: 'HR review', detail: 'HR gives final review' }
      : { title: 'Finalized', detail: 'Scores are final' },
  ];
  const last = steps.length - 1;
  let current: number;
  let problem = false;
  switch (card.status) {
    case 'Planning':
      current = 0;
      break;
    case 'Draft':
      current = 1;
      break;
    case 'Returned':
      current = 1;
      problem = true;
      steps[1] = { title: 'Returned', detail: 'Fix and resubmit' };
      break;
    case 'Submitted':
    case 'Resubmitted':
      current = 2;
      break;
    case 'Under Review':
      current = 3;
      break;
    case 'Approved':
      current = card.requiresHrReview ? 4 : last + 1;
      break;
    case 'Rejected':
      current = 3;
      problem = true;
      steps[3] = { title: 'Rejected', detail: steps[3].detail };
      break;
    default:
      current = last + 1;
  }
  return steps.map((s, i) => ({
    ...s,
    state: i < current ? 'done' : i === current ? (problem ? 'problem' : 'current') : 'todo',
  }));
}

// ---- The plan: banner -----------------------------------------------------------------------

export type BannerTone = 'warn' | 'danger' | 'success' | 'info' | 'neutral';

export interface PlanBanner {
  tone: BannerTone;
  lead: string;
  text: string;
}

/** The latest history entry of an action, if any. */
export function lastAction(
  history: readonly ReviewAction[],
  action: ReviewAction['action'],
): ReviewAction | null {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].action === action) return history[i];
  }
  return null;
}

/** The banner of the plan: what the status means and what can still change. */
export function planBanner(
  card: ScorecardDetail,
  total: number,
  periodOpen: boolean,
  reviewer: string | null = card.reviewerName,
): PlanBanner {
  const who = firstName(card.employeeName);
  const by = reviewer ?? 'HR';
  switch (card.status) {
    case 'Planning': {
      if (!periodOpen) {
        return {
          tone: 'neutral',
          lead: `Period ${card.periodStatus}.`,
          text: `${card.periodName} no longer accepts KPI changes, so this plan cannot be finalized. The scorecard can still be deleted.`,
        };
      }
      const left = sumKpiWeights([KPI_WEIGHT_TOTAL, -total]);
      if (card.items.length === 0) {
        return {
          tone: 'warn',
          lead: '0% of 100%.',
          text: 'Add KPIs until their weights add up to exactly 100%, then finalize.',
        };
      }
      return left > 0
        ? {
            tone: 'warn',
            lead: `${num(total)}% of 100%.`,
            text: `Add KPIs or raise weights until they add up to exactly 100%, then finalize. ${num(left)}% to go.`,
          }
        : {
            tone: 'success',
            lead: '100% of 100%.',
            text: `The plan is ready. Finalize it so ${who} can enter results.`,
          };
    }
    case 'Draft': {
      const due = card.submissionDueDate ? ` until ${longDate(card.submissionDueDate)}` : '';
      const on = card.planFinalizedOn ? ` ${shortDate(card.planFinalizedOn)}` : '';
      return {
        tone: 'info',
        lead: `Plan finalized${on}.`,
        text: `${who} enters results${due}. The plan is locked.`,
      };
    }
    case 'Submitted':
    case 'Resubmitted': {
      const on = card.submittedOn ? ` ${shortDate(card.submittedOn)}` : '';
      return {
        tone: 'info',
        lead: `${card.status}${on}.`,
        text: `Waiting for ${by} to review. The plan and results are locked.`,
      };
    }
    case 'Under Review':
      return {
        tone: 'info',
        lead: 'Under review.',
        text: `${by} is reviewing the results.`,
      };
    case 'Approved':
      return {
        tone: 'info',
        lead: 'Approved by the manager.',
        text: 'Waiting for the HR final review.',
      };
    case 'Returned': {
      const ret = lastAction(card.history, 'Return');
      const on = ret ? ` ${shortDate(ret.occurredAtUtc)}` : '';
      const actor = ret?.actorName ?? by;
      return {
        tone: 'danger',
        lead: `Returned${on}.`,
        text: `${actor} asked ${who} to recheck the results. The plan is locked; only the results can change before resubmitting.`,
      };
    }
    case 'Rejected': {
      const rej = lastAction(card.history, 'Reject');
      return {
        tone: 'danger',
        lead: 'Rejected.',
        text: `${rej?.actorName ?? 'The reviewer'} rejected the scorecard. It is closed.`,
      };
    }
    default: {
      const score =
        card.overallScore === null
          ? ''
          : ` Scored ${card.overallScore.toFixed(2)}${card.ratingLabel ? ` · ${card.ratingLabel}` : ''}.`;
      return {
        tone: 'success',
        lead: 'Final.',
        text: `${score.trim()} The plan and results are locked.`.trim(),
      };
    }
  }
}

/** The sentence under the overall score. */
export function scoreNote(card: ScorecardDetail): string {
  const who = firstName(card.employeeName);
  if (card.status === 'Finalized') return `Final. Shown on ${who}'s My KPIs page.`;
  if (card.status === 'Rejected') return 'The scorecard was rejected.';
  if (card.overallScore === null) {
    return card.status === 'Planning'
      ? 'Scores appear once the plan is final and results come in.'
      : `Scores appear once ${who} submits results.`;
  }
  return 'Can still change until the scorecard is finalized.';
}

// ---- The plan: how a KPI is scored ----------------------------------------------------------

type ScoringFields = Pick<
  ScorecardItem,
  | 'scoringMethod'
  | 'direction'
  | 'maxAchievementPct'
  | 'maxRating'
  | 'rangeMin'
  | 'rangeMax'
  | 'unit'
>;

export interface HowScored {
  icon: string;
  text: string;
}

/** `Higher is better · cap 105%`, `Yes / no`, `Rating 0–5`, `Exact target`. */
export function howScored(item: ScoringFields): HowScored {
  switch (item.scoringMethod) {
    case 'Rating Based':
      return { icon: 'star', text: `Rating 0–${num(item.maxRating ?? 0)}` };
    case 'Boolean':
      return { icon: 'check', text: 'Yes / no' };
    case 'Range Based':
      return {
        icon: 'sync_alt',
        text: `Within ${num(item.rangeMin ?? 0)}–${withUnit(item.rangeMax ?? 0, item.unit)}`,
      };
    default: {
      const d = DIRECTION_CHOICES.find((c) => c.value === item.direction) ?? DIRECTION_CHOICES[0];
      const cap = item.maxAchievementPct === null ? '' : ` · cap ${num(item.maxAchievementPct)}%`;
      return {
        icon: d.value === 'Exact Target' ? 'my_location' : d.icon,
        text: `${d.label}${cap}`,
      };
    }
  }
}

/** The target as shown on the plan: `95%`, `24 hours`, `Done`. */
export function itemTarget(item: ScoringFields & Pick<ScorecardItem, 'target'>): string {
  if (item.scoringMethod === 'Boolean') return 'Done';
  if (item.scoringMethod === 'Range Based') {
    return `${num(item.rangeMin ?? 0)}–${withUnit(item.rangeMax ?? 0, item.unit)}`;
  }
  return withUnit(item.target, item.unit);
}

/** The actual as shown on the plan, or null before there is one. */
export function itemActual(
  item: Pick<ScorecardItem, 'actualValue' | 'scoringMethod' | 'unit'>,
): string | null {
  if (item.actualValue === null) return null;
  if (item.scoringMethod === 'Boolean') return item.actualValue >= 1 ? 'Done' : 'Not done';
  return withUnit(item.actualValue, item.unit);
}

export type AchievementTone = 'good' | 'fair' | 'low';

/** 100 and more is good, 80 and more fair, below that low. */
export function achievementTone(pct: number): AchievementTone {
  if (pct >= 100) return 'good';
  return pct >= 80 ? 'fair' : 'low';
}

/** Whether the achievement was cut at the KPI's cap. */
export const isCapped = (item: Pick<ScorecardItem, 'achievementPct' | 'maxAchievementPct'>) =>
  item.achievementPct !== null &&
  item.maxAchievementPct !== null &&
  item.achievementPct >= item.maxAchievementPct;

/** The sum of the weighted scores, or null while no KPI has one. */
export function pointsTotal(items: readonly Pick<ScorecardItem, 'weightedScore'>[]): number | null {
  const scored = items.filter((i) => i.weightedScore !== null);
  return scored.length === 0 ? null : sumKpiWeights(scored.map((i) => i.weightedScore as number));
}

// ---- The plan: history ----------------------------------------------------------------------

export type HistoryTone = 'plan' | 'submit' | 'review' | 'danger' | 'final';

export interface HistoryEntry {
  title: string;
  meta: string;
  comment: string | null;
  tone: HistoryTone;
  when: string;
}

const ROLE: Record<ReviewAction['step'], string | null> = {
  Employee: null,
  Manager: 'manager',
  HR: 'HR',
};

/** One timeline entry per history step, oldest first. */
export function historyEntries(history: readonly ReviewAction[]): HistoryEntry[] {
  return history.map((h) => {
    let title: string;
    let tone: HistoryTone;
    switch (h.action) {
      case 'Finalize Plan':
        title = 'Plan finalized';
        tone = 'plan';
        break;
      case 'Submit':
        title = 'Results submitted';
        tone = 'submit';
        break;
      case 'Resubmit':
        title = 'Results resubmitted';
        tone = 'submit';
        break;
      case 'Start Review':
        title = 'Review started';
        tone = 'review';
        break;
      case 'Approve':
        title = h.step === 'HR' ? 'Approved by HR' : 'Approved by manager';
        tone = 'review';
        break;
      case 'Return':
        title = 'Returned to employee';
        tone = 'danger';
        break;
      case 'Reject':
        title = 'Rejected';
        tone = 'danger';
        break;
      default:
        title = 'Finalized by HR';
        tone = 'final';
    }
    const role = ROLE[h.step];
    const meta = [h.actorName, role].filter(Boolean).join(' · ');
    return { title, meta, comment: h.comment, tone, when: h.occurredAtUtc };
  });
}
