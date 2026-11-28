import { EvaluationPeriod, RatingBand, Scorecard } from '../../../core/models/kpi.models';
import { kpiAverage } from '../../../core/utilities/kpi-figures';
import { roundHalfAwayFromZero2 } from '../../../core/utilities/kpi-calculation';

/**
 * The view arithmetic of the Rating bands screen: the scale, the label a score earns, the spread
 * of the last period and what a change to a band would do. A band of minimum score `m` labels
 * every overall score from `m` up to (not including) the next active band's minimum; only active
 * bands count, as in the API's `ScorecardSteps.ScoreAsync`.
 */

export const BAND_LABEL_MAX = 60;
export const BAND_DESCRIPTION_MAX = 300;
export const BAND_MIN_SCORE_MAX = 500;

// ---- Tones ----------------------------------------------------------------------------------

/**
 * A band stores no colour, so its tone follows its rank among the active bands: the top band is
 * teal and the bottom one red, the rest spread between them. Inactive bands are muted.
 */
export type BandTone =
  'teal' | 'green' | 'blue' | 'indigo' | 'slate' | 'amber' | 'orange' | 'red' | 'muted';

/** From the top band down. */
export const BAND_TONES: readonly BandTone[] = [
  'teal',
  'green',
  'blue',
  'indigo',
  'slate',
  'amber',
  'orange',
  'red',
];

const TONE_COLORS: Record<BandTone, [light: string, dark: string]> = {
  teal: ['#0f766e', '#2dd4bf'],
  green: ['#15803d', '#4ade80'],
  blue: ['#2f6ea8', '#7aa7e6'],
  indigo: ['#4f46e5', '#a5b4fc'],
  slate: ['#64748b', '#94a3b8'],
  amber: ['#d97706', '#fbbf24'],
  orange: ['#ea580c', '#fb923c'],
  red: ['#dc2626', '#f87171'],
  muted: ['#cbd5e1', '#475569'],
};

export function toneColor(tone: BandTone): string {
  const [light, dark] = TONE_COLORS[tone];
  return `light-dark(${light}, ${dark})`;
}

export function toneInk(tone: BandTone): string {
  return tone === 'muted' ? 'var(--mat-sys-on-surface)' : 'light-dark(#fff, #0b1220)';
}

/** The tone of the `rank`-th band from the top of `count` active bands. */
export function toneAt(rank: number, count: number): BandTone {
  if (count <= 1) return BAND_TONES[0];
  const last = BAND_TONES.length - 1;
  return BAND_TONES[Math.round((rank * last) / (count - 1))];
}

// ---- Scores ---------------------------------------------------------------------------------

/** "90", "78.5", "89.99": at most 2 decimals, no trailing zeros. */
export function formatScore(value: number): string {
  return String(roundHalfAwayFromZero2(value));
}

/** The number typed, or null when it is not a plain non-negative number. */
export function parseScore(text: string): number | null {
  const t = text.trim();
  return /^\d+(\.\d+)?$|^\.\d+$/.test(t) ? Number(t) : null;
}

function decimals(text: string): number {
  const dot = text.trim().indexOf('.');
  return dot < 0 ? 0 : text.trim().length - dot - 1;
}

// ---- The scale ------------------------------------------------------------------------------

/** An active band and the scores it labels: `from` up to, not including, `to` (null: no top). */
export interface ScaleBand {
  band: RatingBand;
  from: number;
  to: number | null;
  tone: BandTone;
}

/** The active bands, lowest minimum first, with their ranges and tones. */
export function scaleBands(bands: readonly RatingBand[]): ScaleBand[] {
  const active = bands
    .filter((b) => b.status === 'Active')
    .sort((a, b) => a.minScore - b.minScore || a.id - b.id);
  return active.map((band, i) => ({
    band,
    from: band.minScore,
    to: i + 1 < active.length ? active[i + 1].minScore : null,
    tone: toneAt(active.length - 1 - i, active.length),
  }));
}

/** The tone of each band by id; inactive bands are muted. */
export function bandTones(bands: readonly RatingBand[]): Map<number, BandTone> {
  const tones = new Map<number, BandTone>(bands.map((b) => [b.id, 'muted']));
  for (const s of scaleBands(bands)) tones.set(s.band.id, s.tone);
  return tones;
}

/** "90 and up", "75 – under 90". */
export function rangeText(s: Pick<ScaleBand, 'from' | 'to'>): string {
  return s.to === null
    ? `${formatScore(s.from)} and up`
    : `${formatScore(s.from)} – under ${formatScore(s.to)}`;
}

/** "90+", "75 – under 90". */
export function shortRange(s: Pick<ScaleBand, 'from' | 'to'>): string {
  return s.to === null ? `${formatScore(s.from)}+` : rangeText(s);
}

/** The first word, to fit a label in a narrow segment ("Needs", "Exceeds"). */
export function shortLabel(label: string): string {
  return label.trim().split(/\s+/)[0] ?? '';
}

export interface ScaleSegment {
  key: string;
  label: string;
  short: string;
  /** Null for the scores below the lowest band, which get no label. */
  tone: BandTone | null;
  bandId: number | null;
  left: number;
  width: number;
}

export interface ScaleTick {
  label: string;
  left: number;
  align: 'start' | 'center' | 'end';
}

export interface ScaleGeometry {
  /** The score at the right edge; the top band runs past it. */
  end: number;
  segments: ScaleSegment[];
  ticks: ScaleTick[];
}

/**
 * The bar of the scale, from 0 to a little past the top band's minimum (110 at least, since an
 * overall score can pass 100). Widths and positions are in percent.
 */
export function scaleGeometry(scale: readonly ScaleBand[]): ScaleGeometry {
  const top = scale.length ? scale[scale.length - 1].from : 0;
  const end = Math.max(110, Math.ceil((top * 1.15 + 5) / 10) * 10);
  const at = (score: number) => Math.min(100, (score / end) * 100);
  const segments: ScaleSegment[] = [];
  const lowest = scale[0]?.from ?? end;
  if (lowest > 0) {
    segments.push({
      key: 'none',
      label: 'No label',
      short: 'No label',
      tone: null,
      bandId: null,
      left: 0,
      width: at(lowest),
    });
  }
  for (const s of scale) {
    const left = at(s.from);
    segments.push({
      key: `band-${s.band.id}`,
      label: s.band.label,
      short: shortLabel(s.band.label),
      tone: s.tone,
      bandId: s.band.id,
      left,
      width: (s.to === null ? 100 : at(s.to)) - left,
    });
  }

  const values = [0, ...scale.map((s) => s.from)];
  // 100 is a landmark, unless a band starts close to it.
  if (values.every((v) => Math.abs(v - 100) > end * 0.05) && 100 < end * 0.95) values.push(100);
  const ticks: ScaleTick[] = [...new Set(values)]
    .sort((a, b) => a - b)
    .filter((v) => at(v) < 95)
    .map((v) => ({
      label: formatScore(v),
      left: at(v),
      align: v === 0 ? ('start' as const) : ('center' as const),
    }));
  ticks.push({ label: `${formatScore(end)}+`, left: 100, align: 'end' });
  return { end, segments, ticks };
}

/** Where a score sits on the bar, in percent (clamped to the bar). */
export function markerAt(score: number, end: number): number {
  return Math.max(0, Math.min(100, (score / end) * 100));
}

// ---- The label a score earns ----------------------------------------------------------------

/** The active band with the highest minimum the score (rounded to 2 decimals) reaches. */
export function bandFor(score: number, bands: readonly RatingBand[]): RatingBand | null {
  const s = roundHalfAwayFromZero2(score);
  let best: RatingBand | null = null;
  for (const b of bands) {
    if (b.status === 'Active' && b.minScore <= s && (!best || b.minScore > best.minScore)) {
      best = b;
    }
  }
  return best;
}

/** "78.5 reaches 75 but not 90", or why the score gets no label. */
export function scoreReason(score: number, bands: readonly RatingBand[]): string {
  const scale = scaleBands(bands);
  const s = roundHalfAwayFromZero2(score);
  const text = formatScore(s);
  if (scale.length === 0) return 'No band is active, so no score gets a label';
  const hit = [...scale].reverse().find((b) => b.from <= s);
  if (!hit) return `${text} is below ${formatScore(scale[0].from)}, the lowest band: no label`;
  return hit.to === null
    ? `${text} reaches ${formatScore(hit.from)}, the top band`
    : `${text} reaches ${formatScore(hit.from)} but not ${formatScore(hit.to)}`;
}

/** Example scores to try: either side of the band edges, and one past 100. */
export function exampleScores(scale: readonly ScaleBand[]): number[] {
  if (scale.length === 0) return [];
  const top = scale[scale.length - 1].from;
  const picks = [
    scale.length > 1 ? scale[1].from - 2 : null,
    scale.length > 2 ? scale[2].from + 2 : null,
    top > 0 ? top - 0.01 : null,
    Math.max(top + 14, 101),
  ];
  return [
    ...new Set(
      picks
        .filter((v): v is number => v !== null && v >= 0 && v <= 9999)
        .map(roundHalfAwayFromZero2),
    ),
  ];
}

// ---- The last period ------------------------------------------------------------------------

/** The overall scores of one period's scored scorecards. */
export interface PeriodScores {
  periodId: number;
  periodName: string;
  scores: number[];
}

/**
 * The latest period (by start date, else by id) with at least one scored scorecard. Without the
 * periods, the highest period id counts as the latest.
 */
export function latestScoredPeriod(
  scorecards: readonly Scorecard[],
  periods: readonly EvaluationPeriod[] | null,
): PeriodScores | null {
  const byPeriod = new Map<number, PeriodScores>();
  for (const sc of scorecards) {
    if (sc.overallScore === null) continue;
    let entry = byPeriod.get(sc.periodId);
    if (!entry) {
      entry = { periodId: sc.periodId, periodName: sc.periodName, scores: [] };
      byPeriod.set(sc.periodId, entry);
    }
    entry.scores.push(sc.overallScore);
  }
  const starts = new Map((periods ?? []).map((p) => [p.id, p.startDate]));
  return (
    [...byPeriod.values()].sort(
      (a, b) =>
        (starts.get(b.periodId) ?? '').localeCompare(starts.get(a.periodId) ?? '') ||
        b.periodId - a.periodId,
    )[0] ?? null
  );
}

export interface Landing {
  /** Scorecards per band id. */
  counts: Map<number, number>;
  /** Scores below every active band. */
  unlabelled: number;
  total: number;
  average: number | null;
}

/** How the scores land on the bands as they are now. */
export function landing(scores: readonly number[], bands: readonly RatingBand[]): Landing {
  const counts = new Map<number, number>();
  let unlabelled = 0;
  for (const score of scores) {
    const band = bandFor(score, bands);
    if (band) counts.set(band.id, (counts.get(band.id) ?? 0) + 1);
    else unlabelled++;
  }
  return { counts, unlabelled, total: scores.length, average: kpiAverage(scores) };
}

/** A whole percentage; 0 of nothing is 0. */
export function percentOf(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 100) : 0;
}

/** "Every score from 0 up gets a label", or which scores get none. */
export function coverageText(bands: readonly RatingBand[]): { ok: boolean; text: string } {
  const scale = scaleBands(bands);
  if (scale.length === 0) return { ok: false, text: 'No band is active: scores get no label' };
  if (scale[0].from > 0) {
    return {
      ok: false,
      text: `Scores below ${formatScore(scale[0].from)} get no label: no active band starts at 0`,
    };
  }
  return { ok: true, text: 'Every score from 0 up gets a label' };
}

// ---- A change to a band ---------------------------------------------------------------------

export interface ChangeNote {
  kind: 'change' | 'warn' | 'info';
  text: string;
}

/** The bands with `draft` saved: replacing the band of the same id, or added (id 0). */
export function bandsAfter(bands: readonly RatingBand[], draft: RatingBand): RatingBand[] {
  return draft.id ? bands.map((b) => (b.id === draft.id ? draft : b)) : [...bands, draft];
}

/** How many of the scores would earn another label with `after` than with `before`. */
export function relabelCount(
  scores: readonly number[],
  before: readonly RatingBand[],
  after: readonly RatingBand[],
): number {
  return scores.filter((s) => bandFor(s, before)?.label !== bandFor(s, after)?.label).length;
}

function covers(s: ScaleBand): string {
  return s.to === null
    ? `${formatScore(s.from)} and up`
    : `${formatScore(s.from)} to under ${formatScore(s.to)}`;
}

/**
 * What saving `draft` would do: the range it covers, the neighbours whose range moves, a band
 * taken out of use, scores left without a label and the scorecards of the last period that would
 * earn another label. Labels already given stay: the API sets a scorecard's label when it scores
 * it (on submission and at review), never when a band changes.
 */
export function changeNotes(
  before: readonly RatingBand[],
  draft: RatingBand,
  results: PeriodScores | null,
): ChangeNote[] {
  const after = bandsAfter(before, draft);
  const was = new Map(scaleBands(before).map((s) => [s.band.id, s]));
  const now = scaleBands(after);
  const notes: ChangeNote[] = [];

  const own = now.find((s) => s.band.id === draft.id && s.band === draft);
  if (own) notes.push({ kind: 'change', text: `${draft.label} covers ${covers(own)}.` });

  const old = draft.id ? was.get(draft.id) : undefined;
  if (old && draft.status !== 'Active') {
    const below = bandFor(old.from - 0.01, after);
    notes.push({
      kind: 'warn',
      text: `${old.band.label} would no longer be used: scores from ${covers(old)} would get ${
        below && old.from > 0 ? below.label : 'no label'
      } instead.`,
    });
  }

  for (const s of now) {
    if (s.band === draft) continue;
    const prior = was.get(s.band.id);
    if (prior && (prior.from !== s.from || prior.to !== s.to)) {
      notes.push({ kind: 'change', text: `${s.band.label} becomes ${covers(s)}.` });
    }
  }

  const coverage = coverageText(after);
  if (!coverage.ok && coverageText(before).text !== coverage.text) {
    notes.push({ kind: 'warn', text: `${coverage.text}.` });
  }

  if (results && results.scores.length > 0) {
    const n = relabelCount(results.scores, before, after);
    const total = results.scores.length;
    notes.push(
      n > 0
        ? {
            kind: 'warn',
            text: `${n} of the ${total} scored scorecards in ${results.periodName} would earn a different label. Labels already given don't change; the bands apply when a scorecard is next scored.`,
          }
        : {
            kind: 'info',
            text: `None of the ${total} scored scorecards in ${results.periodName} would earn a different label.`,
          },
    );
  }
  return notes;
}

// ---- The form -------------------------------------------------------------------------------

export interface BandFormValues {
  label: string;
  minScore: string;
  description: string;
}

/** Client checks before Save: the same rules as the API, with the band a duplicate clashes with. */
export function bandFormErrors(
  values: BandFormValues,
  others: readonly RatingBand[],
): Partial<Record<keyof BandFormValues, string>> {
  const errors: Partial<Record<keyof BandFormValues, string>> = {};
  const label = values.label.trim();
  if (!label) errors.label = 'Enter a label';
  else if (label.length > BAND_LABEL_MAX) errors.label = `Use at most ${BAND_LABEL_MAX} characters`;
  else if (others.some((b) => b.label.trim().toLowerCase() === label.toLowerCase())) {
    errors.label = 'A band with this label already exists';
  }

  const text = values.minScore.trim();
  const min = parseScore(text);
  if (!text) errors.minScore = 'Enter a minimum score';
  else if (min === null) errors.minScore = 'Enter a number, such as 75 or 72.5';
  else if (min > BAND_MIN_SCORE_MAX)
    errors.minScore = `Use a score from 0 to ${BAND_MIN_SCORE_MAX}`;
  else if (decimals(text) > 2) errors.minScore = 'Use at most 2 decimal places';
  else {
    const clash = others.find((b) => b.minScore === min);
    if (clash) {
      errors.minScore = `${clash.label}${clash.status === 'Active' ? '' : ' (inactive)'} already starts at ${formatScore(min)}`;
    }
  }

  if (values.description.trim().length > BAND_DESCRIPTION_MAX) {
    errors.description = `Use at most ${BAND_DESCRIPTION_MAX} characters`;
  }
  return errors;
}
