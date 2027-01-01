import { EmploymentType } from '../../../core/models/employee.models';
import {
  OVERTIME_DAY_TYPES,
  OVERTIME_RATE_TYPES,
  OvertimeDayType,
  OvertimeDivisorMethod,
  OvertimePolicy,
  OvertimePolicyGroup,
  OvertimePolicyInput,
  OvertimePolicyRate,
  OvertimePreview,
  OvertimePreviewRequest,
  OvertimeRateType,
  OvertimeRules,
} from '../../../core/models/overtime-policy.models';
import { CompanyRef, JobGradeRef } from '../../../core/models/organization.models';
import { SalaryComponent } from '../../../core/models/payroll.models';
import { sameRateEveryDay, tiersOf } from '../../../core/utilities/overtime-calc';
import { DAY_TYPE_LABELS } from '../../../core/utilities/overtime-policy-rules';

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });

/** "1,700", "0.25". */
export function numberText(value: number): string {
  return NUMBER.format(value);
}

/** "30 min", "2 h", "2 h 30 min". */
export function minutesText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "×1.5", "1,700 per hour", "5,000 per day", "not paid". */
export function rateText(rateType: OvertimeRateType, value: number): string {
  if (value === 0) return 'not paid';
  switch (rateType) {
    case 'Multiplier':
      return `×${numberText(value)}`;
    case 'FixedPerHour':
      return `${numberText(value)} per hour`;
    default:
      return `${numberText(value)} per day`;
  }
}

/** "×1.5 up to 2 h, then ×2". */
export function tiersText(rates: readonly OvertimePolicyRate[], dayType: OvertimeDayType): string {
  return tiersOf(rates, dayType)
    .map((t, i, all) => {
      const rate = rateText(t.rateType, t.value);
      const until = t.toMinutes === null ? '' : ` up to ${minutesText(t.toMinutes)}`;
      return `${i > 0 && i === all.length - 1 ? 'then ' : ''}${rate}${until}`;
    })
    .join(', ');
}

/** "×1.5 · rest day ×2 · public holiday ×3": the normal day, and the days that differ from it. */
export function ratesSummary(
  rules: Pick<
    OvertimeRules,
    'isEligible' | 'rates' | 'nightStart' | 'nightRateType' | 'nightRateValue'
  >,
): string {
  if (!rules.isEligible) return 'Overtime is not paid';
  const normal = tiersText(rules.rates, 'Normal');
  const parts = [normal];
  for (const type of OVERTIME_DAY_TYPES.slice(1)) {
    const text = tiersText(rules.rates, type);
    if (text !== normal) parts.push(`${DAY_TYPE_LABELS[type].toLowerCase()} ${text}`);
  }
  if (rules.nightStart && rules.nightRateType && rules.nightRateValue !== null) {
    parts.push(`night +${rateText(rules.nightRateType, rules.nightRateValue)}`);
  }
  return parts.join(' · ');
}

/** Names for the group of a policy. */
export interface GroupNames {
  companies: readonly CompanyRef[];
  grades: readonly JobGradeRef[];
}

/** The chips of a group: the parts that are set, or just "Everyone". */
export function groupParts(group: OvertimePolicyGroup, names: GroupNames): string[] {
  const parts: string[] = [];
  if (group.companyId !== null) {
    const company = names.companies.find((c) => c.id === group.companyId);
    parts.push(company?.name ?? `Company #${group.companyId}`);
  }
  if (group.jobGradeId !== null) {
    const grade = names.grades.find((g) => g.id === group.jobGradeId);
    parts.push(grade ? `${grade.code} · ${grade.name}` : `Grade #${group.jobGradeId}`);
  }
  if (group.employmentType !== null) parts.push(group.employmentType);
  return parts.length ? parts : ['Everyone'];
}

/** A name for a new policy, from its group. */
export function suggestedName(
  group: {
    companyId: number | null;
    jobGradeId: number | null;
    employmentType: EmploymentType | null;
  },
  names: GroupNames,
): string {
  return `Overtime – ${groupParts(group, names).join(', ')}`.slice(0, 100);
}

const DIVISOR_TEXT: Readonly<Record<OvertimeDivisorMethod, (value: string) => string>> = {
  ActualWorkingDays: () => 'working days of the month × hours a day',
  FixedDays: (v) => `${v} days × hours a day`,
  FixedMonthlyHours: (v) => `${v} hours a month`,
  AnnualWeekly: (v) => `(52 weeks × ${v} hours a week ÷ 12)`,
};

export interface PolicyFact {
  label: string;
  text: string;
}

/** When employees are offered to request the overtime their punches show. */
export function remindersText(
  p: Pick<
    OvertimeRules,
    'promptAfterCheckOut' | 'showMissingRequest' | 'promptMinMinutes' | 'minMinutes'
  >,
): string {
  const when = [
    p.promptAfterCheckOut ? 'after check-out' : '',
    p.showMissingRequest ? 'on days without a request' : '',
  ].filter(Boolean);
  if (!when.length) return 'Off';
  const text = `${when.join(' and ')}, from ${minutesText(Math.max(p.minMinutes, p.promptMinMinutes))} of overtime`;
  return text[0].toUpperCase() + text.slice(1);
}

/** Every rule of a policy in plain words, for the details dialog. */
export function policyFacts(p: OvertimeRules, componentName: (id: number) => string): PolicyFact[] {
  const facts: PolicyFact[] = [];
  const add = (label: string, text: string) => facts.push({ label, text });
  if (!p.isEligible) {
    add('Who is paid', 'Nobody in this group: overtime can be approved, but it is not paid');
  } else if (p.maxBasicSalary !== null) {
    add('Who is paid', `Basic salary up to ${numberText(p.maxBasicSalary)}`);
  }
  if (sameRateEveryDay(p.rates)) {
    add('Every day', tiersText(p.rates, 'Normal'));
  } else {
    for (const type of OVERTIME_DAY_TYPES) add(DAY_TYPE_LABELS[type], tiersText(p.rates, type));
  }
  if (p.divisorMethod !== null) {
    const base =
      p.baseType === 'Basic'
        ? 'Basic salary'
        : `(Basic salary + ${p.componentIds.map(componentName).join(' + ')})`;
    const hours =
      p.hoursMethod === 'FromShift'
        ? `Hours a day from the shift (${numberText(p.hoursPerDay)} without one)`
        : `${numberText(p.hoursPerDay)} hours a day`;
    const divided = DIVISOR_TEXT[p.divisorMethod](numberText(p.divisorValue ?? 0));
    const usesDay = p.divisorMethod === 'ActualWorkingDays' || p.divisorMethod === 'FixedDays';
    add('Hourly rate', `${base} ÷ ${divided}${usesDay ? `. ${hours}` : ''}`);
  }
  add(
    'Paid time',
    p.minutesSource === 'Approved'
      ? 'The approved time'
      : 'The approved time, but not more than the punches show',
  );
  add('One request', `${minutesText(p.minMinutes)} to ${minutesText(p.maxMinutes)}`);
  if (p.thresholdMinutes > 0) {
    add(
      'Threshold',
      p.thresholdMode === 'CountAll'
        ? `Paid only when longer than ${minutesText(p.thresholdMinutes)}`
        : `The first ${minutesText(p.thresholdMinutes)} are not paid`,
    );
  }
  if (p.roundingMode !== 'None') {
    const how = { Down: 'Down to', Nearest: 'To the nearest', Up: 'Up to' }[p.roundingMode];
    add('Rounding', `${how} ${p.roundingMinutes} min`);
  }
  const caps = [
    p.dailyCapMinutes === null ? '' : `${minutesText(p.dailyCapMinutes)} per entry`,
    p.weeklyCapMinutes === null ? '' : `${minutesText(p.weeklyCapMinutes)} a week`,
    p.monthlyCapMinutes === null ? '' : `${minutesText(p.monthlyCapMinutes)} a month`,
  ].filter(Boolean);
  if (caps.length) add('Caps', caps.join(', '));
  add(
    'Over midnight',
    p.splitAtMidnight ? 'Each day by its own kind' : 'The kind of the start day',
  );
  if (p.nightStart && p.nightEnd && p.nightRateType && p.nightRateValue !== null) {
    add(
      'Night premium',
      `${rateText(p.nightRateType, p.nightRateValue)} on top, ${p.nightStart} to ${p.nightEnd}`,
    );
  }
  add(
    'Approved late',
    p.lateApproval === 'Exclude' ? 'Not paid (a warning is shown)' : 'Paid in the next payroll',
  );
  add('Punches', `Show overtime after ${minutesText(p.punchThresholdMinutes)} past the shift end`);
  add('Request reminders', remindersText(p));
  return facts;
}

/** One step of the worked example: the rule in words and, when it helps, the example's numbers. */
export interface FormulaStep {
  label: string;
  formula: string;
  /** The formula with the example's numbers; empty when the line itself shows them. */
  worked: string;
}

const RATE_FORMULA: Readonly<Record<OvertimeRateType, string>> = {
  Multiplier: 'hours × hourly rate × multiplier',
  FixedPerHour: 'hours × amount per hour',
  FixedPerDay: 'amount per day, once per entry',
};

/**
 * How the live example is worked out, step by step: the hourly rate, the paid time, the pay and the total. The numbers
 * come from the request and the result the server sent, so the steps always match the lines shown below them.
 */
export function previewFormula(
  request: OvertimePreviewRequest,
  result: OvertimePreview,
  earnings: readonly Pick<
    SalaryComponent,
    'id' | 'name' | 'type' | 'calculation' | 'value' | 'status'
  >[],
): FormulaStep[] {
  const p = request.policy;
  if (!result.isEligible) return [];
  const steps: FormulaStep[] = [];

  if (result.hourlyRate !== null && p.divisorMethod !== null) {
    const counted =
      p.baseType === 'BasicPlusComponents'
        ? earnings.filter(
            (c) => p.componentIds.includes(c.id) && c.type === 'Earning' && c.status === 'Active',
          )
        : [];
    const base = counted.length
      ? `(Basic salary + ${counted.map((c) => c.name).join(' + ')})`
      : 'Basic salary';
    const amounts = counted.map((c) =>
      c.calculation === 'Fixed' ? c.value : (request.basicSalary * c.value) / 100,
    );
    const baseValue = counted.length
      ? `(${[request.basicSalary, ...amounts].map(numberText).join(' + ')})`
      : numberText(request.basicSalary);
    const fromShift =
      p.hoursMethod === 'FromShift' && request.shiftHours != null && request.shiftHours > 0;
    const hoursWord = fromShift ? 'shift hours' : 'hours a day';
    const hours = numberText(fromShift ? request.shiftHours! : p.hoursPerDay);
    const value = numberText(p.divisorValue ?? 0);
    const [formula, worked] = {
      ActualWorkingDays: [
        `${base} ÷ (working days × ${hoursWord})`,
        `${baseValue} ÷ (${numberText(request.workingDays)} × ${hours})`,
      ],
      FixedDays: [`${base} ÷ (days × ${hoursWord})`, `${baseValue} ÷ (${value} × ${hours})`],
      FixedMonthlyHours: [`${base} ÷ hours a month`, `${baseValue} ÷ ${value}`],
      AnnualWeekly: [`${base} × 12 ÷ (52 × hours a week)`, `${baseValue} × 12 ÷ (52 × ${value})`],
    }[p.divisorMethod];
    steps.push({
      label: 'Hourly rate',
      formula,
      worked: `${worked} = ${numberText(result.hourlyRate)}`,
    });
  }

  const time = ['approved time'];
  if (p.thresholdMinutes > 0) {
    time.push(
      p.thresholdMode === 'ExcessOnly'
        ? `minus the first ${minutesText(p.thresholdMinutes)}`
        : `only when longer than ${minutesText(p.thresholdMinutes)}`,
    );
  }
  if (p.roundingMode !== 'None') {
    const how = { Down: 'rounded down', Nearest: 'rounded', Up: 'rounded up' }[p.roundingMode];
    time.push(`${how} to ${p.roundingMinutes} min`);
  }
  if (p.dailyCapMinutes !== null) time.push(`at most ${minutesText(p.dailyCapMinutes)}`);
  steps.push({
    label: 'Paid time',
    formula: time.join(', '),
    worked:
      result.approvedMinutes === result.payableMinutes
        ? minutesText(result.payableMinutes)
        : `${minutesText(result.approvedMinutes)} → ${minutesText(result.payableMinutes)}`,
  });

  if (!result.lines.length) return steps;
  const used = new Set(
    tiersOf(p.rates, request.dayType)
      .filter((t) => t.value > 0)
      .map((t) => t.rateType),
  );
  const pay = OVERTIME_RATE_TYPES.filter((t) => used.has(t)).map((t) => RATE_FORMULA[t]);
  if (pay.length) steps.push({ label: 'Overtime pay', formula: pay.join('; '), worked: '' });
  if (p.nightStart && p.nightEnd && p.nightRateType && p.nightRateValue) {
    steps.push({
      label: 'Night premium',
      formula: `night ${RATE_FORMULA[p.nightRateType]}, on top`,
      worked: '',
    });
  }
  if (result.lines.length > 1) {
    steps.push({
      label: 'Total',
      formula: 'sum of the lines',
      worked: `${result.lines.map((l) => numberText(l.amount)).join(' + ')} = ${numberText(result.total)}`,
    });
  }
  return steps;
}

/** False when no day is left for a new version: the policy ended on its last used (or only) day. */
export function canRevise(
  p: Pick<OvertimePolicy, 'effectiveFrom' | 'effectiveTo' | 'lastUsedOn'>,
): boolean {
  if (p.effectiveTo === null) return true;
  const fixed =
    p.lastUsedOn !== null && p.lastUsedOn > p.effectiveFrom ? p.lastUsedOn : p.effectiveFrom;
  return p.effectiveTo > fixed;
}

/** Everyone first, then by group name, newest version first. */
export function comparePolicies(names: GroupNames) {
  const group = (p: OvertimePolicyGroup) => groupParts(p, names).join(' ');
  return (a: OvertimePolicy, b: OvertimePolicy): number =>
    Number(b.isDefault) - Number(a.isDefault) ||
    group(a).localeCompare(group(b)) ||
    b.effectiveFrom.localeCompare(a.effectiveFrom);
}

/**
 * What a new policy starts from: the default rules and the same rate every day, paid as an
 * amount per hour that is still to be entered (NaN is an empty number field).
 */
export function newPolicyInput(effectiveFrom: string): OvertimePolicyInput {
  return {
    name: '',
    companyId: null,
    jobGradeId: null,
    employmentType: null,
    effectiveFrom,
    effectiveTo: null,
    isEligible: true,
    maxBasicSalary: null,
    baseType: 'Basic',
    componentIds: [],
    divisorMethod: 'ActualWorkingDays',
    divisorValue: null,
    hoursMethod: 'Fixed',
    hoursPerDay: 8,
    minutesSource: 'Approved',
    minMinutes: 15,
    maxMinutes: 720,
    thresholdMinutes: 0,
    thresholdMode: 'CountAll',
    roundingMode: 'None',
    roundingMinutes: 1,
    dailyCapMinutes: null,
    weeklyCapMinutes: null,
    monthlyCapMinutes: null,
    splitAtMidnight: false,
    nightStart: null,
    nightEnd: null,
    nightRateType: null,
    nightRateValue: null,
    lateApproval: 'Exclude',
    punchThresholdMinutes: 30,
    promptAfterCheckOut: true,
    showMissingRequest: true,
    promptMinMinutes: 15,
    rates: OVERTIME_DAY_TYPES.map((dayType) => ({
      dayType,
      fromMinutes: 0,
      toMinutes: null,
      rateType: 'FixedPerHour',
      value: NaN,
    })),
  };
}
