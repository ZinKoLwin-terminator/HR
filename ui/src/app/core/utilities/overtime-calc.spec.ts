// The shared cases stay where the API reads them too; nothing is copied.
import goldenFile from '../../../../../docs/test-data/overtime-golden.json';
import { DEFAULT_OVERTIME_POLICY, everyDay } from '../../mock-data/payroll/overtime-policies.mock';
import { OvertimePolicyInput, OvertimePreviewRequest } from '../models/overtime-policy.models';
import { Shift } from '../models/attendance.models';
import { divide, fraction, ratio, round } from './fraction';
import {
  OvertimeCalcResult,
  OvertimeCalcRules,
  OvertimeDay,
  OvertimeEmployeeGroup,
  OvertimeMonth,
  OvertimePunch,
  calculateOvertime,
  classifyOvertimeDay,
  needsHourlyRate,
  previewOvertime,
  resolveOvertimePolicy,
  sameRateEveryDay,
  shiftHours,
} from './overtime-calc';

interface GoldenCase {
  name: string;
  policies: Record<string, OvertimeCalcRules>;
  months: Record<string, { basicSalary: number; workingDays: number }>;
  components: OvertimeMonth['components'];
  punches: OvertimePunch[];
  priorPaid: { date: string; minutes: number }[];
  days: Record<string, OvertimeDay>;
  entries: { id: number; date: string; startTime: string; endTime: string; policy: string }[];
  expected: Pick<OvertimeCalcResult, 'payableMinutes' | 'lines' | 'details'>;
}
interface GoldenFile {
  cases: GoldenCase[];
  resolve: {
    policies: ({ id: number; effectiveFrom: string; effectiveTo: string | null } & Pick<
      OvertimePolicyInput,
      'companyId' | 'jobGradeId' | 'employmentType'
    >)[];
    cases: (OvertimeEmployeeGroup & { date: string; expected: number })[];
  };
}
const golden = goldenFile as unknown as GoldenFile;

describe('overtime golden cases (docs/test-data/overtime-golden.json)', () => {
  it('has cases to run', () => {
    expect(golden.cases.length).toBeGreaterThanOrEqual(39);
    expect(golden.resolve.cases.length).toBeGreaterThanOrEqual(9);
  });

  it.each(golden.cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const result = calculateOvertime({
      entries: c.entries.map((e) => ({ ...e, policy: c.policies[e.policy] })),
      month: (d) => ({ ...c.months[d.slice(0, 7)], components: c.components }),
      day: (d) => c.days[d],
      punches: c.punches,
      priorPaid: c.priorPaid,
    });
    expect(result.lines).toEqual(c.expected.lines);
    expect(result.details).toEqual(c.expected.details);
    expect(result.payableMinutes).toBe(c.expected.payableMinutes);
  });

  it.each(golden.resolve.cases.map((c, i) => [i, c] as const))('resolves case %i', (_, c) => {
    expect(resolveOvertimePolicy(golden.resolve.policies, c, c.date)?.id).toBe(c.expected);
  });
});

const policy = (changes: Partial<OvertimePolicyInput> = {}): OvertimePolicyInput => ({
  ...DEFAULT_OVERTIME_POLICY,
  ...changes,
});

function pay(
  changes: Partial<OvertimePolicyInput>,
  times: [string, string] = ['18:00', '20:00'],
  day: (date: string) => OvertimeDay = () => ({ dayType: 'Normal', shiftHours: 8 }),
  basicSalary = 900000,
) {
  return calculateOvertime({
    entries: [
      {
        id: 1,
        date: '2026-11-03',
        startTime: times[0],
        endTime: times[1],
        policy: policy(changes),
      },
    ],
    month: () => ({ basicSalary, workingDays: 20, components: [] }),
    day,
    punches: [],
    priorPaid: [],
  });
}

describe('calculateOvertime', () => {
  it('rounds half cents away from zero, where binary floating point would not', () => {
    // 60 min x 1.005 = 1.005 exactly; as a double it is 1.00499...
    expect(
      pay({ rates: everyDay('FixedPerHour', 1.005) }, ['18:00', '19:00']).lines[0].amount,
    ).toBe(1.01);
  });

  it('takes the hours of a shift as whole minutes', () => {
    // 7 h 20 a day: 880,000 / (20 x 440/60) = 6,000 exactly.
    const r = pay(
      { hoursMethod: 'FromShift' },
      ['18:00', '20:00'],
      () => ({ dayType: 'Normal', shiftHours: 440 / 60 }),
      880000,
    );
    expect(r.lines).toEqual([
      { code: 'OT', name: 'Overtime pay', amount: 18000, basis: '2 h × 6000 × 1.5' },
    ]);
  });

  it('pays an amount per day once per entry, kind of day and tier, also over midnight', () => {
    const r = pay({ rates: everyDay('FixedPerDay', 5000), splitAtMidnight: true }, [
      '22:00',
      '02:00',
    ]);
    expect(r.lines).toEqual([
      { code: 'OT', name: 'Overtime pay', amount: 5000, basis: '1 day(s) × 5000' },
    ]);
    expect(r.details.map((d) => [d.minutes, d.amount])).toEqual([
      [120, 5000],
      [120, 0],
    ]);
  });

  it('reports what was cut and why, for the run warnings', () => {
    expect(pay({ dailyCapMinutes: 45 }).outcomes[0]).toMatchObject({
      approvedMinutes: 120,
      paidMinutes: 45,
      cappedMinutes: 75,
    });
    expect(pay({ isEligible: false }).outcomes[0].unpaid).toBe('NotEligible');
    expect(pay({ maxBasicSalary: 1 }).outcomes[0].unpaid).toBe('AboveSalaryLimit');
    expect(pay({ minutesSource: 'LowerOfApprovedAndActual' }).outcomes[0].unpaid).toBe('NoPunches');
  });

  it('pays nothing for a rate of 0, without a line', () => {
    const r = pay({ rates: everyDay('FixedPerHour', 0) });
    expect(r.lines).toEqual([]);
    expect(r.payableMinutes).toBe(120);
  });
});

describe('classifyOvertimeDay', () => {
  const shift = { workDays: [1, 2, 3, 4, 5, 6] } as Shift;
  const holidays = [
    { date: '2026-11-24', type: 'Public' as const, companyId: null },
    { date: '2026-11-25', type: 'Company' as const, companyId: 1 },
  ];
  const day = (date: string, s: Shift | null, company = 1) =>
    classifyOvertimeDay(date, company, s, holidays, [0, 6]);

  it('puts holidays first, then the shift, then the business weekend', () => {
    expect(day('2026-11-24', shift)).toBe('PublicHoliday');
    expect(day('2026-11-25', shift)).toBe('CompanyHoliday');
    expect(day('2026-11-25', shift, 2)).toBe('Normal');
    expect(day('2026-11-28', shift)).toBe('Normal'); // a Saturday the shift works
    expect(day('2026-11-28', null)).toBe('RestDay');
    expect(day('2026-11-29', shift)).toBe('RestDay');
  });

  it('counts the hours of a night shift without its break', () => {
    expect(shiftHours({ startTime: '22:00', endTime: '06:00', breakMinutes: 30 } as Shift)).toBe(
      7.5,
    );
  });
});

describe('policy helpers', () => {
  it('knows when the hourly rate is needed', () => {
    expect(needsHourlyRate(policy())).toBe(true);
    const fixed = policy({ rates: everyDay('FixedPerHour', 1700) });
    expect(needsHourlyRate(fixed)).toBe(false);
    expect(
      needsHourlyRate({
        ...fixed,
        nightStart: '22:00',
        nightEnd: '05:00',
        nightRateType: 'Multiplier',
      } as OvertimePolicyInput),
    ).toBe(true);
  });

  it('sees that every kind of day has the same rate', () => {
    expect(sameRateEveryDay(everyDay('Multiplier', 2))).toBe(true);
    const rates = everyDay('Multiplier', 2);
    rates[1].value = 3;
    expect(sameRateEveryDay(rates)).toBe(false);
  });
});

describe('previewOvertime', () => {
  const request: OvertimePreviewRequest = {
    policy: policy({ divisorMethod: null, rates: everyDay('FixedPerHour', 1700) }),
    basicSalary: 500000,
    workingDays: 22,
    dayType: 'Normal',
    startTime: '18:00',
    endTime: '20:30',
  };

  it('shows 1,700 an hour', () => {
    expect(previewOvertime(request, [])).toEqual({
      isEligible: true,
      approvedMinutes: 150,
      payableMinutes: 150,
      hourlyRate: null,
      lines: [{ code: 'OT', name: 'Overtime pay', amount: 4250, basis: '2.5 h × 1700' }],
      total: 4250,
      note: null,
    });
  });

  it('counts selected components and ignores the punches rule', () => {
    const preview = previewOvertime(
      {
        ...request,
        policy: policy({
          baseType: 'BasicPlusComponents',
          componentIds: [1],
          minutesSource: 'LowerOfApprovedAndActual',
        }),
        basicSalary: 880000 - 80000,
        workingDays: 22,
      },
      [{ id: 1, type: 'Earning', calculation: 'PercentOfBasic', value: 10, status: 'Active' }],
    );
    expect(preview).toMatchObject({ hourlyRate: 5000, payableMinutes: 150, total: 18750 });
  });

  it('says why nothing is paid', () => {
    expect(
      previewOvertime({ ...request, policy: { ...request.policy, maxBasicSalary: 400000 } }, []),
    ).toMatchObject({
      isEligible: false,
      total: 0,
      note: 'Basic salary is above the policy limit.',
    });
  });
});

describe('fractions', () => {
  it('read decimals exactly and round half away from zero', () => {
    expect(round(fraction(1.005), 2)).toBe(1.01);
    expect(round(fraction(-1.005), 2)).toBe(-1.01);
    expect(round(fraction(1e-7), 4)).toBe(0);
    expect(round(divide(fraction(1), fraction(3)), 4)).toBe(0.3333);
    expect(round(ratio(5, 2), 0)).toBe(3);
  });
});
