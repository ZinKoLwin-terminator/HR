import { ProrationPolicy, SalaryComponent } from '../models/payroll.models';
import { calculatePay, PayInput } from './payroll-calc';
import {
  describeProrationBasis,
  prorateAmount,
  prorationBasisFor,
  prorationDaysPastFixed,
  prorationPaidDays,
  prorationPolicyErrors,
  prorationPolicyFor,
  prorationRuleApplies,
} from './proration';

const valid: Omit<ProrationPolicy, 'id'> = {
  companyId: null,
  isActive: true,
  effectiveFrom: '2026-07-01',
  method: 'FixedDays',
  fixedDays: 30,
};

const transport: SalaryComponent = {
  id: 1,
  code: 'TRANSPORT',
  name: 'Transport',
  type: 'Earning',
  calculation: 'Fixed',
  value: 3000,
  description: '',
  status: 'Active',
};
const housing: SalaryComponent = {
  ...transport,
  id: 2,
  code: 'HOUSING',
  name: 'Housing',
  calculation: 'PercentOfBasic',
  value: 10,
};

/** July 2026 (31 days), basic 330,000, employed all month unless changed. */
const july = (overrides: Partial<PayInput> = {}) =>
  calculatePay({
    basicSalary: 330000,
    components: [transport, housing],
    periodStart: '2026-07-01',
    periodEnd: '2026-07-31',
    joiningDate: '2020-01-01',
    exitDate: null,
    workingDays: 23,
    unpaidLeaveDays: 0,
    overtimeLines: [],
    ...overrides,
  })!;

describe('salary proration rules', () => {
  it('applies from its month while it is active', () => {
    expect(prorationRuleApplies(valid, '2026-07-01')).toBe(true);
    expect(prorationRuleApplies(valid, '2026-08-01')).toBe(true);
    expect(prorationRuleApplies(valid, '2026-06-01')).toBe(false);
    expect(prorationRuleApplies({ ...valid, isActive: false }, '2026-07-01')).toBe(false);
    expect(prorationRuleApplies(null, '2026-07-01')).toBe(false);
  });

  it('lets the company rule win over the rule for every company, even when it is off', () => {
    const shared = { ...valid, id: 1 };
    const own = { ...valid, id: 2, companyId: 3, isActive: false };
    expect(prorationPolicyFor([shared, own], 3)).toBe(own);
    expect(prorationPolicyFor([shared, own], 9)).toBe(shared);
    expect(prorationBasisFor([shared, own], 3, '2026-07-01')).toBeNull();
    expect(prorationBasisFor([shared, own], 9, '2026-07-01')).toEqual({ fixedDays: 30 });
    expect(prorationBasisFor([shared], 9, '2026-06-01')).toBeNull();
    expect(
      prorationBasisFor([{ ...shared, method: 'CalendarDays', fixedDays: null }], 9, '2026-07-01'),
    ).toBeNull();
  });

  it('reports every problem by field', () => {
    expect(prorationPolicyErrors(valid)).toEqual({});
    expect(prorationPolicyErrors({ ...valid, effectiveFrom: '2026-07-02', fixedDays: 27 })).toEqual(
      {
        effectiveFrom: 'Choose a month.',
        fixedDays: 'Enter the days from 28 to 31.',
      },
    );
    expect(prorationPolicyErrors({ ...valid, fixedDays: null })).toHaveProperty('fixedDays');
    expect(prorationPolicyErrors({ ...valid, fixedDays: 32 })).toHaveProperty('fixedDays');
    expect(
      prorationPolicyErrors({ ...valid, method: 'WorkingDays' as ProrationPolicy['method'] }),
    ).toHaveProperty('method');
    expect(prorationPolicyErrors({ ...valid, method: 'CalendarDays', fixedDays: null })).toEqual(
      {},
    );
  });

  it('pays the fixed days less the days not employed, between none and all', () => {
    const basis = { fixedDays: 30 };
    expect(prorationPaidDays(basis, 31, 5)).toBe(4);
    expect(prorationPaidDays(basis, 31, 31)).toBe(30);
    expect(prorationPaidDays(basis, 28, 28)).toBe(30);
    expect(prorationPaidDays(basis, 28, 27)).toBe(29);
    expect(prorationPaidDays(basis, 31, 1)).toBe(0);
    expect(describeProrationBasis(basis, 31, 5)).toBe('26 of 30 days not employed');
    expect(prorateAmount(330000, 31, 5, basis)).toBe(44000);
    expect(prorateAmount(310000, 31, 5, null)).toBe(50000);
  });
});

describe('days employed ÷ fixed days', () => {
  const basis = { fixedDays: 30, countsDaysEmployed: true };

  it('gives its basis and needs the days', () => {
    const rule = { ...valid, id: 1, method: 'DaysEmployed' as const };
    expect(prorationBasisFor([rule], 9, '2026-07-01')).toEqual({
      fixedDays: 30,
      countsDaysEmployed: true,
    });
    expect(prorationPolicyErrors(rule)).toEqual({});
    expect(prorationPolicyErrors({ ...rule, fixedDays: null })).toHaveProperty('fixedDays');
  });

  it('pays the calendar days employed, at most the fixed days', () => {
    expect(prorationPaidDays(basis, 31, 30)).toBe(30);
    expect(prorationPaidDays(basis, 31, 27)).toBe(27);
    expect(prorationPaidDays(basis, 31, 20)).toBe(20);
    expect(prorationPaidDays(basis, 28, 27)).toBe(27);
    expect(prorationPaidDays(basis, 28, 28)).toBe(30);
  });

  it('counts only the first fixed days of a 31-day month', () => {
    expect(prorationDaysPastFixed(30, 3, 31)).toBe(1);
    expect(prorationDaysPastFixed(30, 1, 27)).toBe(0);
    expect(prorationDaysPastFixed(31, 1, 31)).toBe(0);
    // Joined on the 3rd: the 3rd to the 30th = 28 days; left on the 27th: 27 ÷ 30.
    expect(prorateAmount(360000, 31, 29, basis, 1)).toBe(336000);
    expect(prorateAmount(500000, 31, 27, basis, 0)).toBe(450000);
    const october = july({
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      basicSalary: 360000,
      components: [],
      joiningDate: '2026-10-03',
      proration: basis,
    });
    expect(october.basic).toBe(336000);
  });
});

describe('calculatePay with a fixed month', () => {
  it('prorates the customer example: 330,000, employed 5 of 31 July days → 44,000', () => {
    const pay = july({ joiningDate: '2026-07-27', proration: { fixedDays: 30 } });
    expect([pay.basic, pay.periodDays, pay.daysEmployed]).toEqual([44000, 31, 5]);
    // The days paid: 4 of 30 (what the payslip shows), not the 5 of 31 calendar days employed.
    expect([pay.paidDays, pay.paidDaysOf]).toEqual([4, 30]);
    expect(pay.earnings).toEqual([
      {
        code: 'TRANSPORT',
        name: 'Transport',
        amount: 400,
        basis: 'Fixed 3000, 26 of 30 days not employed',
      },
      { code: 'HOUSING', name: 'Housing', amount: 4400, basis: '10% of basic' },
    ]);
  });

  it('pays a full month in full, also in February', () => {
    expect(july({ proration: { fixedDays: 30 } }).basic).toBe(330000);
    const february = july({
      periodStart: '2026-02-01',
      periodEnd: '2026-02-28',
      proration: { fixedDays: 30 },
    });
    expect(february.basic).toBe(330000);
    expect(february.earnings[0].basis).toBe('Fixed 3000');
  });

  it('prorates by calendar days without a basis, as before', () => {
    const pay = july({ basicSalary: 310000, joiningDate: '2026-07-27' });
    expect(pay.basic).toBe(50000);
    expect([pay.paidDays, pay.paidDaysOf]).toEqual([5, 31]);
    expect(pay.earnings[0]).toMatchObject({ amount: 483.87, basis: 'Fixed 3000' });
  });

  it('keeps the daily rates of unpaid leave and absences', () => {
    const pay = july({
      joiningDate: '2026-07-27',
      proration: { fixedDays: 30 },
      unpaidLeaveDays: 1,
      workingDays: 22,
      absence: { days: 1, divisor: 30 },
    });
    expect(pay.deductions.map((l) => [l.code, l.amount])).toEqual([
      ['UL', 15000],
      ['ABS', 11000],
    ]);
  });
});
