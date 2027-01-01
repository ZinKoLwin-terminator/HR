import { DEFAULT_OVERTIME_POLICY, everyDay } from '../../mock-data/payroll/overtime-policies.mock';
import { OvertimePolicyInput, OvertimePolicyRate } from '../models/overtime-policy.models';
import {
  overtimePolicyErrors,
  overtimePolicyInput,
  overtimePolicyViolations,
  tierError,
  violationSummary,
} from './overtime-policy-rules';

const errors = (changes: Partial<OvertimePolicyInput>) =>
  overtimePolicyErrors({ ...DEFAULT_OVERTIME_POLICY, ...changes });
const fields = (changes: Partial<OvertimePolicyInput>) => Object.keys(errors(changes));

describe('overtimePolicyErrors', () => {
  it('accepts the default policy and a plain fixed amount per hour', () => {
    expect(errors({})).toEqual({});
    expect(errors({ divisorMethod: null, rates: everyDay('FixedPerHour', 1700) })).toEqual({});
  });

  it.each<[string, Partial<OvertimePolicyInput>]>([
    ['name', { name: '  ' }],
    ['name', { name: 'x'.repeat(101) }],
    ['effectiveFrom', { effectiveFrom: '' }],
    ['effectiveTo', { effectiveTo: '1999-12-31' }],
    ['maxBasicSalary', { maxBasicSalary: 0 }],
    ['maxBasicSalary', { maxBasicSalary: 1.005 }],
    ['componentIds', { baseType: 'BasicPlusComponents', componentIds: [] }],
    ['divisorMethod', { divisorMethod: null }],
    ['divisorValue', { divisorMethod: 'ActualWorkingDays', divisorValue: 22 }],
    ['divisorValue', { divisorMethod: 'FixedDays', divisorValue: null }],
    ['divisorValue', { divisorMethod: 'FixedDays', divisorValue: 0.99 }],
    ['divisorValue', { divisorMethod: 'FixedDays', divisorValue: 32 }],
    ['divisorValue', { divisorMethod: 'FixedMonthlyHours', divisorValue: 745 }],
    ['divisorValue', { divisorMethod: 'AnnualWeekly', divisorValue: 169 }],
    ['hoursPerDay', { hoursPerDay: 0 }],
    ['hoursPerDay', { hoursPerDay: 24.5 }],
    ['minMinutes', { minMinutes: 14 }],
    ['maxMinutes', { maxMinutes: 721 }],
    ['maxMinutes', { minMinutes: 60, maxMinutes: 30 }],
    ['thresholdMinutes', { thresholdMinutes: 721 }],
    ['roundingMinutes', { roundingMinutes: 61 }],
    ['roundingMinutes', { roundingMinutes: NaN }],
    ['dailyCapMinutes', { dailyCapMinutes: 0 }],
    ['weeklyCapMinutes', { weeklyCapMinutes: 1.5 }],
    ['punchThresholdMinutes', { punchThresholdMinutes: -1 }],
    ['promptMinMinutes', { promptMinMinutes: 14 }],
    ['promptMinMinutes', { promptMinMinutes: 721 }],
    ['maxBasicSalary', { maxBasicSalary: 1_000_000_001 }],
    [
      'componentIds',
      {
        baseType: 'BasicPlusComponents',
        componentIds: Array.from({ length: 51 }, (_, i) => i + 1),
      },
    ],
    ['rates', { rates: everyDay('Multiplier', 100.5) }],
    ['rates', { rates: everyDay('FixedPerHour', 1_000_000_001) }],
    ['rates', { rates: everyDay('FixedPerDay', 1_000_000_001) }],
    ['rates', { rates: Array.from({ length: 101 }, () => everyDay('Multiplier', 1)[0]) }],
  ])('refuses %s: %j', (field, changes) => {
    expect(fields(changes)).toEqual([field]);
  });

  it('needs all four night fields, a different end and never an amount per day', () => {
    const night = {
      nightStart: '22:00',
      nightEnd: '06:00',
      nightRateType: 'Multiplier' as const,
      nightRateValue: 0.25,
    };
    expect(errors(night)).toEqual({});
    expect(fields({ ...night, nightEnd: '22:00' })).toEqual(['nightEnd']);
    expect(fields({ ...night, nightRateValue: 0 })).toEqual(['nightRateValue']);
    expect(fields({ ...night, nightRateType: 'FixedPerDay' as never })).toEqual(['nightRateType']);
    expect(fields({ ...night, nightRateValue: 101 })).toEqual(['nightRateValue']);
    expect(
      fields({ ...night, nightRateType: 'FixedPerHour', nightRateValue: 1_000_000_001 }),
    ).toEqual(['nightRateValue']);
    expect(fields({ nightStart: '22:00' })).toEqual([
      'nightEnd',
      'nightRateType',
      'nightRateValue',
    ]);
    // A night multiplier needs an hourly rate even when every rate is an amount.
    expect(
      fields({ ...night, divisorMethod: null, rates: everyDay('FixedPerHour', 1700) }),
    ).toEqual(['divisorMethod']);
  });

  it('checks the ranges of every kind of day', () => {
    const tiers = (...t: [number, number | null, number][]): OvertimePolicyRate[] =>
      t.map(([fromMinutes, toMinutes, value]) => ({
        dayType: 'RestDay',
        fromMinutes,
        toMinutes,
        rateType: 'Multiplier',
        value,
      }));
    expect(tierError(tiers([0, 120, 1.5], [120, null, 2]), 'RestDay')).toBe('');
    expect(tierError([], 'RestDay')).toContain('Add a rate');
    expect(tierError(tiers([30, null, 1]), 'RestDay')).toContain('start at 0');
    expect(tierError(tiers([0, 120, 1], [150, null, 2]), 'RestDay')).toContain('gap or overlap');
    expect(tierError(tiers([0, 0, 1], [0, null, 2]), 'RestDay')).toContain('end after it starts');
    expect(tierError(tiers([0, 1440, 1], [1440, null, 2]), 'RestDay')).toBe('');
    expect(tierError(tiers([0, 1441, 1], [1441, null, 2]), 'RestDay')).toContain('1,440');
    expect(tierError(tiers([0, null, 100]), 'RestDay')).toBe('');
    expect(tierError(tiers([0, 120, 1]), 'RestDay')).toContain('open ended');
    expect(tierError(tiers([0, null, -1]), 'RestDay')).toContain('0 or more');
    expect(tierError(tiers([0, null, 1.00001]), 'RestDay')).toContain('4 decimals');
    expect(errors({ rates: everyDay('Multiplier', 2).slice(1) })['rates']).toBe(
      'Add a rate for Normal.',
    );
  });
});

it('words the summary like the API: the rule itself, or a general sentence for several', () => {
  const summary = (changes: Partial<OvertimePolicyInput>) =>
    violationSummary(overtimePolicyViolations({ ...DEFAULT_OVERTIME_POLICY, ...changes }));
  expect(summary({ name: '' })).toBe('Policy name is required.');
  expect(summary({ effectiveTo: '1999-12-31' })).toBe(
    'The end date cannot be before the start date.',
  );
  expect(summary({ name: '', minMinutes: 1 })).toBe('One or more validation errors occurred.');
  expect(errors({ rates: everyDay('Multiplier', 101) })['rates']).toBe(
    'A rate must be 0 or more, with up to 4 decimal places (a multiple at most 100, an amount at most 1000000000).',
  );
  expect(
    errors({
      rates: everyDay('Multiplier', 1).map((r) =>
        r.dayType === 'RestDay' ? { ...r, fromMinutes: 30 } : r,
      ),
    })['rates'],
  ).toBe(
    'The tiers of RestDay must start at 0 minutes, follow each other without a gap (up to 1440 minutes) and end open.',
  );
});

it('sends only the fields the server expects', () => {
  const sent = overtimePolicyInput({
    ...DEFAULT_OVERTIME_POLICY,
    isUsed: true,
    status: 'Current',
  } as OvertimePolicyInput);
  expect(Object.keys(sent)).not.toContain('id');
  expect(Object.keys(sent)).not.toContain('isUsed');
  expect(Object.keys(sent)).not.toContain('status');
  expect(sent.rates).toHaveLength(4);
});
