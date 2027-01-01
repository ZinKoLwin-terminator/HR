import { addDays, dayOfWeek, timeToMinutes } from '../../shared/utilities/date.util';
import { Holiday, Shift } from '../models/attendance.models';
import { EmploymentType } from '../models/employee.models';
import {
  OVERTIME_DAY_TYPES,
  OVERTIME_RATE_TYPES,
  OvertimeDayType,
  OvertimePolicyGroup,
  OvertimePolicyRate,
  OvertimePreview,
  OvertimePreviewRequest,
  OvertimeRateType,
  OvertimeRules,
  PayslipOvertimeKind,
} from '../models/overtime-policy.models';
import { PayLine, SalaryComponent } from '../models/payroll.models';
import { Fraction, ZERO, add, compare, divide, fraction, multiply, ratio, round } from './fraction';
import { holidayAppliesTo } from './holiday-scope';

/**
 * Overtime pay, as docs/modules/overtime-policy.md describes it: which policy applies, the kind of day
 * and how the entries of one employee are paid. The API implements the same rules and runs the same
 * golden cases (docs/test-data/overtime-golden.json). SAMPLE rules, not statutory calculations.
 */

const DAY = 24 * 60;

export const OVERTIME_PAY_NAME = 'Overtime pay';
export const OVERTIME_NIGHT_NAME = 'Overtime night premium';
const DAY_TYPE_NAMES: Readonly<Record<OvertimeDayType, string>> = {
  Normal: 'Overtime – Normal day',
  RestDay: 'Overtime – Rest day',
  PublicHoliday: 'Overtime – Public holiday',
  CompanyHoliday: 'Overtime – Company holiday',
};
const NAME_ORDER: readonly string[] = [
  OVERTIME_PAY_NAME,
  ...OVERTIME_DAY_TYPES.map((t) => DAY_TYPE_NAMES[t]),
  OVERTIME_NIGHT_NAME,
];

/** The widest limits of a request: `att.OvertimeRecord` allows no more, a policy can only be stricter. */
export const OVERTIME_MIN_MINUTES = 15;
export const OVERTIME_MAX_MINUTES = 12 * 60;

/** "15 minutes and 12 hours" for the widest limits, else "30 and 240 minutes" (as the server words it). */
export function overtimeRangeText(min: number, max: number): string {
  return min === OVERTIME_MIN_MINUTES && max === OVERTIME_MAX_MINUTES
    ? '15 minutes and 12 hours'
    : `${min} and ${max} minutes`;
}

// ---- Which policy applies ---------------------------------------------------------------------

interface PolicyVersion extends OvertimePolicyGroup {
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** In force on `date` (both ends included). */
export function isInForce(
  policy: Pick<PolicyVersion, 'effectiveFrom' | 'effectiveTo'>,
  date: string,
): boolean {
  return (
    policy.effectiveFrom <= date && (policy.effectiveTo === null || policy.effectiveTo >= date)
  );
}

/** Company 4, job grade 2, employment type 1: the highest total wins. */
export function groupPoints(group: OvertimePolicyGroup): number {
  return (
    (group.companyId === null ? 0 : 4) +
    (group.jobGradeId === null ? 0 : 2) +
    (group.employmentType === null ? 0 : 1)
  );
}

export function sameGroup(a: OvertimePolicyGroup, b: OvertimePolicyGroup): boolean {
  return (
    a.companyId === b.companyId &&
    a.jobGradeId === b.jobGradeId &&
    a.employmentType === b.employmentType
  );
}

/** The part of an employee the policy depends on. */
export interface OvertimeEmployeeGroup {
  companyId: number;
  jobGradeId: number;
  employmentType: EmploymentType;
}

/** The policy of an employee on a date: the most specific one in force, used as a whole. */
export function resolveOvertimePolicy<T extends PolicyVersion>(
  policies: readonly T[],
  employee: OvertimeEmployeeGroup,
  date: string,
): T | null {
  let best: T | null = null;
  for (const p of policies) {
    const applies =
      isInForce(p, date) &&
      (p.companyId === null || p.companyId === employee.companyId) &&
      (p.jobGradeId === null || p.jobGradeId === employee.jobGradeId) &&
      (p.employmentType === null || p.employmentType === employee.employmentType);
    if (applies && (!best || groupPoints(p) > groupPoints(best))) best = p;
  }
  return best;
}

// ---- Kind of day ------------------------------------------------------------------------------

/**
 * A holiday of the employee's company wins, then a weekday the shift does not work; without a shift
 * the business weekend is the rest day. On a rotation pass `dayRulesFor(day, shift)` from
 * `shift-rotation.ts` as `shift`: an Off step is then a rest day, a working step a normal day.
 */
export function classifyOvertimeDay(
  date: string,
  companyId: number,
  shift: Pick<Shift, 'workDays'> | null | undefined,
  holidays: readonly Pick<Holiday, 'date' | 'type' | 'companyId'>[],
  weekendDays: readonly number[],
): OvertimeDayType {
  const holiday = holidays.find((h) => h.date === date && holidayAppliesTo(h, companyId));
  if (holiday) return holiday.type === 'Public' ? 'PublicHoliday' : 'CompanyHoliday';
  const weekday = dayOfWeek(date);
  const rest = shift ? !shift.workDays.includes(weekday) : weekendDays.includes(weekday);
  return rest ? 'RestDay' : 'Normal';
}

/** A start and end of day as minutes from 00:00; an end before the start is the next day. */
export function minuteRange(start: string, end: string): { start: number; end: number } {
  const from = timeToMinutes(start);
  const to = timeToMinutes(end);
  return { start: from, end: to < from ? to + DAY : to };
}

/** Hours of a shift without its break. */
export function shiftHours(shift: Pick<Shift, 'startTime' | 'endTime' | 'breakMinutes'>): number {
  const { start, end } = minuteRange(shift.startTime, shift.endTime);
  return (end - start - shift.breakMinutes) / 60;
}

// ---- Calculation ------------------------------------------------------------------------------

/** The rules the calculator reads. Names, groups and dates are the caller's business. */
export type OvertimeCalcRules = Omit<
  OvertimeRules,
  | 'lateApproval'
  | 'punchThresholdMinutes'
  | 'promptAfterCheckOut'
  | 'showMissingRequest'
  | 'promptMinMinutes'
  | 'maxMinutes'
>;

export interface OvertimeEntry {
  id: number;
  date: string;
  startTime: string;
  endTime: string;
  policy: OvertimeCalcRules;
}

/** What an entry pays from: the salary in force on its date and the working days of its month. */
export interface OvertimeMonth {
  basicSalary: number;
  workingDays: number;
  /** Components of the employee's structure. */
  components: readonly Pick<SalaryComponent, 'id' | 'type' | 'calculation' | 'value' | 'status'>[];
}

export interface OvertimeDay {
  dayType: OvertimeDayType;
  /** Hours of the shift in force; null without a shift. */
  shiftHours: number | null;
}

export interface OvertimePunch {
  date: string;
  checkIn: string | null;
  checkOut: string | null;
}

export interface OvertimeCalcInput {
  /** One employee's entries, in any order. */
  entries: readonly OvertimeEntry[];
  /** Given the date (yyyy-MM-dd) of an entry. */
  month: (date: string) => OvertimeMonth;
  day: (date: string) => OvertimeDay;
  punches: readonly OvertimePunch[];
  /** Paid minutes on other payslips (they count for the weekly and monthly caps). */
  priorPaid: readonly { date: string; minutes: number }[];
}

export interface OvertimeDetail {
  recordId: number;
  date: string;
  kind: PayslipOvertimeKind;
  dayType: OvertimeDayType;
  minutes: number;
  rateType: OvertimeRateType | null;
  rateValue: number | null;
  hourlyRate: number | null;
  amount: number;
  approvedMinutes: number;
  note: string | null;
}

/** What happened to one entry, for the warnings of a payroll run. */
export interface OvertimeOutcome {
  recordId: number;
  approvedMinutes: number;
  paidMinutes: number;
  /** Minutes cut by the daily, weekly and monthly caps. */
  cappedMinutes: number;
  unpaid: 'NotEligible' | 'AboveSalaryLimit' | 'NoPunches' | null;
  /** A multiplier had no hourly rate to work with. */
  noWorkingDays: boolean;
}

export interface OvertimeCalcResult {
  payableMinutes: number;
  lines: PayLine[];
  details: OvertimeDetail[];
  outcomes: OvertimeOutcome[];
}

interface Interval {
  start: number;
  end: number;
}

/** Rows that become one payslip line. */
interface Group {
  name: string;
  rateType: OvertimeRateType;
  value: number;
  hourly: Fraction | null;
  minutes: number;
  count: number;
  amount: Fraction;
  date: string;
  recordId: number;
}

const length = (i: Interval): number => i.end - i.start;

/** Monday of the week of `date`. */
const weekOf = (date: string): string => addDays(date, -((dayOfWeek(date) + 6) % 7));

/** The tiers of one kind of day, in order. */
export function tiersOf(
  rates: readonly OvertimePolicyRate[],
  dayType: OvertimeDayType,
): OvertimePolicyRate[] {
  return rates.filter((r) => r.dayType === dayType).sort((a, b) => a.fromMinutes - b.fromMinutes);
}

/** True when the four kinds of day have the same tiers: overtime is then one payslip line. */
export function sameRateEveryDay(rates: readonly OvertimePolicyRate[]): boolean {
  const key = (type: OvertimeDayType) =>
    JSON.stringify(
      tiersOf(rates, type).map((r) => [r.fromMinutes, r.toMinutes, r.rateType, r.value]),
    );
  return OVERTIME_DAY_TYPES.every((t) => key(t) === key('Normal'));
}

/** True when some rate (night included) is a multiple of the hourly rate. */
export function needsHourlyRate(
  rules: Pick<OvertimeRules, 'rates' | 'nightStart' | 'nightRateType'>,
): boolean {
  return (
    rules.rates.some((r) => r.rateType === 'Multiplier') ||
    (rules.nightStart !== null && rules.nightRateType === 'Multiplier')
  );
}

/** The hourly rate, exact; null without a divisor, or when the month has no working days. */
function hourlyRate(
  policy: OvertimeCalcRules,
  month: OvertimeMonth,
  shift: number | null,
): Fraction | null {
  const basic = fraction(month.basicSalary);
  let base = basic;
  if (policy.baseType === 'BasicPlusComponents') {
    for (const c of month.components) {
      const counts =
        policy.componentIds.includes(c.id) && c.type === 'Earning' && c.status === 'Active';
      if (!counts) continue;
      const value = fraction(c.value);
      base = add(
        base,
        c.calculation === 'Fixed' ? value : divide(multiply(basic, value), fraction(100)),
      );
    }
  }
  const hours =
    policy.hoursMethod === 'FromShift' && shift !== null && shift > 0
      ? exactHours(shift)
      : fraction(policy.hoursPerDay);
  const over = (divisor: Fraction, dividend = base): Fraction | null =>
    divisor.n > 0n ? divide(dividend, divisor) : null;
  const value = fraction(policy.divisorValue ?? 0);
  switch (policy.divisorMethod) {
    case 'ActualWorkingDays':
      return over(multiply(fraction(month.workingDays), hours));
    case 'FixedDays':
      return over(multiply(value, hours));
    case 'FixedMonthlyHours':
      return over(value);
    case 'AnnualWeekly':
      return over(multiply(fraction(52), value), multiply(base, fraction(12)));
    default:
      return null;
  }
}

/** Shift hours are whole minutes: 7 h 20 is 440/60 exactly, not 7.333. */
function exactHours(hours: number): Fraction {
  const minutes = Math.round(hours * 60);
  return Math.abs(hours * 60 - minutes) < 1e-6 ? ratio(minutes, 60) : fraction(hours);
}

/** The part of `approved` inside the punches of the date or of the day before (a night shift). */
function punchedPart(
  approved: Interval,
  date: string,
  punches: readonly OvertimePunch[],
): Interval | null {
  const overlap = (punchDate: string, offset: number): Interval | null => {
    const record = punches.find((p) => p.date === punchDate);
    if (!record?.checkIn || !record.checkOut) return null;
    const from = timeToMinutes(record.checkIn);
    let to = timeToMinutes(record.checkOut);
    if (to <= from) to += DAY;
    const start = Math.max(approved.start, from + offset);
    const end = Math.min(approved.end, to + offset);
    return end > start ? { start, end } : null;
  };
  const same = overlap(date, 0);
  const before = overlap(addDays(date, -1), -DAY);
  if (!same || !before) return same ?? before;
  return length(before) > length(same) ? before : same;
}

function roundedMinutes(minutes: number, policy: OvertimeCalcRules): number {
  const unit = policy.roundingMinutes;
  switch (policy.roundingMode) {
    case 'Down':
      return Math.floor(minutes / unit) * unit;
    case 'Nearest':
      return Math.floor((2 * minutes + unit) / (2 * unit)) * unit;
    case 'Up':
      return Math.ceil(minutes / unit) * unit;
    default:
      return minutes;
  }
}

/** Minutes of the interval inside the night window, whichever day the window falls on. */
function nightMinutes(paid: Interval, nightStart: string, nightEnd: string): number {
  const from = timeToMinutes(nightStart);
  let to = timeToMinutes(nightEnd);
  if (to <= from) to += DAY;
  return [-DAY, 0, DAY, 2 * DAY].reduce(
    (sum, offset) =>
      sum + Math.max(0, Math.min(paid.end, to + offset) - Math.max(paid.start, from + offset)),
    0,
  );
}

/** Works out the overtime pay of one employee. Pure: nothing is read or saved. */
export function calculateOvertime(input: OvertimeCalcInput): OvertimeCalcResult {
  const entries = [...input.entries].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const paid = input.priorPaid.map((p) => ({ ...p }));
  const details: OvertimeDetail[] = [];
  const outcomes: OvertimeOutcome[] = [];
  const groups = new Map<string, Group>();
  let payableMinutes = 0;

  for (const entry of entries) {
    const { policy, date } = entry;
    const month = input.month(date);
    const approved = minuteRange(entry.startTime, entry.endTime);
    const notes: string[] = [];
    const outcome: OvertimeOutcome = {
      recordId: entry.id,
      approvedMinutes: length(approved),
      paidMinutes: 0,
      cappedMinutes: 0,
      unpaid: null,
      noWorkingDays: false,
    };
    outcomes.push(outcome);
    const rows: Omit<OvertimeDetail, 'recordId' | 'date' | 'approvedMinutes' | 'note'>[] = [];
    const interval = payableInterval(entry, approved, month, input.punches, paid, notes, outcome);

    if (interval) {
      outcome.paidMinutes = length(interval);
      payableMinutes += length(interval);
      paid.push({ date, minutes: length(interval) });
      const hourly = hourlyRate(policy, month, input.day(date).shiftHours);

      const pay = (
        kind: Exclude<PayslipOvertimeKind, 'None'>,
        dayType: OvertimeDayType,
        name: string,
        rateType: OvertimeRateType,
        value: number,
        minutes: number,
        /** False when the amount per day of this tier was already paid for this entry. */
        counts: boolean,
      ): void => {
        const multiplier = rateType === 'Multiplier';
        const unknown = multiplier && !hourly;
        // Multiply first, divide last: no rounded hourly rate in the arithmetic.
        const amount = unknown
          ? ZERO
          : rateType === 'FixedPerDay'
            ? fraction(counts ? value : 0)
            : multiply((multiplier && hourly) || fraction(1), fraction(value), ratio(minutes, 60));
        rows.push({
          kind,
          dayType,
          minutes,
          rateType,
          rateValue: value,
          hourlyRate: multiplier && hourly ? round(hourly, 4) : null,
          amount: round(amount, 4),
        });
        if (unknown) {
          outcome.noWorkingDays = true;
          return;
        }
        const rate = multiplier ? hourly : null;
        const key = `${name}|${rateType}|${value}|${rate ? `${rate.n}/${rate.d}` : ''}`;
        const group: Group = groups.get(key) ?? {
          name,
          rateType,
          value,
          hourly: rate,
          minutes: 0,
          count: 0,
          amount: ZERO,
          date,
          recordId: entry.id,
        };
        group.minutes += minutes;
        group.count += counts ? 1 : 0;
        group.amount = add(group.amount, amount);
        groups.set(key, group);
      };

      const parts = policy.splitAtMidnight
        ? [
            { start: interval.start, end: Math.min(interval.end, DAY), date },
            { start: Math.max(interval.start, DAY), end: interval.end, date: addDays(date, 1) },
          ].filter((p) => p.end > p.start)
        : [{ ...interval, date }];
      const uniform = sameRateEveryDay(policy.rates);
      /** Paid minutes so far, per kind of day. */
      const position = new Map<OvertimeDayType, number>();
      const reached = new Set<string>();
      for (const part of parts) {
        const { dayType } = input.day(part.date);
        const from = position.get(dayType) ?? 0;
        const to = from + length(part);
        position.set(dayType, to);
        const name = uniform ? OVERTIME_PAY_NAME : DAY_TYPE_NAMES[dayType];
        for (const tier of tiersOf(policy.rates, dayType)) {
          const minutes =
            Math.min(to, tier.toMinutes ?? Infinity) - Math.max(from, tier.fromMinutes);
          if (minutes <= 0) continue;
          const key = `${dayType}|${tier.fromMinutes}`;
          pay('Overtime', dayType, name, tier.rateType, tier.value, minutes, !reached.has(key));
          reached.add(key);
        }
      }
      const { nightStart, nightEnd, nightRateType, nightRateValue } = policy;
      if (nightStart && nightEnd && nightRateType && nightRateValue !== null) {
        const minutes = nightMinutes(interval, nightStart, nightEnd);
        if (minutes > 0) {
          const { dayType } = input.day(parts[0].date);
          pay(
            'NightPremium',
            dayType,
            OVERTIME_NIGHT_NAME,
            nightRateType,
            nightRateValue,
            minutes,
            true,
          );
        }
      }
      if (outcome.noWorkingDays) notes.push('The month has no working days.');
    } else {
      rows.push({
        kind: 'None',
        dayType: input.day(date).dayType,
        minutes: 0,
        rateType: null,
        rateValue: null,
        hourlyRate: null,
        amount: 0,
      });
    }

    const note = notes.join(' ') || null;
    rows.forEach((row, index) =>
      details.push({
        recordId: entry.id,
        date,
        ...row,
        approvedMinutes: outcome.approvedMinutes,
        note: index === 0 ? note : null,
      }),
    );
  }

  return { payableMinutes, lines: payLines([...groups.values()]), details, outcomes };
}

/** "Minutes of one entry": what is left to pay, or null when nothing is. Adds the notes. */
function payableInterval(
  entry: OvertimeEntry,
  approved: Interval,
  month: OvertimeMonth,
  punches: readonly OvertimePunch[],
  paid: readonly { date: string; minutes: number }[],
  notes: string[],
  outcome: OvertimeOutcome,
): Interval | null {
  const { policy, date } = entry;
  if (!policy.isEligible) {
    notes.push('Not eligible for overtime pay.');
    outcome.unpaid = 'NotEligible';
    return null;
  }
  if (policy.maxBasicSalary !== null && month.basicSalary > policy.maxBasicSalary) {
    notes.push('Basic salary is above the policy limit.');
    outcome.unpaid = 'AboveSalaryLimit';
    return null;
  }
  let current = approved;
  if (policy.minutesSource === 'LowerOfApprovedAndActual') {
    const punched = punchedPart(approved, date, punches);
    if (!punched) {
      notes.push('No matching punches.');
      outcome.unpaid = 'NoPunches';
      return null;
    }
    if (length(punched) < length(approved)) notes.push('Reduced to the punched time.');
    current = punched;
  }
  if (length(current) < policy.minMinutes) {
    notes.push(`Below the minimum of ${policy.minMinutes} minutes.`);
    return null;
  }
  const threshold = policy.thresholdMinutes;
  if (threshold > 0) {
    if (length(current) <= threshold) {
      notes.push(`Within the threshold of ${threshold} minutes.`);
      return null;
    }
    if (policy.thresholdMode === 'ExcessOnly') {
      current = { start: current.start + threshold, end: current.end };
      notes.push(`The first ${threshold} minutes are not paid.`);
    }
  }
  const before = length(current);
  let minutes = roundedMinutes(before, policy);
  if (minutes !== before) notes.push(`Rounded from ${before} minutes.`);

  const cap = (limit: number | null, used: number, label: string): void => {
    const left = limit === null ? Infinity : Math.max(0, limit - used);
    if (minutes <= left) return;
    outcome.cappedMinutes += minutes - left;
    minutes = left;
    notes.push(`Over the ${label} cap.`);
  };
  const used = (matches: (paidDate: string) => boolean): number =>
    paid.filter((p) => matches(p.date)).reduce((sum, p) => sum + p.minutes, 0);
  cap(policy.dailyCapMinutes, 0, 'daily');
  cap(
    policy.weeklyCapMinutes,
    used((d) => weekOf(d) === weekOf(date)),
    'weekly',
  );
  cap(
    policy.monthlyCapMinutes,
    used((d) => d.slice(0, 7) === date.slice(0, 7)),
    'monthly',
  );
  return minutes > 0 ? { start: current.start, end: current.start + minutes } : null;
}

function payLines(groups: Group[]): PayLine[] {
  const byHourly = (a: Group, b: Group) => (a.hourly && b.hourly ? compare(a.hourly, b.hourly) : 0);
  return groups
    .sort(
      (a, b) =>
        NAME_ORDER.indexOf(a.name) - NAME_ORDER.indexOf(b.name) ||
        OVERTIME_RATE_TYPES.indexOf(a.rateType) - OVERTIME_RATE_TYPES.indexOf(b.rateType) ||
        a.value - b.value ||
        a.date.localeCompare(b.date) ||
        a.recordId - b.recordId ||
        byHourly(a, b),
    )
    .map((g) => {
      const hours = `${round(ratio(g.minutes, 60), 2)} h`;
      const value = round(fraction(g.value), 4);
      const basis =
        g.rateType === 'FixedPerDay'
          ? `${g.count} day(s) × ${value}`
          : g.hourly
            ? `${hours} × ${round(g.hourly, 2)} × ${value}`
            : `${hours} × ${value}`;
      return { code: 'OT', name: g.name, amount: round(g.amount, 2), basis };
    })
    .filter((line) => line.amount > 0);
}

/**
 * What one entry would pay under a policy that is not saved yet. Every selected component counts as in
 * the structure, the approved time counts as worked, and both days of an entry over midnight are of
 * the chosen kind.
 */
export function previewOvertime(
  request: OvertimePreviewRequest,
  components: OvertimeMonth['components'],
): OvertimePreview {
  const policy: OvertimeRules = { ...request.policy, minutesSource: 'Approved' };
  const month: OvertimeMonth = {
    basicSalary: request.basicSalary,
    workingDays: request.workingDays,
    components,
  };
  const day: OvertimeDay = { dayType: request.dayType, shiftHours: request.shiftHours ?? null };
  const result = calculateOvertime({
    // Any date: the kind of day and the month are given.
    entries: [
      {
        id: 1,
        date: '2026-01-05',
        startTime: request.startTime,
        endTime: request.endTime,
        policy,
      },
    ],
    month: () => month,
    day: () => day,
    punches: [],
    priorPaid: [],
  });
  const outcome = result.outcomes[0];
  const hourly = hourlyRate(policy, month, day.shiftHours);
  return {
    isEligible: outcome.unpaid !== 'NotEligible' && outcome.unpaid !== 'AboveSalaryLimit',
    approvedMinutes: outcome.approvedMinutes,
    payableMinutes: result.payableMinutes,
    hourlyRate: hourly ? round(hourly, 4) : null,
    lines: result.lines,
    total: round(
      result.lines.reduce((sum, line) => add(sum, fraction(line.amount)), ZERO),
      2,
    ),
    note: result.details.find((d) => d.note)?.note ?? null,
  };
}
