import { Payslip } from '../../../core/models/payroll.models';
import {
  payslipGridColumns,
  payslipGridRows,
  payslipGridTotals,
  sortGridRows,
} from './payslip-grid';

function slip(id: number, name: string, over: Partial<Payslip>): Payslip {
  return {
    id,
    runId: 1,
    periodName: 'March 2026',
    employeeId: id,
    employeeCode: `E${100 + id}`,
    employeeName: name,
    departmentId: 1,
    departmentName: 'Operations',
    positionTitle: 'Clerk',
    companyName: 'Sample Co',
    bankName: null,
    accountMasked: null,
    basicSalary: 300000,
    earnings: [],
    deductions: [],
    grossSalary: 300000,
    totalDeductions: 0,
    netSalary: 300000,
    periodDays: 31,
    daysEmployed: 30,
    workingDays: 26,
    unpaidLeaveDays: 0,
    overtimeMinutes: 0,
    generatedOn: '2026-03-31',
    ...over,
  } as Payslip;
}

const line = (code: string, name: string, amount: number) =>
  ({ code, name, amount }) as Payslip['earnings'][number];

const slips = [
  slip(1, 'Aye Aye', {
    earnings: [line('OT', 'Overtime', 5000)],
    deductions: [line('ADV-SAL', 'Advance salary', 20000), line('FINE', 'Fine', 1000)],
    grossSalary: 305000,
    totalDeductions: 21000,
    netSalary: 284000,
  }),
  slip(2, 'Bo Bo', {
    earnings: [line('ATT', 'Attendance bonus', 10000)],
    deductions: [line('ABS', 'Absence', 10000)],
    grossSalary: 310000,
    totalDeductions: 10000,
    netSalary: 300000,
  }),
];

describe('payslip grid', () => {
  it('makes one column per earning and deduction, absence first and advance last', () => {
    const headers = payslipGridColumns(slips).map((c) => c.header);
    expect(headers.slice(8)).toEqual([
      'Attendance bonus',
      'Overtime',
      'Total before deductions',
      'Absence',
      'Fine',
      'Advance salary',
      'Total deductions',
      'Total after deductions',
    ]);
  });

  it('fills rows with zero for missing lines and totals every money column', () => {
    const columns = payslipGridColumns(slips);
    const rows = payslipGridRows(slips, columns);
    expect(rows[0].values['e:ATT']).toBe(0);
    expect(rows[1].values['d:ABS']).toBe(10000);
    const totals = payslipGridTotals(rows, columns);
    expect(totals['net']).toBe(584000);
    expect(totals['e:OT']).toBe(5000);
    expect(totals['days']).toBeUndefined();
  });

  it('sorts by numbers and by text', () => {
    const columns = payslipGridColumns(slips);
    const rows = payslipGridRows(slips, columns);
    expect(sortGridRows(rows, 'net', 'desc')[0].values['name']).toBe('Bo Bo');
    expect(sortGridRows(rows, 'name', 'asc')[0].values['name']).toBe('Aye Aye');
  });
});
