import { SalaryComponent } from '../models/payroll.models';
import { PayInput, calculatePay } from './payroll-calc';
import { SalaryPart, salaryOn, salaryParts } from './salary-timeline';

// 600,000 until 14 December 2026 and 700,000 from the 15th: the same figures as the API's
// SalaryChangeTests, so the demo and the server agree to the cent.

const DECEMBER = { startDate: '2026-12-01', endDate: '2026-12-31' };
const STAYS = { joiningDate: '2020-01-01', exitDate: null };
const salary = (basicSalary: number, effectiveFrom: string) => ({ basicSalary, effectiveFrom });
const raisedOn = (date: string) => [salary(700_000, date), salary(600_000, '2020-01-01')];
const part = (basicSalary: number, from: string, to: string, over: Partial<SalaryPart> = {}) => ({
  basicSalary,
  from,
  to,
  unpaidLeaveDays: 0,
  absentDays: 0,
  ...over,
});

const component = (
  code: string,
  type: SalaryComponent['type'],
  calculation: SalaryComponent['calculation'],
  value: number,
): SalaryComponent => ({
  id: 1,
  code,
  name: code,
  type,
  calculation,
  value,
  description: '',
  status: 'Active',
});
const STAFF = [
  component('HOUSING', 'Earning', 'PercentOfBasic', 10),
  component('TRANSPORT', 'Earning', 'Fixed', 50_000),
  component('MEAL', 'Earning', 'Fixed', 30_000),
  component('TAX', 'Deduction', 'PercentOfGross', 5),
  component('SOCIAL', 'Deduction', 'PercentOfGross', 2),
];

const pay = (parts: readonly SalaryPart[], over: Partial<PayInput> = {}) =>
  calculatePay({
    basicSalary: 700_000,
    components: STAFF,
    periodStart: DECEMBER.startDate,
    periodEnd: DECEMBER.endDate,
    ...STAYS,
    workingDays: 23,
    unpaidLeaveDays: 0,
    overtimeLines: [],
    salaryParts: parts,
    ...over,
  })!;

describe('salaryParts', () => {
  it('splits the month at a raise', () => {
    expect(salaryParts(raisedOn('2026-12-15'), DECEMBER, STAYS)).toEqual([
      part(600_000, '2026-12-01', '2026-12-14'),
      part(700_000, '2026-12-15', '2026-12-31'),
    ]);
  });

  it('keeps one part when one basic salary covers every employed day', () => {
    const whole = [part(700_000, '2026-12-01', '2026-12-31')];
    expect(salaryParts(raisedOn('2026-12-01'), DECEMBER, STAYS)).toEqual(whole);
    // Only the structure changes.
    const sameBasic = [salary(700_000, '2020-01-01'), salary(700_000, '2026-12-15')];
    expect(salaryParts(sameBasic, DECEMBER, STAYS)).toEqual(whole);
    // The first salary was given some days after joining.
    const joiner = { joiningDate: '2026-12-05', exitDate: null };
    expect(salaryParts([salary(700_000, '2026-12-10')], DECEMBER, joiner)).toEqual(whole);
    expect(salaryParts([], DECEMBER, STAYS)).toEqual([]);
  });

  it('ignores a raise after the exit or the period', () => {
    const old = [part(600_000, '2026-12-01', '2026-12-31')];
    const leaver = { joiningDate: '2020-01-01', exitDate: '2026-12-10' };
    expect(salaryParts(raisedOn('2026-12-20'), DECEMBER, leaver)).toEqual(old);
    expect(salaryParts(raisedOn('2027-01-05'), DECEMBER, STAYS)).toEqual(old);
  });

  it('finds the salary of a day', () => {
    const own = raisedOn('2026-12-15');
    expect(salaryOn(own, '2026-12-14')?.basicSalary).toBe(600_000);
    expect(salaryOn(own, '2026-12-15')?.basicSalary).toBe(700_000);
    expect(salaryOn(own, '2019-01-01')?.basicSalary).toBe(600_000);
    expect(salaryOn([], '2026-12-01')).toBeUndefined();
  });
});

describe('calculatePay with a salary changed in the month', () => {
  const raised = (date: string, over: Partial<PayInput> = {}) =>
    pay(
      salaryParts(raisedOn(date), DECEMBER, {
        joiningDate: over.joiningDate ?? STAYS.joiningDate,
        exitDate: over.exitDate ?? null,
      }),
      over,
    );

  it('splits the basic by days; the percentages follow it', () => {
    const p = raised('2026-12-15');
    expect(p.basic).toBe(654_838.71);
    expect(p.basicNote).toBe('14/31 days × 600000 + 17/31 days × 700000');
    expect(p.earnings.map((l) => l.amount)).toEqual([65_483.87, 50_000, 30_000]);
    expect(p.gross).toBe(800_322.58);
    expect(p.deductions.map((l) => l.amount)).toEqual([40_016.13, 16_006.45]);
    expect(p.net).toBe(744_300);
    expect([p.daysEmployed, p.paidDays, p.paidDaysOf]).toEqual([31, 31, 31]);
  });

  it('pays the whole month at a raise from the 1st, without a note', () => {
    const p = raised('2026-12-01');
    expect([p.basic, p.basicNote, p.net]).toEqual([700_000, null, 790_500]);
  });

  it('handles two raises in a month', () => {
    const own = [...raisedOn('2026-12-11'), salary(800_000, '2026-12-21')];
    const p = pay(salaryParts(own, DECEMBER, STAYS));
    expect(p.basic).toBe(703_225.81);
    expect(p.basicNote).toBe('10/31 days × 600000 + 10/31 days × 700000 + 11/31 days × 800000');
  });

  it.each([
    [false, '2026-12-15', '14/30 days × 600000 + 16/30 days × 700000', 653_333.33],
    [true, '2026-12-15', '14/30 days × 600000 + 16/30 days × 700000', 653_333.33],
    [true, '2026-12-31', '30/30 days × 600000 + 0/30 days × 700000', 600_000],
  ])('shares a fixed month of 30 days (%s, %s)', (countsDaysEmployed, date, note, basic) => {
    const p = raised(date, { proration: { fixedDays: 30, countsDaysEmployed } });
    expect([p.basicNote, p.basic, p.paidDays]).toEqual([note, basic, 30]);
  });

  it('pays joiners and leavers only their own days of each salary', () => {
    const joiner = raised('2026-12-15', { joiningDate: '2026-12-10' });
    expect(joiner.basicNote).toBe('5/31 days × 600000 + 17/31 days × 700000');
    expect(joiner.basic).toBe(480_645.16);
    const leaver = raised('2026-12-15', {
      exitDate: '2026-12-20',
      proration: { fixedDays: 30 },
    });
    expect(leaver.basicNote).toBe('14/30 days × 600000 + 5/30 days × 700000');
    expect(leaver.basic).toBe(396_666.67);
  });

  it('deducts unpaid leave and absences at the salary of their own days', () => {
    const p = pay(
      [
        part(600_000, '2026-12-01', '2026-12-14', { unpaidLeaveDays: 1, absentDays: 0.5 }),
        part(700_000, '2026-12-15', '2026-12-31', { unpaidLeaveDays: 2, absentDays: 1 }),
      ],
      { components: [], absence: { days: 1.5, divisor: 30 } },
    );
    expect(p.deductions.map((l) => [l.code, l.amount, l.basis])).toEqual([
      ['UL', 26_086.96, '1 day(s) × 26086.96'],
      ['UL', 60_869.57, '2 day(s) × 30434.78'],
      ['ABS', 10_000, '0.5 day(s) × 20000'],
      ['ABS', 23_333.33, '1 day(s) × 23333.33'],
    ]);
  });

  it('never deducts more absence than the basic, and shortens a long note', () => {
    const p = pay(
      [
        part(600_000, '2026-12-01', '2026-12-14', { absentDays: 30 }),
        part(700_000, '2026-12-15', '2026-12-31', { absentDays: 30 }),
      ],
      { components: [], absence: { days: 60, divisor: 30 } },
    );
    expect(p.totalDeductions).toBe(p.basic);

    const many = ['2020-01-01', '2026-12-05', '2026-12-10', '2026-12-15', '2026-12-20'];
    const own = many.map((date, i) => salary(600_000.25 + i * 1000, date));
    expect(pay(salaryParts(own, DECEMBER, STAYS)).basicNote).toBe(
      '5 salaries in the month, each for its own days',
    );
  });
});
