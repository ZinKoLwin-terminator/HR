import { AbsenceDeductionPolicy } from '../models/payroll.models';
import {
  absenceDivisor,
  absencePolicyErrors,
  absenceRuleApplies,
  describeAbsenceDivisor,
} from './absence-deduction';
import { absenceLine, calculatePay } from './payroll-calc';

const valid: Omit<AbsenceDeductionPolicy, 'id'> = {
  companyId: null,
  isActive: true,
  effectiveFrom: '2026-12-01',
  divisorMethod: 'FixedDays',
  divisorDays: 30,
};

describe('absence deduction rules', () => {
  it('applies from its month while it is active', () => {
    expect(absenceRuleApplies(valid, '2026-12-01')).toBe(true);
    expect(absenceRuleApplies(valid, '2027-01-01')).toBe(true);
    expect(absenceRuleApplies(valid, '2026-11-01')).toBe(false);
    expect(absenceRuleApplies({ ...valid, isActive: false }, '2026-12-01')).toBe(false);
    expect(absenceRuleApplies(null, '2026-12-01')).toBe(false);
  });

  it('divides by the fixed days, the working days or the calendar days', () => {
    expect(absenceDivisor(valid, 23, 31)).toBe(30);
    expect(absenceDivisor({ divisorMethod: 'WorkingDays', divisorDays: null }, 23, 31)).toBe(23);
    expect(absenceDivisor({ divisorMethod: 'CalendarDays', divisorDays: null }, 23, 31)).toBe(31);
    expect(describeAbsenceDivisor(valid)).toBe('÷ 30 days');
    expect(describeAbsenceDivisor({ divisorMethod: 'WorkingDays', divisorDays: null })).toBe(
      '÷ working days',
    );
  });

  it('reports every problem by field', () => {
    expect(absencePolicyErrors(valid)).toEqual({});
    expect(absencePolicyErrors({ ...valid, effectiveFrom: '2026-12-02', divisorDays: 0 })).toEqual({
      effectiveFrom: 'Choose a month.',
      divisorDays: 'Enter the days from 1 to 31.',
    });
    expect(absencePolicyErrors({ ...valid, divisorDays: 32 })).toHaveProperty('divisorDays');
    expect(absencePolicyErrors({ ...valid, divisorDays: 1.5 })).toHaveProperty('divisorDays');
    expect(
      absencePolicyErrors({ ...valid, divisorMethod: 'WorkingDays', divisorDays: null }),
    ).toEqual({});
    expect(
      absencePolicyErrors({ ...valid, divisorMethod: 'Monthly' as never, divisorDays: null }),
    ).toHaveProperty('divisorMethod');
  });
});

describe('absenceLine', () => {
  it('costs basic ÷ divisor per absent day, as the customer sheets do', () => {
    expect(absenceLine({ days: 3, divisor: 30 }, 450000, 450000)).toEqual({
      code: 'ABS',
      name: 'Absence',
      amount: 45000,
      basis: '3 day(s) × 15000',
    });
    expect(absenceLine({ days: 1, divisor: 30 }, 500000, 500000)).toMatchObject({
      amount: 16666.67,
      basis: '1 day(s) × 16666.67',
    });
    expect(absenceLine({ days: 0.5, divisor: 30 }, 1000, 1000)?.amount).toBe(16.67);
  });

  it('is left out without days or a divisor, and never exceeds the prorated basic', () => {
    expect(absenceLine({ days: 0, divisor: 30 }, 1000, 1000)).toBeNull();
    expect(absenceLine({ days: 2, divisor: 0 }, 1000, 1000)).toBeNull();
    expect(absenceLine(null, 1000, 1000)).toBeNull();
    expect(absenceLine({ days: 25, divisor: 30 }, 3100, 1000)?.amount).toBe(1000);
  });

  it('follows unpaid leave and precedes the pay item deductions on the payslip', () => {
    const pay = calculatePay({
      basicSalary: 450000,
      components: [],
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      joiningDate: '2020-01-01',
      exitDate: null,
      workingDays: 23,
      unpaidLeaveDays: 1,
      overtimeLines: [],
      itemDeductions: [{ code: 'LOAN', name: 'Loan', amount: 100, basis: 'Monthly item' }],
      absence: { days: 3, divisor: 30 },
    })!;
    expect(pay.deductions.map((l) => l.code)).toEqual(['UL', 'ABS', 'LOAN']);
    expect(pay.deductions[1].amount).toBe(45000);
    expect(pay.net).toBe(pay.gross - pay.totalDeductions);
  });
});
