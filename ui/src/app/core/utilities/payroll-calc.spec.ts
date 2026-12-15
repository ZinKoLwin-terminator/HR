import { LeaveApplication, LeaveType } from '../models/leave.models';
import { SalaryComponent } from '../models/payroll.models';
import { DEFAULT_OVERTIME_POLICY } from '../../mock-data/payroll/overtime-policies.mock';
import { calculateOvertime } from './overtime-calc';
import {
  calculatePay,
  cashNote,
  collectUnpaidLeaveDays,
  maskAccount,
  payslipPayment,
  componentAmount,
  componentTotals,
  describeComponent,
  payItemLines,
  sampleGross,
  PayInput,
} from './payroll-calc';

const comp = (
  overrides: Partial<SalaryComponent> & Pick<SalaryComponent, 'code'>,
): SalaryComponent => ({
  id: 1,
  name: overrides.code,
  type: 'Earning',
  calculation: 'Fixed',
  value: 0,
  description: '',
  status: 'Active',
  ...overrides,
});

const HOUSING = comp({
  id: 1,
  code: 'HOUSING',
  name: 'Housing',
  calculation: 'PercentOfBasic',
  value: 10,
});
const TRANSPORT = comp({
  id: 2,
  code: 'TRANSPORT',
  name: 'Transport',
  calculation: 'Fixed',
  value: 50,
});
const TAX = comp({
  id: 3,
  code: 'TAX',
  name: 'Tax',
  type: 'Deduction',
  calculation: 'PercentOfGross',
  value: 5,
});
const SOCIAL = comp({
  id: 4,
  code: 'SOCIAL',
  name: 'Social',
  type: 'Deduction',
  calculation: 'PercentOfGross',
  value: 2,
});
const PENSION = comp({
  id: 5,
  code: 'PENSION',
  name: 'Pension',
  type: 'Deduction',
  calculation: 'PercentOfBasic',
  value: 3,
});

const NOVEMBER: Omit<PayInput, 'basicSalary' | 'components'> = {
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  joiningDate: '2020-01-01',
  exitDate: null,
  workingDays: 20,
  unpaidLeaveDays: 0,
  overtimeLines: [],
};
const pay = (overrides: Partial<PayInput> = {}) =>
  calculatePay({
    basicSalary: 1000,
    components: [HOUSING, TRANSPORT, TAX, SOCIAL],
    ...NOVEMBER,
    ...overrides,
  });

describe('calculatePay', () => {
  it('computes earnings, gross, deductions on gross, and net for a full month', () => {
    const r = pay()!;
    expect(r.basic).toBe(1000);
    expect(r.earnings.map((l) => [l.code, l.amount])).toEqual([
      ['HOUSING', 100],
      ['TRANSPORT', 50],
    ]);
    expect(r.gross).toBe(1150);
    expect(r.deductions.map((l) => [l.code, l.amount])).toEqual([
      ['TAX', 57.5],
      ['SOCIAL', 23],
    ]);
    expect(r.totalDeductions).toBe(80.5);
    expect(r.net).toBe(1069.5);
    expect(r.daysEmployed).toBe(30);
    expect(r.earnings[0].basis).toBe('10% of basic');
  });

  it('prorates basic and fixed amounts for joiners and leavers', () => {
    // Joined 16 Nov: 15 of 30 days
    const joiner = pay({ joiningDate: '2026-11-16' })!;
    expect(joiner.daysEmployed).toBe(15);
    expect(joiner.basic).toBe(500);
    expect(joiner.earnings.map((l) => l.amount)).toEqual([50, 25]); // 10% of prorated basic, half the fixed amount
    expect(joiner.gross).toBe(575);

    // Left on 10 Nov: 10 of 30 days
    const leaver = pay({ exitDate: '2026-11-10' })!;
    expect(leaver.daysEmployed).toBe(10);
    expect(leaver.basic).toBe(333.33);
  });

  it('returns null when the employee was not employed during the period', () => {
    expect(pay({ joiningDate: '2026-12-01' })).toBeNull();
    expect(pay({ exitDate: '2026-10-31' })).toBeNull();
  });

  it('adds the overtime lines to gross and deducts unpaid leave at the daily rate', () => {
    // The default policy: hourly = 1000 / (20 × 8) = 6.25; 2 h × 6.25 × 1.5 = 18.75
    const { lines } = calculateOvertime({
      entries: [
        {
          id: 1,
          date: '2026-11-03',
          startTime: '18:00',
          endTime: '20:00',
          policy: DEFAULT_OVERTIME_POLICY,
        },
      ],
      month: () => ({ basicSalary: 1000, workingDays: 20, components: [] }),
      day: () => ({ dayType: 'Normal', shiftHours: 8 }),
      punches: [],
      priorPaid: [],
    });
    const r = pay({ overtimeLines: lines, unpaidLeaveDays: 2 })!;
    expect(r.earnings.find((l) => l.code === 'OT')).toMatchObject({
      amount: 18.75,
      name: 'Overtime pay',
      basis: '2 h × 6.25 × 1.5',
    });
    // daily = 1000 / 20 = 50; 2 days = 100
    expect(r.deductions.find((l) => l.code === 'UL')).toMatchObject({
      amount: 100,
      name: 'Unpaid leave',
    });
    expect(r.gross).toBe(1168.75); // overtime is part of gross, so tax is taken on it
    expect(r.deductions.find((l) => l.code === 'TAX')?.amount).toBe(58.44);
    expect(r.net).toBeCloseTo(r.gross - r.totalDeductions, 2);
  });

  it('ignores inactive components and supports percentage-of-basic deductions', () => {
    const r = pay({ components: [HOUSING, { ...TRANSPORT, status: 'Inactive' }, PENSION] })!;
    expect(r.earnings.map((l) => l.code)).toEqual(['HOUSING']);
    expect(r.deductions).toEqual([
      { code: 'PENSION', name: 'Pension', amount: 30, basis: '3% of basic' },
    ]);
  });

  describe('monthly pay items', () => {
    const PLUS = comp({ id: 9, code: 'DIFF-PLUS', name: 'Difference +' });
    const MINUS = comp({ id: 10, code: 'DIFF-MINUS', name: 'Difference -', type: 'Deduction' });
    const lines = payItemLines(
      [
        { componentId: 9, amount: 200 },
        { componentId: 10, amount: 40.555 },
        { componentId: 99, amount: 1 },
      ],
      (id) => [PLUS, MINUS].find((c) => c.id === id),
    );

    it('makes payslip lines from the component, split by type, leaving unknown components out', () => {
      expect(lines.earnings).toEqual([
        { code: 'DIFF-PLUS', name: 'Difference +', amount: 200, basis: 'Monthly item' },
      ]);
      expect(lines.deductions).toEqual([
        { code: 'DIFF-MINUS', name: 'Difference -', amount: 40.56, basis: 'Monthly item' },
      ]);
    });

    it('adds earnings before gross, so percent-of-gross deductions grow', () => {
      const r = pay({ itemEarnings: lines.earnings })!;
      expect(r.earnings.at(-1)?.code).toBe('DIFF-PLUS');
      expect(r.gross).toBe(1350);
      expect(r.deductions.find((l) => l.code === 'TAX')?.amount).toBe(67.5);
    });

    it('appends deductions after unpaid leave, as entered (not prorated)', () => {
      const r = pay({
        joiningDate: '2026-11-16',
        unpaidLeaveDays: 1,
        itemDeductions: lines.deductions,
      })!;
      expect(r.deductions.map((l) => l.code)).toEqual(['TAX', 'SOCIAL', 'UL', 'DIFF-MINUS']);
      expect(r.deductions.at(-1)?.amount).toBe(40.56);
      expect(r.net).toBeCloseTo(r.gross - r.totalDeductions, 2);
    });

    it('allows deductions above gross (payroll warns, it does not cap)', () => {
      const r = pay({ itemDeductions: [{ ...lines.deductions[0], amount: 5000 }] })!;
      expect(r.net).toBeLessThan(0);
    });
  });

  it('describes components', () => {
    expect(describeComponent(HOUSING)).toBe('10% of basic');
    expect(describeComponent(TAX)).toBe('5% of gross');
    expect(describeComponent(TRANSPORT)).toBe('Fixed 50');
  });
});

describe('collectUnpaidLeaveDays', () => {
  const types = [
    { id: 1, isPaid: true },
    { id: 6, isPaid: false },
  ] as LeaveType[];
  const leave = (o: Partial<LeaveApplication>): LeaveApplication =>
    ({
      employeeId: 1,
      leaveTypeId: 6,
      status: 'Approved',
      halfDay: false,
      startDate: '2026-11-02',
      endDate: '2026-11-03',
      ...o,
    }) as LeaveApplication;
  const collect = (leaves: LeaveApplication[], holidays = new Set<string>()) =>
    collectUnpaidLeaveDays(1, '2026-11-01', '2026-11-30', leaves, types, holidays, [0, 6]);

  it('counts only approved unpaid leave, clamped to the period and excluding weekends and holidays', () => {
    expect(collect([leave({})])).toBe(2);
    expect(collect([leave({ leaveTypeId: 1 })])).toBe(0); // paid leave
    expect(collect([leave({ status: 'Submitted' })])).toBe(0);
    expect(collect([leave({ employeeId: 2 })])).toBe(0);
    // 26 Oct – 4 Nov: only 2 and 3 and 4 Nov fall in the period (Mon–Wed)
    expect(collect([leave({ startDate: '2026-10-26', endDate: '2026-11-04' })])).toBe(3);
    expect(
      collect([leave({ startDate: '2026-11-02', endDate: '2026-11-08' })], new Set(['2026-11-04'])),
    ).toBe(4);
    expect(
      collect([leave({ halfDay: true, startDate: '2026-11-02', endDate: '2026-11-02' })]),
    ).toBe(0.5);
  });
});

describe('componentTotals', () => {
  // The sample set from the salary components screen.
  const SET: SalaryComponent[] = [
    comp({ id: 1, code: 'HOUSING', calculation: 'PercentOfBasic', value: 10 }),
    comp({ id: 2, code: 'TRANSPORT', value: 50_000 }),
    comp({ id: 3, code: 'MEAL', value: 30_000 }),
    comp({ id: 4, code: 'PERFORMANCE', calculation: 'PercentOfBasic', value: 5 }),
    comp({ id: 5, code: 'EXECUTIVE', value: 300_000 }),
    comp({ id: 6, code: 'TAX', type: 'Deduction', calculation: 'PercentOfGross', value: 5 }),
    comp({ id: 7, code: 'SOCIAL', type: 'Deduction', calculation: 'PercentOfGross', value: 2 }),
    comp({
      id: 8,
      code: 'PENSION',
      type: 'Deduction',
      calculation: 'PercentOfBasic',
      value: 3,
      status: 'Inactive',
    }),
  ];

  it('adds active earnings to basic for gross and leaves inactive deductions out', () => {
    const totals = componentTotals(500_000, SET);
    expect(totals.gross).toBe(955_000);
    expect(totals.totalDeductions).toBe(66_850);
    expect(totals.net).toBe(888_150);
    expect(totals.amounts.get(6)).toBe(47_750);
    // Shown for the inactive component, but not counted.
    expect(totals.amounts.get(8)).toBe(15_000);
  });

  it('works out gross for other salaries', () => {
    expect(sampleGross(1_000_000, SET)).toBe(1_530_000);
    expect(sampleGross(3_000_000, SET)).toBe(3_830_000);
  });

  it('pays an earning set to % of gross on basic, as the payroll run does', () => {
    const earning = { type: 'Earning', calculation: 'PercentOfGross', value: 10 } as const;
    expect(componentAmount(earning, 500_000, 955_000)).toBe(50_000);
    expect(componentAmount({ ...earning, type: 'Deduction' }, 500_000, 955_000)).toBe(95_500);
  });
});

describe('payslip payment (Bank or Cash)', () => {
  const cash = { paymentMethod: 'Cash', bankName: null, accountMasked: null };
  const account = { bankName: 'Sample Bank', accountNumber: '1234567890' };

  it('pays by bank when the method is Bank and the account number can be masked', () => {
    expect(maskAccount('1234567890')).toBe('•••• 7890');
    const bank = { paymentMethod: 'Bank', bankName: 'Sample Bank', accountMasked: '•••• 7890' };
    expect(payslipPayment('EMP-001', 'Bank', account)).toEqual(bank);
    // Records from before the method existed count as Bank.
    expect(payslipPayment('EMP-001', undefined, account)).toEqual(bank);
  });

  it('pays in cash without a warning when the method is Cash, even with an account on file', () => {
    expect(payslipPayment('EMP-001', 'Cash', account)).toEqual(cash);
    expect(payslipPayment('EMP-001', 'Cash', null)).toEqual(cash);
    expect(payslipPayment('EMP-001', 'Cash', { bankName: '', accountNumber: '' })).toEqual(cash);
  });

  it('pays in cash with a warning naming the code when the method is Bank but there is no account', () => {
    const warned = {
      ...cash,
      warning:
        'EMP-001: the payment method is Bank but there is no bank account; the payslip is marked Cash.',
    };
    expect(payslipPayment('EMP-001', 'Bank', null)).toEqual(warned);
    expect(payslipPayment('EMP-001', 'Bank', { bankName: '', accountNumber: '' })).toEqual(warned);
    expect(
      payslipPayment('EMP-001', 'Bank', { bankName: '  ', accountNumber: '1234567890' }),
    ).toEqual(warned);
  });

  it('pays in cash with a warning when the account number cannot be masked', () => {
    expect(maskAccount('12')).toBeNull();
    expect(
      payslipPayment('EMP-001', 'Bank', { bankName: 'Sample Bank', accountNumber: '12ab' }),
    ).toEqual({
      ...cash,
      warning: 'EMP-001: the bank account number is not usable; the payslip is marked Cash.',
    });
  });

  it('notes how many payslips are paid in cash', () => {
    expect(cashNote(0)).toBeNull();
    expect(cashNote(1)).toBe(
      '1 payslip is paid in cash (payment method Cash, or no usable bank account).',
    );
    expect(cashNote(3)).toBe(
      '3 payslips are paid in cash (payment method Cash, or no usable bank account).',
    );
  });
});
