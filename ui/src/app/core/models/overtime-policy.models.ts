import { Entity } from './common.models';
import { EmploymentType } from './employee.models';
import { PayLine } from './payroll.models';

/**
 * Overtime policies: how overtime is paid, per group of employees and date (see
 * docs/modules/overtime-policy.md). SAMPLE RULES ONLY: not statutory calculations.
 */

export type OvertimeDayType = 'Normal' | 'RestDay' | 'PublicHoliday' | 'CompanyHoliday';
export const OVERTIME_DAY_TYPES: readonly OvertimeDayType[] = [
  'Normal',
  'RestDay',
  'PublicHoliday',
  'CompanyHoliday',
];

export type OvertimeRateType = 'Multiplier' | 'FixedPerHour' | 'FixedPerDay';
export const OVERTIME_RATE_TYPES: readonly OvertimeRateType[] = [
  'Multiplier',
  'FixedPerHour',
  'FixedPerDay',
];
export type OvertimeNightRateType = Exclude<OvertimeRateType, 'FixedPerDay'>;

export type OvertimeBaseType = 'Basic' | 'BasicPlusComponents';
export type OvertimeDivisorMethod =
  'ActualWorkingDays' | 'FixedDays' | 'FixedMonthlyHours' | 'AnnualWeekly';
export type OvertimeHoursMethod = 'Fixed' | 'FromShift';
export type OvertimeMinutesSource = 'Approved' | 'LowerOfApprovedAndActual';
export type OvertimeThresholdMode = 'CountAll' | 'ExcessOnly';
export type OvertimeRoundingMode = 'None' | 'Down' | 'Nearest' | 'Up';
export type OvertimeLateApproval = 'Exclude' | 'NextPeriod';
export type OvertimePolicyStatus = 'Upcoming' | 'Current' | 'Ended';

/** Rate of one kind of day for a range of overtime minutes of an entry. */
export interface OvertimePolicyRate {
  dayType: OvertimeDayType;
  /** Included. */
  fromMinutes: number;
  /** Not included; null: no end. */
  toMinutes: number | null;
  rateType: OvertimeRateType;
  /** A multiple of the hourly rate, an amount per hour, or an amount per entry. */
  value: number;
}

/** Who a policy is for. Null means "all". */
export interface OvertimePolicyGroup {
  companyId: number | null;
  jobGradeId: number | null;
  employmentType: EmploymentType | null;
}

/** Everything that decides how overtime is paid (no name, group or dates). */
export interface OvertimeRules {
  isEligible: boolean;
  /** A basic salary above this earns no overtime pay; null: no limit. */
  maxBasicSalary: number | null;
  baseType: OvertimeBaseType;
  componentIds: number[];
  /** Null only when no rate (night included) is a multiplier. */
  divisorMethod: OvertimeDivisorMethod | null;
  /** Days, hours a month or hours a week; null for ActualWorkingDays. */
  divisorValue: number | null;
  hoursMethod: OvertimeHoursMethod;
  hoursPerDay: number;
  minutesSource: OvertimeMinutesSource;
  minMinutes: number;
  maxMinutes: number;
  thresholdMinutes: number;
  thresholdMode: OvertimeThresholdMode;
  roundingMode: OvertimeRoundingMode;
  roundingMinutes: number;
  dailyCapMinutes: number | null;
  weeklyCapMinutes: number | null;
  monthlyCapMinutes: number | null;
  splitAtMidnight: boolean;
  /** HH:mm; all four night fields are null when there is no night premium. */
  nightStart: string | null;
  nightEnd: string | null;
  nightRateType: OvertimeNightRateType | null;
  nightRateValue: number | null;
  lateApproval: OvertimeLateApproval;
  punchThresholdMinutes: number;
  /** Open the overtime request right after a check-out past the shift end. */
  promptAfterCheckOut: boolean;
  /** Keep a "Request overtime" action on days with overtime nobody requested. */
  showMissingRequest: boolean;
  /** Overtime on the punches below this is not offered as a request. */
  promptMinMinutes: number;
  rates: OvertimePolicyRate[];
}

/** What is sent to revise a policy: everything except the group and the end date. */
export interface OvertimePolicyRevision extends OvertimeRules {
  name: string;
  /** yyyy-MM-dd */
  effectiveFrom: string;
}

/** What is sent to create or edit a policy. */
export interface OvertimePolicyInput extends OvertimePolicyRevision, OvertimePolicyGroup {
  /** Last day in force; null: open ended. */
  effectiveTo: string | null;
}

export interface OvertimePolicy extends OvertimePolicyInput, Entity {
  /** The group for everyone (no company, grade or employment type). */
  isDefault: boolean;
  /** A payslip was worked out with it: it can only be revised or ended. */
  isUsed: boolean;
  /** Last overtime date on any payslip, or null. */
  lastUsedOn: string | null;
  status: OvertimePolicyStatus;
  rowVersion?: string;
}

/** `POST /api/overtime-policies/preview`. Saves nothing. */
export interface OvertimePreviewRequest {
  policy: OvertimePolicyInput;
  basicSalary: number;
  workingDays: number;
  dayType: OvertimeDayType;
  /** HH:mm */
  startTime: string;
  endTime: string;
  shiftHours?: number | null;
}

export interface OvertimePreview {
  isEligible: boolean;
  approvedMinutes: number;
  payableMinutes: number;
  hourlyRate: number | null;
  lines: PayLine[];
  total: number;
  note: string | null;
}

export type PayslipOvertimeKind = 'Overtime' | 'NightPremium' | 'None';

/** How one approved overtime entry of a payslip was paid (a snapshot). */
export interface PayslipOvertimeRow {
  overtimeRecordId: number;
  policyName: string;
  date: string;
  kind: PayslipOvertimeKind;
  dayType: OvertimeDayType;
  approvedMinutes: number;
  minutes: number;
  rateType: OvertimeRateType | null;
  rateValue: number | null;
  hourlyRate: number | null;
  amount: number;
  note: string | null;
}

/** Limits of one overtime request (`GET /api/overtime-records/limits`). No rates or pay figures. */
export interface OvertimeLimits {
  minMinutes: number;
  maxMinutes: number;
  /** False: the request may be filed, but it will not be paid. */
  isEligible: boolean;
  promptAfterCheckOut: boolean;
  showMissingRequest: boolean;
  /** Never below `minMinutes`: a shorter request would be refused. */
  promptMinMinutes: number;
}
