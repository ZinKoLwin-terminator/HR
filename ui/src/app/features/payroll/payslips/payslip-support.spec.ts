import { PayrollRun, Payslip } from '../../../core/models/payroll.models';
import {
  amountInWords,
  netPayTrend,
  numberInWords,
  payslipAccess,
  payslipHistory,
  periodStatusText,
  yearToDate,
} from './payslip-support';

const run = (id: number, year: number, month: number, status = 'Paid') =>
  ({
    id,
    year,
    month,
    status,
    periodName: `M${month} ${year}`,
    payDate: `${year}-${String(month).padStart(2, '0')}-28`,
    paidOn: null,
  }) as unknown as PayrollRun;

const slip = (id: number, runId: number, net: number, tax: number) =>
  ({
    id,
    runId,
    employeeId: 1,
    grossSalary: net + tax,
    totalDeductions: tax,
    netSalary: net,
    deductions: [{ code: 'TAX', name: 'Income tax', basis: '', amount: tax }],
    earnings: [],
  }) as unknown as Payslip;

describe('payslip support', () => {
  it('writes numbers in words', () => {
    expect(numberInWords(0)).toBe('zero');
    expect(numberInWords(17)).toBe('seventeen');
    expect(numberInWords(105)).toBe('one hundred five');
    expect(numberInWords(8_948_617)).toBe(
      'eight million nine hundred forty-eight thousand six hundred seventeen',
    );
    expect(numberInWords(2_000_040)).toBe('two million forty');
  });

  it('writes amounts in words with the currency', () => {
    expect(amountInWords(1, 'MMK')).toBe('One kyat');
    expect(amountInWords(1200, 'MMK')).toBe('One thousand two hundred kyats');
    expect(amountInWords(10.29, 'MMK')).toBe('Ten kyats and twenty-nine pyas');
    expect(amountInWords(3, 'EUR')).toBe('Three EUR');
  });

  it('releases payslips to employees once the run is approved', () => {
    expect(payslipAccess('Pending Approval')).toBe('Not released');
    expect(payslipAccess('Approved')).toBe('Released');
    expect(payslipAccess('Paid')).toBe('Released');
    expect(payslipAccess('Paid', false)).toBe('Released, not opened');
    expect(payslipAccess('Approved', true)).toBe('Viewed by employee');
    expect(payslipAccess('Pending Approval', true)).toBe('Not released');
  });

  it('describes a period by its state', () => {
    expect(periodStatusText(run(1, 2026, 11, 'Pending Approval'))).toBe('Pending approval');
    expect(periodStatusText({ ...run(2, 2026, 10), paidOn: '2026-10-31T09:00:00Z' })).toBe(
      'Paid 31 Oct',
    );
  });

  it('totals the fiscal year up to the current period', () => {
    // Fiscal year from April: Feb 2026 belongs to the previous one, Dec 2026 is after November.
    const runs = new Map(
      [run(1, 2026, 2), run(2, 2026, 4), run(3, 2026, 10), run(4, 2026, 11), run(5, 2026, 12)].map(
        (r) => [r.id, r] as const,
      ),
    );
    const current = slip(40, 4, 1000, 100);
    const history = [
      slip(10, 1, 999, 9),
      slip(20, 2, 800, 80),
      slip(30, 3, 900, 90),
      current,
      slip(50, 5, 5, 5),
    ];
    const ytd = yearToDate(current, history, runs, 4)!;
    expect(ytd.count).toBe(3);
    expect(ytd.net).toBe(2700);
    expect(ytd.deductions).toEqual([{ code: 'TAX', name: 'Income tax', amount: 270 }]);
    expect(ytd.since).toBe('Apr 2026');
  });

  it('builds the trend up to the current period, oldest first', () => {
    const runs = new Map(
      [run(1, 2026, 9), run(2, 2026, 10), run(3, 2026, 11)].map((r) => [r.id, r] as const),
    );
    const entries = payslipHistory([slip(3, 3, 3, 0), slip(1, 1, 1, 0), slip(2, 2, 2, 0)], runs);
    expect(entries.map((e) => e.payslip.id)).toEqual([3, 2, 1]);
    expect(netPayTrend(entries, slip(2, 2, 2, 0)).map((e) => e.payslip.id)).toEqual([1, 2]);
  });
});
