import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { EmploymentType } from '../../../core/models/employee.models';
import {
  OVERTIME_DAY_TYPES,
  OvertimeBaseType,
  OvertimeDayType,
  OvertimeDivisorMethod,
  OvertimeHoursMethod,
  OvertimeLateApproval,
  OvertimeMinutesSource,
  OvertimeNightRateType,
  OvertimePolicyInput,
  OvertimePolicyRate,
  OvertimeRateType,
  OvertimeRoundingMode,
  OvertimeThresholdMode,
} from '../../../core/models/overtime-policy.models';
import { sameRateEveryDay, tiersOf } from '../../../core/utilities/overtime-calc';

/** One range of overtime minutes. It starts where the range before it ends; the last one has no end. */
export type TierForm = FormGroup<{
  toMinutes: FormControl<number | null>;
  rateType: FormControl<OvertimeRateType>;
  value: FormControl<number | null>;
}>;

/** A number field can hold "" or null while it is empty. */
const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : Number(value);

/** An empty number field becomes NaN, which the rules refuse with the field's message. */
const numberOrNaN = (value: unknown): number => numberOrNull(value) ?? NaN;

export function tierForm(
  tier: Pick<OvertimePolicyRate, 'toMinutes' | 'rateType'> & {
    value: number | null;
  },
): TierForm {
  return new FormGroup({
    toMinutes: new FormControl<number | null>(tier.toMinutes),
    rateType: new FormControl(tier.rateType, { nonNullable: true }),
    // NaN (a rate still to be entered) shows as an empty field.
    value: new FormControl<number | null>(Number.isNaN(tier.value) ? null : tier.value),
  });
}

export type PolicyForm = ReturnType<typeof createPolicyForm>;

export function createPolicyForm(p: OvertimePolicyInput) {
  const text = (value: string) => new FormControl(value, { nonNullable: true });
  const flag = (value: boolean) => new FormControl(value, { nonNullable: true });
  const number = (value: number | null) => new FormControl<number | null>(value);
  const choice = <T>(value: T) => new FormControl<T>(value, { nonNullable: true });
  const tiers = (type: OvertimeDayType) =>
    new FormArray<TierForm>(tiersOf(p.rates, type).map(tierForm));
  return new FormGroup({
    // Who
    name: text(p.name),
    companyId: new FormControl<number | null>(p.companyId),
    jobGradeId: new FormControl<number | null>(p.jobGradeId),
    employmentType: new FormControl<EmploymentType | null>(p.employmentType),
    effectiveFrom: text(p.effectiveFrom),
    effectiveTo: text(p.effectiveTo ?? ''),
    isEligible: flag(p.isEligible),
    maxBasicSalary: number(p.maxBasicSalary),
    // Hourly rate
    baseType: choice<OvertimeBaseType>(p.baseType),
    componentIds: choice<number[]>([...p.componentIds]),
    divisorMethod: choice<OvertimeDivisorMethod>(p.divisorMethod ?? 'ActualWorkingDays'),
    divisorValue: number(p.divisorValue),
    hoursMethod: choice<OvertimeHoursMethod>(p.hoursMethod),
    hoursPerDay: number(p.hoursPerDay),
    // Rates
    sameEveryDay: flag(sameRateEveryDay(p.rates)),
    rates: new FormGroup({
      Normal: tiers('Normal'),
      RestDay: tiers('RestDay'),
      PublicHoliday: tiers('PublicHoliday'),
      CompanyHoliday: tiers('CompanyHoliday'),
    }),
    splitAtMidnight: flag(p.splitAtMidnight),
    // Minutes and caps
    minMinutes: number(p.minMinutes),
    maxMinutes: number(p.maxMinutes),
    thresholdMinutes: number(p.thresholdMinutes),
    thresholdMode: choice<OvertimeThresholdMode>(p.thresholdMode),
    roundingMode: choice<OvertimeRoundingMode>(p.roundingMode),
    roundingMinutes: number(p.roundingMinutes),
    dailyCapMinutes: number(p.dailyCapMinutes),
    weeklyCapMinutes: number(p.weeklyCapMinutes),
    monthlyCapMinutes: number(p.monthlyCapMinutes),
    // Night
    hasNight: flag(p.nightStart !== null),
    nightStart: text(p.nightStart ?? '22:00'),
    nightEnd: text(p.nightEnd ?? '06:00'),
    nightRateType: choice<OvertimeNightRateType>(p.nightRateType ?? 'Multiplier'),
    nightRateValue: number(p.nightRateValue),
    // Late approvals and punches
    lateApproval: choice<OvertimeLateApproval>(p.lateApproval),
    minutesSource: choice<OvertimeMinutesSource>(p.minutesSource),
    punchThresholdMinutes: number(p.punchThresholdMinutes),
    // Request reminders
    promptAfterCheckOut: flag(p.promptAfterCheckOut),
    showMissingRequest: flag(p.showMissingRequest),
    promptMinMinutes: number(p.promptMinMinutes),
  });
}

/** The kinds of day whose ranges are edited: one for "same rate every day". */
export function editedDayTypes(sameEveryDay: boolean): readonly OvertimeDayType[] {
  return sameEveryDay ? ['Normal'] : OVERTIME_DAY_TYPES;
}

function rateRows(
  form: PolicyForm,
  source: OvertimeDayType,
  as: OvertimeDayType,
): OvertimePolicyRate[] {
  const tiers = form.controls.rates.controls[source].getRawValue();
  return tiers.map((tier, i) => ({
    dayType: as,
    fromMinutes: i === 0 ? 0 : numberOrNaN(tiers[i - 1].toMinutes),
    toMinutes: i === tiers.length - 1 ? null : numberOrNaN(tier.toMinutes),
    rateType: tier.rateType,
    value: numberOrNaN(tier.value),
  }));
}

/** True for the divisors that count days, which need the hours of a day. */
export function usesHoursPerDay(divisor: OvertimeDivisorMethod): boolean {
  return divisor === 'ActualWorkingDays' || divisor === 'FixedDays';
}

/** True while some rate (night included) is a multiple of the hourly rate. */
export function formNeedsHourlyRate(form: PolicyForm): boolean {
  const v = form.getRawValue();
  return (
    (v.hasNight && v.nightRateType === 'Multiplier') ||
    editedDayTypes(v.sameEveryDay).some((t) =>
      v.rates[t].some((tier) => tier.rateType === 'Multiplier'),
    )
  );
}

/** What the form would save. Hidden parts are sent the way the server expects them to be empty. */
export function policyFromForm(form: PolicyForm): OvertimePolicyInput {
  const v = form.getRawValue();
  const hourly = formNeedsHourlyRate(form);
  const usesValue = hourly && v.divisorMethod !== 'ActualWorkingDays';
  const components = hourly && v.baseType === 'BasicPlusComponents';
  // Hidden fields must never block a save: they are sent with their usual values.
  const usesDay = hourly && usesHoursPerDay(v.divisorMethod);
  return {
    name: v.name.trim(),
    companyId: v.companyId,
    jobGradeId: v.jobGradeId,
    employmentType: v.employmentType,
    effectiveFrom: v.effectiveFrom,
    effectiveTo: v.effectiveTo || null,
    isEligible: v.isEligible,
    maxBasicSalary: v.isEligible ? numberOrNull(v.maxBasicSalary) : null,
    baseType: components ? 'BasicPlusComponents' : 'Basic',
    componentIds: components ? v.componentIds : [],
    divisorMethod: hourly ? v.divisorMethod : null,
    divisorValue: usesValue ? numberOrNaN(v.divisorValue) : null,
    hoursMethod: usesDay ? v.hoursMethod : 'Fixed',
    hoursPerDay: usesDay ? numberOrNaN(v.hoursPerDay) : 8,
    minutesSource: v.minutesSource,
    minMinutes: numberOrNaN(v.minMinutes),
    maxMinutes: numberOrNaN(v.maxMinutes),
    thresholdMinutes: numberOrNaN(v.thresholdMinutes),
    thresholdMode: v.thresholdMode,
    roundingMode: v.roundingMode,
    roundingMinutes: v.roundingMode === 'None' ? 1 : numberOrNaN(v.roundingMinutes),
    dailyCapMinutes: numberOrNull(v.dailyCapMinutes),
    weeklyCapMinutes: numberOrNull(v.weeklyCapMinutes),
    monthlyCapMinutes: numberOrNull(v.monthlyCapMinutes),
    splitAtMidnight: v.splitAtMidnight,
    nightStart: v.hasNight ? v.nightStart : null,
    nightEnd: v.hasNight ? v.nightEnd : null,
    nightRateType: v.hasNight ? v.nightRateType : null,
    nightRateValue: v.hasNight ? numberOrNaN(v.nightRateValue) : null,
    lateApproval: v.lateApproval,
    punchThresholdMinutes: numberOrNaN(v.punchThresholdMinutes),
    promptAfterCheckOut: v.promptAfterCheckOut,
    showMissingRequest: v.showMissingRequest,
    promptMinMinutes:
      v.promptAfterCheckOut || v.showMissingRequest ? numberOrNaN(v.promptMinMinutes) : 15,
    rates: OVERTIME_DAY_TYPES.flatMap((t) => rateRows(form, v.sameEveryDay ? 'Normal' : t, t)),
  };
}

/** Adds a range after the last one: the last range gets an end, the new one is open. */
export function addTier(tiers: FormArray<TierForm>): void {
  const last = tiers.at(tiers.length - 1);
  const start =
    tiers.length > 1 ? (numberOrNull(tiers.at(tiers.length - 2).value.toMinutes) ?? 0) : 0;
  last.controls.toMinutes.setValue(start + 120);
  tiers.push(tierForm({ toMinutes: null, rateType: last.getRawValue().rateType, value: null }));
}

/** Removes a range; the last one left is open ended. */
export function removeTier(tiers: FormArray<TierForm>, index: number): void {
  tiers.removeAt(index);
  tiers.at(tiers.length - 1).controls.toMinutes.setValue(null);
}

/** Copies the normal day's ranges to the other days (the first time "same rate every day" is switched off). */
export function copyNormalDay(form: PolicyForm): void {
  const normal = form.controls.rates.controls.Normal.getRawValue();
  for (const type of OVERTIME_DAY_TYPES.slice(1)) {
    const tiers = form.controls.rates.controls[type];
    tiers.clear({ emitEvent: false });
    normal.forEach((tier) => tiers.push(tierForm(tier), { emitEvent: false }));
  }
  form.updateValueAndValidity();
}
