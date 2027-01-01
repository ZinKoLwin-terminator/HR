import {
  OVERTIME_DAY_TYPES,
  OvertimePolicyInput,
  OvertimePolicyRate,
  OvertimeRateType,
} from '../../core/models/overtime-policy.models';

/** A stored policy: the read-only fields (status, in use, ...) are worked out when it is read. */
export interface StoredOvertimePolicy extends OvertimePolicyInput {
  id: number;
}

/** The same open-ended rate for every kind of day. */
export function everyDay(rateType: OvertimeRateType, value: number): OvertimePolicyRate[] {
  return OVERTIME_DAY_TYPES.map((dayType) => ({
    dayType,
    fromMinutes: 0,
    toMinutes: null,
    rateType,
    value,
  }));
}

/**
 * The policy for everyone, as the database seeds it: basic / (working days x 8) x 1.5 for every kind of
 * day, which is what payroll paid before policies existed. Seeded in empty-data mode too.
 */
export const DEFAULT_OVERTIME_POLICY: StoredOvertimePolicy = {
  id: 1,
  name: 'Default',
  companyId: null,
  jobGradeId: null,
  employmentType: null,
  effectiveFrom: '2000-01-01',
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
  rates: everyDay('Multiplier', 1.5),
};

/**
 * SAMPLE DATA: the default policy, and one that ended before the first sample payslip (it shows a fixed
 * amount per hour and changes no figure).
 */
export const MOCK_OVERTIME_POLICIES: StoredOvertimePolicy[] = [
  DEFAULT_OVERTIME_POLICY,
  {
    ...DEFAULT_OVERTIME_POLICY,
    id: 2,
    name: 'Contract staff 2020',
    employmentType: 'Contract',
    effectiveFrom: '2020-01-01',
    effectiveTo: '2020-12-31',
    divisorMethod: null,
    rates: everyDay('FixedPerHour', 1500),
  },
];
