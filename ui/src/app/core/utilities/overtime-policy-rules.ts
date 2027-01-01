import {
  OVERTIME_DAY_TYPES,
  OvertimeDayType,
  OvertimeDivisorMethod,
  OvertimePolicyInput,
  OvertimePolicyRate,
  OvertimePolicyRevision,
  OvertimeRateType,
  OvertimeRules,
} from '../models/overtime-policy.models';
import { needsHourlyRate, tiersOf } from './overtime-calc';

/**
 * What the server checks on every save of an overtime policy (the rules of docs/modules/overtime-policy.md
 * and the checks of `pay.OvertimePolicy`). Shared by the form and the mock service.
 */

/** Longest policy name. */
export const OVERTIME_POLICY_NAME_MAX = 100;

/** Highest divisor value per method; the lowest is 1. */
export const DIVISOR_MAX: Readonly<Record<OvertimeDivisorMethod, number | null>> = {
  ActualWorkingDays: null,
  FixedDays: 31,
  FixedMonthlyHours: 744,
  AnnualWeekly: 168,
};

/** The server's limits. */
export const MAX_MULTIPLIER = 100;
export const MAX_AMOUNT = 1_000_000_000;
export const MAX_TIER_MINUTES = 1440;
export const MAX_RATES = 100;
export const MAX_COMPONENTS = 50;

export const DAY_TYPE_LABELS: Readonly<Record<OvertimeDayType, string>> = {
  Normal: 'Normal day',
  RestDay: 'Rest day',
  PublicHoliday: 'Public holiday',
  CompanyHoliday: 'Company holiday',
};

export type OvertimePolicyErrors = Record<string, string>;

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isWhole = (value: unknown): value is number => isNumber(value) && Number.isInteger(value);

/** No more than `digits` decimals as written. */
function fits(value: number, digits: number): boolean {
  const text = String(value);
  return !text.includes('e') && (text.split('.')[1]?.length ?? 0) <= digits;
}

/** Why a rate is too high, or ''. */
function rateLimitError(rateType: OvertimeRateType | null, value: number): string {
  if (rateType === 'Multiplier') {
    return value > MAX_MULTIPLIER ? `A multiple is at most ${MAX_MULTIPLIER}.` : '';
  }
  return value > MAX_AMOUNT ? 'An amount is at most 1,000,000,000.' : '';
}

export interface TierProblem {
  message: string;
  /** Position of the range, and which of its fields is wrong. */
  index: number;
  field: 'value' | 'toMinutes';
}

/** The first thing wrong with the tiers of one kind of day, or null. */
export function tierProblem(
  rates: readonly OvertimePolicyRate[],
  dayType: OvertimeDayType,
): TierProblem | null {
  const tiers = tiersOf(rates, dayType);
  const problem = (message: string, index = 0, field: TierProblem['field'] = 'value') => ({
    message,
    index,
    field,
  });
  if (!tiers.length) return problem('Add a rate.');
  if (tiers[0].fromMinutes !== 0) return problem('The first range must start at 0.');
  for (const [index, tier] of tiers.entries()) {
    const last = index === tiers.length - 1;
    if (!isNumber(tier.value) || tier.value < 0) {
      return problem('Enter a rate of 0 or more.', index);
    }
    if (!fits(tier.value, 4)) return problem('A rate has at most 4 decimals.', index);
    const limit = rateLimitError(tier.rateType, tier.value);
    if (limit) return problem(limit, index);
    if (last) {
      if (tier.toMinutes !== null) {
        return problem('The last range must be open ended.', index, 'toMinutes');
      }
    } else if (!isWhole(tier.toMinutes) || tier.toMinutes <= tier.fromMinutes) {
      return problem('Each range must end after it starts.', index, 'toMinutes');
    } else if (tier.toMinutes > MAX_TIER_MINUTES) {
      return problem('A range ends at 1,440 minutes (24 hours) at most.', index, 'toMinutes');
    } else if (tier.toMinutes !== tiers[index + 1].fromMinutes) {
      return problem('Ranges must follow each other without a gap or overlap.', index, 'toMinutes');
    }
  }
  return null;
}

export function tierError(rates: readonly OvertimePolicyRate[], dayType: OvertimeDayType): string {
  return tierProblem(rates, dayType)?.message ?? '';
}

/** One broken rule, as the API words it: the message on the field, and the summary when it is the only one. */
export interface OvertimePolicyViolation {
  field: string;
  message: string;
  summary: string;
}

/** The API's summary: the rule itself when there is one, otherwise a general sentence. */
export function violationSummary(violations: readonly OvertimePolicyViolation[]): string {
  return violations.length === 1
    ? violations[0].summary
    : 'One or more validation errors occurred.';
}

/** The first message of each field. */
export function violationErrors(
  violations: readonly OvertimePolicyViolation[],
): OvertimePolicyErrors {
  const errors: OvertimePolicyErrors = {};
  for (const { field, message } of violations) errors[field] ??= message;
  return errors;
}

/** Collects broken rules in the API's order. */
class Violations {
  readonly list: OvertimePolicyViolation[] = [];

  add(field: string, message: string, summary = message): void {
    this.list.push({ field, message, summary });
  }

  addIf(condition: boolean, field: string, message: string, summary = message): void {
    if (condition) this.add(field, message, summary);
  }
}

const maxOf = (type: OvertimeRateType | null): number =>
  type === null || type === 'Multiplier' ? MAX_MULTIPLIER : MAX_AMOUNT;

const outside = (value: unknown, min: number, max: number): boolean =>
  !isWhole(value) || value < min || value > max;

function checkDivisor(v: Violations, rules: OvertimeRules): void {
  const value = rules.divisorValue;
  if (rules.divisorMethod === null) {
    v.addIf(
      needsHourlyRate(rules),
      'divisorMethod',
      'Choose how the hourly rate is worked out: a rate is a multiple of it.',
    );
    v.addIf(value !== null, 'divisorValue', 'Leave this empty without a method.');
    return;
  }
  const limit = DIVISOR_MAX[rules.divisorMethod];
  if (limit === null) {
    v.addIf(value !== null, 'divisorValue', 'Leave this empty for the actual working days.');
    return;
  }
  const unit = {
    FixedDays: 'days',
    FixedMonthlyHours: 'hours a month',
    AnnualWeekly: 'hours a week',
  }[rules.divisorMethod as 'FixedDays' | 'FixedMonthlyHours' | 'AnnualWeekly'];
  v.addIf(
    !isNumber(value) || value < 1 || value > limit || !fits(value, 4),
    'divisorValue',
    `Enter 1 to ${limit} ${unit}, with up to 4 decimal places.`,
  );
}

function checkNight(v: Violations, rules: OvertimeRules): void {
  const { nightStart, nightEnd, nightRateType, nightRateValue: value } = rules;
  if (nightStart === null && nightEnd === null && nightRateType === null && value === null) return;
  v.addIf(!nightStart, 'nightStart', 'Night start is required with a night premium.');
  v.addIf(!nightEnd, 'nightEnd', 'Night end is required with a night premium.');
  v.addIf(!!nightStart && nightEnd === nightStart, 'nightEnd', 'Must differ from the night start.');
  v.addIf(!nightRateType, 'nightRateType', 'Night rate type is required with a night premium.');
  v.addIf(
    (nightRateType as OvertimeRateType | null) === 'FixedPerDay',
    'nightRateType',
    'A night premium is a multiple or an amount per hour.',
  );
  const max = maxOf(nightRateType);
  v.addIf(
    !isNumber(value) || value <= 0 || !fits(value, 4) || value > max,
    'nightRateValue',
    `Enter a value above 0, at most ${max}, with up to 4 decimal places.`,
  );
}

function checkRates(v: Violations, rates: readonly OvertimePolicyRate[]): void {
  if (!rates.length) return v.add('rates', 'Add the rates.');
  if (rates.length > MAX_RATES) return v.add('rates', `Add at most ${MAX_RATES} rates.`);
  v.addIf(
    rates.some(
      (r) => !isNumber(r.value) || r.value < 0 || !fits(r.value, 4) || r.value > maxOf(r.rateType),
    ),
    'rates',
    `A rate must be 0 or more, with up to 4 decimal places (a multiple at most ${MAX_MULTIPLIER}, an amount at most ${MAX_AMOUNT}).`,
  );
  for (const dayType of OVERTIME_DAY_TYPES) {
    const tiers = tiersOf(rates, dayType);
    if (!tiers.length) {
      v.add('rates', `Add a rate for ${dayType}.`);
      continue;
    }
    const broken =
      tiers[0].fromMinutes !== 0 ||
      tiers[tiers.length - 1].toMinutes !== null ||
      tiers.some(
        (t) =>
          outside(t.fromMinutes, 0, MAX_TIER_MINUTES) ||
          (t.toMinutes !== null && outside(t.toMinutes, t.fromMinutes + 1, MAX_TIER_MINUTES)),
      ) ||
      tiers.some((t, i) => i > 0 && tiers[i - 1].toMinutes !== t.fromMinutes);
    v.addIf(
      broken,
      'rates',
      `The tiers of ${dayType} must start at 0 minutes, follow each other without a gap (up to ${MAX_TIER_MINUTES} minutes) and end open.`,
    );
  }
}

/** Every broken rule of the rules and the name, in the API's order. */
export function overtimeRuleViolations(
  rules: OvertimeRules & { name: string },
): OvertimePolicyViolation[] {
  const v = new Violations();
  const name = rules.name?.trim() ?? '';
  const salary = rules.maxBasicSalary;
  const hours = rules.hoursPerDay;
  v.addIf(!name, 'name', 'Policy name is required.');
  v.addIf(
    name.length > OVERTIME_POLICY_NAME_MAX,
    'name',
    `Policy name must be at most ${OVERTIME_POLICY_NAME_MAX} characters.`,
  );
  v.addIf(
    salary !== null &&
      (!isNumber(salary) || salary <= 0 || salary > MAX_AMOUNT || !fits(salary, 2)),
    'maxBasicSalary',
    `Enter an amount above 0, at most ${MAX_AMOUNT}, with up to 2 decimal places.`,
  );
  v.addIf(
    !isNumber(hours) || hours <= 0 || hours > 24 || !fits(hours, 2),
    'hoursPerDay',
    'Enter hours above 0, at most 24, with up to 2 decimal places.',
  );
  v.addIf(outside(rules.minMinutes, 15, 720), 'minMinutes', 'Enter 15 to 720 minutes.');
  v.addIf(outside(rules.maxMinutes, 15, 720), 'maxMinutes', 'Enter 15 to 720 minutes.');
  v.addIf(
    rules.minMinutes > rules.maxMinutes,
    'maxMinutes',
    'Must be at least the minimum minutes.',
  );
  v.addIf(outside(rules.thresholdMinutes, 0, 720), 'thresholdMinutes', 'Enter 0 to 720 minutes.');
  v.addIf(outside(rules.roundingMinutes, 1, 60), 'roundingMinutes', 'Enter 1 to 60 minutes.');
  for (const field of ['dailyCapMinutes', 'weeklyCapMinutes', 'monthlyCapMinutes'] as const) {
    const cap = rules[field];
    v.addIf(cap !== null && (!isWhole(cap) || cap <= 0), field, 'Must be greater than 0.');
  }
  v.addIf(
    outside(rules.punchThresholdMinutes, 0, 720),
    'punchThresholdMinutes',
    'Enter 0 to 720 minutes.',
  );
  v.addIf(outside(rules.promptMinMinutes, 15, 720), 'promptMinMinutes', 'Enter 15 to 720 minutes.');
  if (rules.baseType === 'BasicPlusComponents') {
    const ids = rules.componentIds;
    v.addIf(!ids.length, 'componentIds', 'Choose at least one component.');
    v.addIf(
      ids.length > MAX_COMPONENTS,
      'componentIds',
      `Choose at most ${MAX_COMPONENTS} components.`,
    );
    v.addIf(new Set(ids).size !== ids.length, 'componentIds', 'Choose each component once.');
  }
  checkDivisor(v, rules);
  checkNight(v, rules);
  checkRates(v, rules.rates);
  return v.list;
}

/** Field → first message for everything that is wrong with the rules and the name. Empty when fine. */
export function overtimeRuleErrors(rules: OvertimeRules & { name: string }): OvertimePolicyErrors {
  return violationErrors(overtimeRuleViolations(rules));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The dates, then the rules: what the server checks before it looks at other records. */
export function overtimePolicyViolations(
  input: OvertimePolicyInput | OvertimePolicyRevision,
): OvertimePolicyViolation[] {
  const v = new Violations();
  const from = ISO_DATE.test(input.effectiveFrom ?? '');
  v.addIf(!from, 'effectiveFrom', 'Start date is required.');
  if (from && 'effectiveTo' in input && input.effectiveTo !== null) {
    v.addIf(
      input.effectiveTo < input.effectiveFrom,
      'effectiveTo',
      'Must be on or after the start date.',
      'The end date cannot be before the start date.',
    );
  }
  return [...v.list, ...overtimeRuleViolations(input)];
}

export function overtimePolicyErrors(
  input: OvertimePolicyInput | OvertimePolicyRevision,
): OvertimePolicyErrors {
  return violationErrors(overtimePolicyViolations(input));
}

/** The fields sent to the server, without the read-only ones. */
export function overtimePolicyInput(policy: OvertimePolicyInput): OvertimePolicyInput {
  return {
    name: policy.name,
    companyId: policy.companyId,
    jobGradeId: policy.jobGradeId,
    employmentType: policy.employmentType,
    effectiveFrom: policy.effectiveFrom,
    effectiveTo: policy.effectiveTo,
    isEligible: policy.isEligible,
    maxBasicSalary: policy.maxBasicSalary,
    baseType: policy.baseType,
    componentIds: policy.componentIds,
    divisorMethod: policy.divisorMethod,
    divisorValue: policy.divisorValue,
    hoursMethod: policy.hoursMethod,
    hoursPerDay: policy.hoursPerDay,
    minutesSource: policy.minutesSource,
    minMinutes: policy.minMinutes,
    maxMinutes: policy.maxMinutes,
    thresholdMinutes: policy.thresholdMinutes,
    thresholdMode: policy.thresholdMode,
    roundingMode: policy.roundingMode,
    roundingMinutes: policy.roundingMinutes,
    dailyCapMinutes: policy.dailyCapMinutes,
    weeklyCapMinutes: policy.weeklyCapMinutes,
    monthlyCapMinutes: policy.monthlyCapMinutes,
    splitAtMidnight: policy.splitAtMidnight,
    nightStart: policy.nightStart,
    nightEnd: policy.nightEnd,
    nightRateType: policy.nightRateType,
    nightRateValue: policy.nightRateValue,
    lateApproval: policy.lateApproval,
    punchThresholdMinutes: policy.punchThresholdMinutes,
    promptAfterCheckOut: policy.promptAfterCheckOut,
    showMissingRequest: policy.showMissingRequest,
    promptMinMinutes: policy.promptMinMinutes,
    rates: policy.rates.map(({ dayType, fromMinutes, toMinutes, rateType, value }) => ({
      dayType,
      fromMinutes,
      toMinutes,
      rateType,
      value,
    })),
  };
}
