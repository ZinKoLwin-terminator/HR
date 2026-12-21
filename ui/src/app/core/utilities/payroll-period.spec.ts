import { Employee } from '../models/employee.models';
import { PayrollRun, Payslip, SalaryAssignment } from '../models/payroll.models';
import {
  bankTransferRows,
  changePercent,
  currentRun,
  estimatePayroll,
  isCashPayslip,
  monthTiles,
  paymentSummary,
  payslipFlags,
  previousProcessedRun,
  readinessChecks,
} from './payroll-period';

function run(
  month: number,
  status: PayrollRun['status'],
  extra: Partial<PayrollRun> = {},
): PayrollRun {
  const mm = String(month).padStart(2, '0');
  const last = new Date(2026, month, 0).getDate();
  return {
    id: month,
    periodName: `${month}/2026`,
    year: 2026,
    month,
    startDate: `2026-${mm}-01`,
    endDate: `2026-${mm}-${last}`,
    payDate: `2026-${mm}-${last}`,
    status,
    employeeCount: 0,
    totalBasic: 0,
    totalAllowances: 0,
    totalGross: 0,
    totalDeductions: 0,
    totalNet: 0,
    warnings: [],
    processedOn: null,
    approvedBy: null,
    approvedOn: null,
    paidOn: null,
    ...extra,
  };
}

function employee(id: number, joiningDate: string, exitDate: string | null = null): Employee {
  return { id, firstName: `E${id}`, lastName: 'Test', joiningDate, exitDate } as Employee;
}

function salary(employeeId: number, basicSalary: number, effectiveFrom: string): SalaryAssignment {
  return {
    id: employeeId * 10,
    employeeId,
    structureId: 1,
    basicSalary,
    effectiveFrom,
    remarks: '',
  };
}

function payslip(extra: Partial<Payslip>): Payslip {
  return {
    employeeId: 1,
    daysEmployed: 30,
    periodDays: 30,
    overtimeMinutes: 0,
    unpaidLeaveDays: 0,
    bankName: 'KBZ',
    accountMasked: '•••• 4452',
    ...extra,
  } as Payslip;
}

describe('payroll period rules', () => {
  it('compares to the previous processed period and picks the period needing attention', () => {
    const runs = [
      run(9, 'Paid', { totalNet: 100 }),
      run(10, 'Paid', { totalNet: 110 }),
      run(11, 'Draft'),
    ];
    expect(previousProcessedRun(runs[2], runs)?.month).toBe(10);
    expect(changePercent(110, 100)).toBe(10);
    expect(changePercent(5, 0)).toBeNull();
    expect(currentRun(runs)?.month).toBe(11);
    expect(currentRun(runs.slice(0, 2))?.month).toBe(10);
  });

  it('offers only months without a period and not ahead of today', () => {
    const tiles = monthTiles(2026, [run(10, 'Paid'), run(11, 'Draft')], '2026-11-23');
    expect(tiles.map((t) => t.state)).toEqual([
      ...Array(9).fill('available'),
      'taken',
      'taken',
      'future',
    ]);
    expect(tiles[10].note).toBe('Draft');
  });

  it('flags part months, high overtime, unpaid leave, cash payslips and missed runs', () => {
    expect(payslipFlags(payslip({}), new Set([1]), '2026-10-31')).toEqual([]);
    expect(
      payslipFlags(
        payslip({ daysEmployed: 13, overtimeMinutes: 601, unpaidLeaveDays: 2, accountMasked: '' }),
        new Set(),
        '2026-10-31',
      ),
    ).toEqual(['prorated', 'highOvertime', 'unpaidLeave', 'cash']);
    expect(
      payslipFlags(
        payslip({ paymentMethod: 'Cash', bankName: null, accountMasked: null }),
        null,
        null,
      ),
    ).toEqual(['cash']);
    expect(payslipFlags(payslip({}), new Set(), '2026-10-31')).toEqual(['firstPayroll']);
    expect(payslipFlags(payslip({}), null, null)).toEqual([]);
  });

  it('lists warnings for pending overtime, waiting leave and missing salaries', () => {
    const nov = run(11, 'Draft');
    const checks = readinessChecks(nov, {
      today: '2026-12-02',
      employees: [employee(1, '2020-01-01'), employee(2, '2026-11-18'), employee(3, '2021-01-01')],
      assignments: [
        salary(1, 3000, '2020-01-01'),
        salary(2, 900, '2026-11-18'),
        salary(1, 3300, '2026-12-01'),
      ],
      overtime: [
        { status: 'Pending', date: '2026-11-10' },
        { status: 'Pending', date: '2026-10-10' },
      ] as never,
      leave: [],
    });
    const byKey = new Map(checks.map((c) => [c.key, c]));
    expect(byKey.get('attendance')?.tone).toBe('ok');
    expect(byKey.get('overtime')?.title).toBe('1 overtime request still pending');
    expect(byKey.get('leave')?.tone).toBe('ok');
    expect(byKey.get('salary')?.title).toBe('1 employee has no salary');
    expect(byKey.get('changes')?.detail).toBe(
      '1 new joiner will be prorated · 1 later change is ignored',
    );
  });

  it('counts and estimates a salary changed in the month by its own days', () => {
    const nov = run(11, 'Draft');
    const people = [employee(1, '2020-01-01')];
    const raised = [salary(1, 3000, '2020-01-01'), salary(1, 6000, '2026-11-16')];
    const checks = readinessChecks(nov, {
      today: '2026-12-02',
      employees: people,
      assignments: raised,
      overtime: [],
      leave: [],
    });
    expect(checks.find((c) => c.key === 'changes')?.detail).toBe(
      '1 salary change in the month will be split by days',
    );
    expect(estimatePayroll(nov, people, raised, undefined).basic).toBe(4500);
  });

  it('skips checks whose data could not be read', () => {
    const checks = readinessChecks(run(11, 'Draft'), {
      today: '2026-11-23',
      employees: null,
      assignments: null,
      overtime: null,
      leave: null,
    });
    expect(checks.map((c) => c.key)).toEqual(['attendance']);
    expect(checks[0].tone).toBe('warn');
  });

  it('estimates from prorated basic and the previous period’s ratios', () => {
    const previous = run(10, 'Paid', { totalBasic: 1000, totalGross: 1200, totalDeductions: 120 });
    const e = estimatePayroll(
      run(11, 'Draft'),
      [employee(1, '2020-01-01'), employee(2, '2026-11-16'), employee(3, '2020-01-01')],
      [salary(1, 3000, '2020-01-01'), salary(2, 3000, '2026-11-16')],
      previous,
    );
    expect(e.payslips).toBe(2);
    expect(e.basic).toBe(4500);
    expect(e.gross).toBe(5400);
    expect(e.deductions).toBe(540);
    expect(e.net).toBe(4860);
    expect(estimatePayroll(run(11, 'Draft'), [], [], undefined).gross).toBeNull();
  });

  it('reads a payslip as Cash when marked Cash or when it has no bank account', () => {
    expect(isCashPayslip(payslip({ paymentMethod: 'Bank' }))).toBe(false);
    expect(isCashPayslip(payslip({}))).toBe(false);
    expect(
      isCashPayslip(payslip({ paymentMethod: 'Cash', bankName: null, accountMasked: null })),
    ).toBe(true);
    expect(isCashPayslip(payslip({ bankName: null, accountMasked: null }))).toBe(true);
  });

  it('leaves Cash payslips out of the bank transfer file and counts both methods', () => {
    const bank = payslip({
      employeeCode: 'EMP-001',
      employeeName: 'Test One',
      paymentMethod: 'Bank',
      netSalary: 1000,
    });
    const cash = payslip({
      employeeCode: 'EMP-002',
      employeeName: 'Test Two',
      paymentMethod: 'Cash',
      bankName: null,
      accountMasked: null,
      netSalary: 250.5,
    });

    const rows = bankTransferRows([bank, cash], '2026-11-30');

    expect(rows).toEqual([
      ['Employee code', 'Employee', 'Bank', 'Account (masked)', 'Net pay', 'Pay date'],
      ['EMP-001', 'Test One', 'KBZ', '•••• 4452', '1000.00', '2026-11-30'],
    ]);
    expect(paymentSummary([bank, cash, cash])).toEqual({
      bank: { count: 1, net: 1000 },
      cash: { count: 2, net: 501 },
    });
  });
});
