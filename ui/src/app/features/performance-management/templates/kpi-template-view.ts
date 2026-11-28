import {
  KPI_FREQUENCIES,
  KpiDirection,
  KpiFrequency,
  KpiMeasurementType,
  KpiScoringMethod,
  KpiTemplate,
} from '../../../core/models/kpi.models';
import {
  KPI_MAX_ACHIEVEMENT_LIMIT,
  KPI_SAFETY_CEILING_PCT,
  KpiRuleInput,
  kpiAchievement,
  kpiWeightedScore,
  validateKpiRule,
} from '../../../core/utilities/kpi-calculation';

/**
 * The KPI templates screen in plain terms: how a rule is summarised, explained and tried out, and
 * the checks the form makes before saving. The figures come from `kpi-calculation` (the mirror of
 * the API's `KpiCalculator`), so a preview here matches what the server will calculate; the server
 * still decides.
 */

export const TEMPLATE_CODE_MAX = 20;
export const TEMPLATE_NAME_MAX = 150;
export const TEMPLATE_DESCRIPTION_MAX = 500;
export const TEMPLATE_UNIT_MAX = 20;
/** The API's code rule: upper-case letters, digits and dashes, not starting with a dash. */
export const TEMPLATE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;

// ---- Scoring methods ------------------------------------------------------------------------

export interface MethodChoice {
  value: KpiScoringMethod;
  label: string;
  /** Short label for the filter chips. */
  chip: string;
  hint: string;
  icon: string;
}

export const METHOD_CHOICES: readonly MethodChoice[] = [
  {
    value: 'Direct Percentage',
    label: 'Percent of target',
    chip: 'Percent',
    hint: 'actual ÷ target, no cap',
    icon: 'percent',
  },
  {
    value: 'Capped Percentage',
    label: 'Percent, capped',
    chip: 'Capped',
    hint: 'percent of target, up to a cap',
    icon: 'vertical_align_top',
  },
  {
    value: 'Rating Based',
    label: 'Rating scale',
    chip: 'Rating',
    hint: 'rating ÷ top of scale',
    icon: 'star',
  },
  {
    value: 'Boolean',
    label: 'Yes / no',
    chip: 'Yes / no',
    hint: 'done = 100, not done = 0',
    icon: 'check',
  },
  {
    value: 'Range Based',
    label: 'Inside a range',
    chip: 'Range',
    hint: 'in range = 100%',
    icon: 'sync_alt',
  },
];

export const methodChoice = (method: KpiScoringMethod): MethodChoice =>
  METHOD_CHOICES.find((m) => m.value === method) ?? METHOD_CHOICES[0];

/** The directions offered for the percent methods (Range Based has its own, fixed one). */
export const DIRECTION_CHOICES: readonly { value: KpiDirection; label: string; icon: string }[] = [
  { value: 'Higher Is Better', label: 'Higher is better', icon: 'arrow_upward' },
  { value: 'Lower Is Better', label: 'Lower is better', icon: 'arrow_downward' },
  { value: 'Exact Target', label: 'Exact target', icon: 'adjust' },
];

/** Measurement types for the percent methods; Rating and Boolean belong to their own methods. */
export const PERCENT_MEASUREMENT_TYPES: readonly KpiMeasurementType[] = [
  'Number',
  'Percentage',
  'Currency',
  'Hours',
];

export const FREQUENCY_CHOICES: readonly KpiFrequency[] = KPI_FREQUENCIES;

/** Rating, yes/no and range scoring do not use the direction or measurement type the user picks. */
export const usesDirection = (method: KpiScoringMethod): boolean =>
  method === 'Direct Percentage' || method === 'Capped Percentage';

// ---- Numbers --------------------------------------------------------------------------------

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const TWO = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `50,000`, `2.5`, at most 4 decimals. */
export const num = (value: number): string => NUMBER.format(value);
/** `104.21`, always 2 decimals. */
export const two = (value: number): string => TWO.format(value);

/** A value with its unit: `95%`, `50,000 MMK`, `24 hours`, `5 points`. */
export function withUnit(value: number, unit: string | null | undefined): string {
  const u = unit?.trim();
  if (!u) return num(value);
  return u === '%' ? `${num(value)}%` : `${num(value)} ${u}`;
}

/** Rounds to 4 decimals (the precision of a target), for the example results. */
const round4 = (value: number): number => Math.round(value * 10000) / 10000;

// ---- The rule of a template, in words -------------------------------------------------------

export interface ScoringSummary {
  icon: string;
  title: string;
  detail: string;
}

/** The list's "How it's scored" cell: `Higher is better · Capped at 105%`, `Rating 0–5`. */
export function scoringSummary(t: KpiTemplate): ScoringSummary {
  switch (t.scoringMethod) {
    case 'Rating Based':
      return {
        icon: 'star',
        title: `Rating 0–${num(t.maxRating ?? 0)}`,
        detail: `rating ÷ ${num(t.maxRating ?? 0)}`,
      };
    case 'Boolean':
      return { icon: 'check', title: 'Yes / no', detail: 'done 100%, not done 0%' };
    case 'Range Based':
      return {
        icon: 'sync_alt',
        title: 'Inside a range',
        detail: `${rangeText(t)} scores 100%`,
      };
    default: {
      const d = DIRECTION_CHOICES.find((c) => c.value === t.direction) ?? DIRECTION_CHOICES[0];
      return {
        icon: d.icon,
        title: d.label,
        detail: t.maxAchievementPct === null ? 'No cap' : `Capped at ${num(t.maxAchievementPct)}%`,
      };
    }
  }
}

function rangeText(t: Pick<KpiTemplate, 'rangeMin' | 'rangeMax' | 'unit'>): string {
  const min = num(t.rangeMin ?? 0);
  const max = withUnit(t.rangeMax ?? 0, t.unit);
  return `${min}–${max}`;
}

/**
 * The target as shown in the list. Range Based shows its range (the target is not used to score
 * it) and yes/no shows "Done".
 */
export function targetText(t: KpiTemplate): string {
  if (t.scoringMethod === 'Boolean') return 'Done';
  if (t.scoringMethod === 'Range Based') return rangeText(t);
  return withUnit(t.defaultTarget, t.unit);
}

/** The highest achievement a method can reach before any cap: 100 for the methods that top out there. */
const topsOutAt100 = (rule: KpiRuleInput): boolean =>
  rule.scoringMethod === 'Rating Based' ||
  rule.scoringMethod === 'Boolean' ||
  rule.scoringMethod === 'Range Based' ||
  rule.direction === 'Exact Target';

/** One sentence that explains the rule: "Reaching 95% scores 100%; more scores higher. Never more than 105%." */
export function ruleSentence(rule: KpiRuleInput, unit: string | null): string {
  const cap = rule.maxAchievementPct;
  const t = withUnit(rule.target, unit);
  let text: string;
  switch (rule.scoringMethod) {
    case 'Rating Based': {
      const max = rule.maxRating ?? 0;
      const example = max > 0 ? round4((max * 3) / 5) : 0;
      text = `The rating is divided by ${num(max)}. A ${num(max)} scores 100%, a ${num(example)} scores ${num(
        max > 0 ? round4((example / max) * 100) : 0,
      )}%.`;
      break;
    }
    case 'Boolean':
      text = 'Done scores 100%, not done scores 0%.';
      break;
    case 'Range Based': {
      const min = num(rule.rangeMin ?? 0);
      const max = num(rule.rangeMax ?? 0);
      text = `Anything from ${min} to ${withUnit(rule.rangeMax ?? 0, unit)} scores 100%. Below it scores result ÷ ${min}, above it ${max} ÷ result.`;
      break;
    }
    default:
      switch (rule.direction) {
        case 'Lower Is Better':
          text =
            rule.target === 0
              ? 'Only a result of 0 scores 100%; anything above 0 scores 0%.'
              : `Reaching ${t} scores 100%; less scores higher and a result of 0 scores the ${num(
                  cap ?? 0,
                )}% cap.`;
          break;
        case 'Exact Target':
          text = `Hitting ${t} exactly scores 100%; being off in either direction loses points.`;
          break;
        default:
          text =
            cap === null
              ? `Reaching ${t} scores 100%; more scores higher, up to the ${KPI_SAFETY_CEILING_PCT}% safety ceiling.`
              : `Reaching ${t} scores 100%; more scores higher. Never more than ${num(cap)}%.`;
      }
  }
  if (cap !== null && cap < 100 && rule.direction !== 'Lower Is Better') {
    text += ` No result scores more than ${num(cap)}%.`;
  }
  return text;
}

/**
 * Advice about a cap that does not do what it seems to: below 100% it cuts even a perfect result;
 * on a method that never scores above 100% (exact target, rating, yes/no, range) a cap of 100% or
 * more changes nothing. Null when the cap is fine or absent.
 */
export function capAdvice(rule: KpiRuleInput): string | null {
  const cap = rule.maxAchievementPct;
  if (cap === null || !Number.isFinite(cap) || cap < 1) return null;
  if (cap < 100) {
    return `A cap of ${num(cap)}% is below 100%: even a perfect result scores only ${num(cap)}%.`;
  }
  if (topsOutAt100(rule)) {
    return `This method never scores above 100%, so a ${num(cap)}% cap changes nothing.`;
  }
  return null;
}

// ---- Trying a result ------------------------------------------------------------------------

export type TryResult =
  | {
      ok: true;
      achievement: number;
      points: number;
      /** How the achievement was found: `99 ÷ 95 × 100`. */
      formula: string;
      /** `Cut to the 105% cap`, `Below 0 counts as 0%`, or empty. */
      note: string;
      capped: boolean;
    }
  | { ok: false; message: string };

/** The achievement before the cap, the 0 floor and the safety ceiling, with its formula. */
function rawFormula(rule: KpiRuleInput, a: number): { raw: number; formula: string } {
  const t = rule.target;
  switch (rule.scoringMethod) {
    case 'Boolean':
      return a === 1 ? { raw: 100, formula: 'Done = 100%' } : { raw: 0, formula: 'Not done = 0%' };
    case 'Rating Based': {
      const max = rule.maxRating ?? 1;
      return { raw: (a / max) * 100, formula: `${num(a)} ÷ ${num(max)} × 100` };
    }
    case 'Range Based': {
      const min = rule.rangeMin ?? 0;
      const max = rule.rangeMax ?? 0;
      if (a >= min && a <= max) {
        return { raw: 100, formula: `Inside ${num(min)}–${num(max)} = 100%` };
      }
      if (a < min) {
        return a <= 0
          ? { raw: 0, formula: '0 or less = 0%' }
          : { raw: (a / min) * 100, formula: `${num(a)} ÷ ${num(min)} × 100 (below the range)` };
      }
      return { raw: (max / a) * 100, formula: `${num(max)} ÷ ${num(a)} × 100 (above the range)` };
    }
    default:
      switch (rule.direction) {
        case 'Lower Is Better':
          if (t === 0) {
            return a === 0
              ? { raw: 100, formula: 'Target 0: a result of 0 = 100%' }
              : { raw: 0, formula: 'Target 0: anything above 0 = 0%' };
          }
          if (a === 0) {
            const cap = rule.maxAchievementPct ?? 0;
            return { raw: cap, formula: `A result of 0 scores the cap = ${num(cap)}%` };
          }
          return { raw: (t / a) * 100, formula: `${num(t)} ÷ ${num(a)} × 100` };
        case 'Exact Target':
          return {
            raw: 100 - (Math.abs(a - t) / t) * 100,
            formula: `100 − |${num(a)} − ${num(t)}| ÷ ${num(t)} × 100`,
          };
        default:
          return a <= 0
            ? { raw: 0, formula: '0 or less = 0%' }
            : { raw: (a / t) * 100, formula: `${num(a)} ÷ ${num(t)} × 100` };
      }
  }
}

/**
 * Scores one result the way a scorecard will: achievement (from `kpiAchievement`, so the same
 * rounding as the API) and its points for the given weight, with the formula and what cut it.
 */
export function tryResult(rule: KpiRuleInput, weight: number, actual: number): TryResult {
  const result = kpiAchievement(rule, actual);
  if (!result.ok) {
    return {
      ok: false,
      message: result.fieldErrors['actualValue'] ?? 'Finish the scoring settings to try a result.',
    };
  }
  const { raw, formula } = rawFormula(rule, actual);
  const cap = rule.maxAchievementPct;
  let note = '';
  let capped = false;
  if (cap !== null && raw > cap) {
    note = `Cut to the ${num(cap)}% cap`;
    capped = true;
  } else if (raw > KPI_SAFETY_CEILING_PCT) {
    note = `Cut to the ${KPI_SAFETY_CEILING_PCT}% safety ceiling`;
    capped = true;
  } else if (raw < 0) {
    note = 'Below 0 counts as 0%';
  }
  const points = weight > 0 ? kpiWeightedScore(result.value, weight) : 0;
  return { ok: true, achievement: result.value, points, formula, note, capped };
}

/** Results worth showing in the details table and as quick picks: around the target, the cap and 0. */
export function exampleResults(rule: KpiRuleInput, measurementType: KpiMeasurementType): number[] {
  const t = rule.target;
  let values: number[];
  switch (rule.scoringMethod) {
    case 'Boolean':
      return [0, 1];
    case 'Rating Based': {
      const max = rule.maxRating ?? 5;
      values = [0, (max * 3) / 5, (max * 4) / 5, max];
      break;
    }
    case 'Range Based': {
      const min = rule.rangeMin ?? 1;
      const max = rule.rangeMax ?? 2;
      values = [min / 2, min, max, max * 1.25];
      break;
    }
    default:
      switch (rule.direction) {
        case 'Lower Is Better':
          values = t === 0 ? [0, 1, 2] : [0, t / 2, t, t * 1.5];
          break;
        case 'Exact Target':
          values = [t * 0.8, t * 0.9, t, t * 1.1];
          break;
        default: {
          const over = rule.maxAchievementPct === null ? 1.5 : (rule.maxAchievementPct + 10) / 100;
          values = [t * 0.84, t, t * 1.04, t * over];
        }
      }
  }
  // A percentage result cannot pass 100.
  const limited = measurementType === 'Percentage' ? values.map((v) => Math.min(v, 100)) : values;
  // Whole numbers read better for larger targets (95 gives 80, 95, 99, 100).
  const tidy = (v: number) =>
    rule.scoringMethod !== 'Rating Based' && rule.scoringMethod !== 'Range Based' && t >= 20
      ? Math.round(v)
      : round4(v);
  return [...new Set(limited.map(tidy))].filter((v) => v >= 0).sort((a, b) => a - b);
}

// ---- The form -------------------------------------------------------------------------------

/** The form as typed: numbers are kept as text so "1.23456" can be reported, not silently rounded. */
export interface TemplateFormValues {
  code: string;
  name: string;
  description: string;
  categoryId: number | null;
  departmentId: number | null;
  scoringMethod: KpiScoringMethod;
  direction: KpiDirection;
  measurementType: KpiMeasurementType;
  unit: string;
  defaultTarget: string;
  maxRating: string;
  rangeMin: string;
  rangeMax: string;
  maxAchievementPct: string;
  defaultWeight: string;
  frequency: KpiFrequency;
}

export type TemplateFieldKey = keyof TemplateFormValues;

/** The field order of the form, for the error list and for focusing the first error. */
export const TEMPLATE_FIELD_ORDER: readonly TemplateFieldKey[] = [
  'name',
  'code',
  'description',
  'categoryId',
  'departmentId',
  'scoringMethod',
  'direction',
  'measurementType',
  'unit',
  'defaultTarget',
  'maxRating',
  'rangeMin',
  'rangeMax',
  'maxAchievementPct',
  'defaultWeight',
  'frequency',
];

/** A number typed in the form; null when empty, NaN when it is not a number. */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim().replace(/,/g, '');
  if (trimmed === '') return null;
  return /^-?(\d+\.?\d*|\.\d+)$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

const decimalsOf = (text: string): number => {
  const fraction = text.trim().replace(/,/g, '').split('.')[1] ?? '';
  return fraction.replace(/0+$/, '').length;
};

/** Which number fields a method uses: the others are sent empty. */
export function fieldsInUse(method: KpiScoringMethod, direction: KpiDirection) {
  return {
    target: method !== 'Boolean',
    /** Range Based scores against its range: the target is only shown, and may stay empty. */
    targetRequired: method !== 'Boolean' && method !== 'Range Based',
    maxRating: method === 'Rating Based',
    range: method === 'Range Based',
    cap: method !== 'Direct Percentage' || direction === 'Lower Is Better',
    capRequired: method === 'Capped Percentage' || direction === 'Lower Is Better',
  };
}

/**
 * The rule the form describes, with what the method fixes filled in: Rating and yes/no measure
 * themselves and use Higher Is Better (the API still checks a direction; Lower Is Better would
 * demand a cap), yes/no has a target of 1, Range Based has its own direction. Fields the method
 * does not use are null. Numbers that cannot be read are NaN.
 */
export function ruleOf(v: TemplateFormValues): KpiRuleInput {
  const method = v.scoringMethod;
  const use = fieldsInUse(method, v.direction);
  const direction: KpiDirection =
    method === 'Range Based'
      ? 'Range Based'
      : method === 'Rating Based' || method === 'Boolean'
        ? 'Higher Is Better'
        : v.direction === 'Range Based'
          ? 'Higher Is Better'
          : v.direction;
  const measurementType: KpiMeasurementType =
    method === 'Rating Based'
      ? 'Rating'
      : method === 'Boolean'
        ? 'Boolean'
        : PERCENT_MEASUREMENT_TYPES.includes(v.measurementType)
          ? v.measurementType
          : 'Number';
  return {
    measurementType,
    direction,
    scoringMethod: method,
    target:
      method === 'Boolean'
        ? 1
        : (parseNumber(v.defaultTarget) ?? (method === 'Range Based' ? 0 : Number.NaN)),
    maxRating: use.maxRating ? parseNumber(v.maxRating) : null,
    rangeMin: use.range ? parseNumber(v.rangeMin) : null,
    rangeMax: use.range ? parseNumber(v.rangeMax) : null,
    maxAchievementPct: use.cap ? parseNumber(v.maxAchievementPct) : null,
  };
}

/** Whether every number of the rule can be read, so it can be tried out. */
export function ruleIsComplete(rule: KpiRuleInput): boolean {
  return [rule.target, rule.maxRating, rule.rangeMin, rule.rangeMax, rule.maxAchievementPct].every(
    (n) => n === null || Number.isFinite(n),
  );
}

/** The unit saved: `%` for a percentage, none for yes/no, otherwise what was typed. */
export function unitOf(v: TemplateFormValues): string | null {
  const rule = ruleOf(v);
  if (rule.measurementType === 'Percentage') return '%';
  if (rule.measurementType === 'Boolean') return null;
  return v.unit.trim() || null;
}

/** The weight typed, or 0 when it cannot be read (for the preview's points). */
export function weightOf(v: TemplateFormValues): number {
  const w = parseNumber(v.defaultWeight);
  return w !== null && Number.isFinite(w) && w > 0 && w <= 100 ? w : 0;
}

/**
 * Every check the form can make before saving, by field: required fields, lengths, the code format
 * and duplicates among the loaded templates, decimal places (the API's precision), the weight, and
 * the rule itself through `validateKpiRule` (the API's `KpiRule.Validate`). The server still
 * decides, and alone checks the category and department against the database.
 */
export function templateFormErrors(
  v: TemplateFormValues,
  others: readonly Pick<KpiTemplate, 'code'>[],
): Partial<Record<TemplateFieldKey, string>> {
  const errors: Partial<Record<TemplateFieldKey, string>> = {};
  const name = v.name.trim();
  const code = v.code.trim();

  if (!name) errors.name = 'Enter a KPI name';
  else if (name.length > TEMPLATE_NAME_MAX)
    errors.name = `Use at most ${TEMPLATE_NAME_MAX} characters`;

  if (!code) errors.code = 'Enter a code';
  else if (code.length > TEMPLATE_CODE_MAX)
    errors.code = `Use at most ${TEMPLATE_CODE_MAX} characters`;
  else if (!TEMPLATE_CODE_PATTERN.test(code))
    errors.code = 'Use capital letters, numbers and dashes, e.g. SALES-TARGET';
  else if (others.some((o) => o.code.trim().toUpperCase() === code.toUpperCase()))
    errors.code = `${code} is already used`;

  if (v.description.trim().length > TEMPLATE_DESCRIPTION_MAX)
    errors.description = `Use at most ${TEMPLATE_DESCRIPTION_MAX} characters`;
  if (v.unit.trim().length > TEMPLATE_UNIT_MAX)
    errors.unit = `Use at most ${TEMPLATE_UNIT_MAX} characters`;
  if (v.categoryId === null) errors.categoryId = 'Choose a category';

  const use = fieldsInUse(v.scoringMethod, v.direction);
  const numberField = (
    key: TemplateFieldKey,
    text: string,
    required: string,
    decimals: number,
  ): boolean => {
    const value = parseNumber(text);
    if (value === null) {
      if (required) errors[key] = required;
      return false;
    }
    if (Number.isNaN(value)) {
      errors[key] = 'Enter a number';
      return false;
    }
    if (decimalsOf(text) > decimals) {
      errors[key] = `Use at most ${decimals} decimal places`;
      return false;
    }
    return true;
  };

  if (use.target) {
    numberField('defaultTarget', v.defaultTarget, use.targetRequired ? 'Enter a target' : '', 4);
  }
  if (use.maxRating) numberField('maxRating', v.maxRating, 'Enter the top of the scale', 4);
  if (use.range) {
    numberField('rangeMin', v.rangeMin, 'Enter the lowest result in range', 4);
    numberField('rangeMax', v.rangeMax, 'Enter the highest result in range', 4);
  }
  if (use.cap) {
    numberField(
      'maxAchievementPct',
      v.maxAchievementPct,
      use.capRequired
        ? v.direction === 'Lower Is Better'
          ? 'Lower is better needs a cap: a result of 0 scores it'
          : 'Percent, capped needs a cap'
        : '',
      2,
    );
  }
  if (numberField('defaultWeight', v.defaultWeight, 'Enter a weight', 2)) {
    const w = parseNumber(v.defaultWeight) as number;
    if (w <= 0 || w > 100) errors.defaultWeight = 'Above 0 and up to 100';
  }

  // The rule as the API checks it, on the fields still free of a simpler error.
  const rule = ruleOf(v);
  if (ruleIsComplete(rule)) {
    const ruleErrors = validateKpiRule(rule);
    for (const [field, message] of Object.entries(ruleErrors)) {
      const key = (field === 'target' ? 'defaultTarget' : field) as TemplateFieldKey;
      if (!errors[key]) errors[key] = message;
    }
  }
  const cap = parseNumber(v.maxAchievementPct);
  if (
    use.cap &&
    !errors.maxAchievementPct &&
    cap !== null &&
    (cap < 1 || cap > KPI_MAX_ACHIEVEMENT_LIMIT)
  ) {
    errors.maxAchievementPct = `Between 1 and ${KPI_MAX_ACHIEVEMENT_LIMIT}`;
  }
  return errors;
}

/** The form values of a template (or of a new one). */
export function formValuesOf(t: KpiTemplate | null): TemplateFormValues {
  const text = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n));
  if (!t) {
    return {
      code: '',
      name: '',
      description: '',
      categoryId: null,
      departmentId: null,
      scoringMethod: 'Direct Percentage',
      direction: 'Higher Is Better',
      measurementType: 'Number',
      unit: '',
      defaultTarget: '',
      maxRating: '',
      rangeMin: '',
      rangeMax: '',
      maxAchievementPct: '',
      defaultWeight: '10',
      frequency: 'Quarterly',
    };
  }
  return {
    code: t.code,
    name: t.name,
    description: t.description ?? '',
    categoryId: t.categoryId,
    departmentId: t.departmentId,
    scoringMethod: t.scoringMethod,
    direction: t.direction,
    measurementType: t.measurementType,
    unit: t.unit ?? '',
    defaultTarget: text(t.defaultTarget),
    maxRating: text(t.maxRating),
    rangeMin: text(t.rangeMin),
    rangeMax: text(t.rangeMax),
    maxAchievementPct: text(t.maxAchievementPct),
    defaultWeight: text(t.defaultWeight),
    frequency: t.frequency,
  };
}

/** What is sent to the server: trimmed text, the method's fixed choices and only the numbers it uses. */
export function requestOf(
  v: TemplateFormValues,
): Omit<KpiTemplate, 'id' | 'status' | 'rowVersion'> {
  const rule = ruleOf(v);
  return {
    code: v.code.trim(),
    name: v.name.trim(),
    description: v.description.trim(),
    categoryId: v.categoryId as number,
    departmentId: v.departmentId,
    measurementType: rule.measurementType,
    unit: unitOf(v),
    direction: rule.direction,
    scoringMethod: rule.scoringMethod,
    // Range Based does not score against the target; an empty one is stored as 0.
    defaultTarget: Number.isFinite(rule.target) ? rule.target : 0,
    rangeMin: rule.rangeMin,
    rangeMax: rule.rangeMax,
    maxRating: rule.maxRating,
    defaultWeight: parseNumber(v.defaultWeight) ?? 0,
    maxAchievementPct: rule.maxAchievementPct,
    frequency: v.frequency,
  };
}

/** Whether a template matches the search text (code or name, any case). */
export function matchesTemplateSearch(t: KpiTemplate, search: string): boolean {
  const text = search.trim().toLowerCase();
  return !text || t.code.toLowerCase().includes(text) || t.name.toLowerCase().includes(text);
}

/** The rule of a saved template. */
export const ruleOfTemplate = (t: KpiTemplate): KpiRuleInput => ({
  measurementType: t.measurementType,
  direction: t.direction,
  scoringMethod: t.scoringMethod,
  target: t.defaultTarget,
  rangeMin: t.rangeMin,
  rangeMax: t.rangeMax,
  maxRating: t.maxRating,
  maxAchievementPct: t.maxAchievementPct,
});
