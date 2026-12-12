import ExcelJS from 'exceljs';
import { Payslip } from '../../../core/models/payroll.models';
import { buildPayslipWorkbook, safeText } from './payslip-grid-excel';

const slip = (id: number, name: string, net: number): Payslip =>
  ({
    id,
    employeeCode: `E${id}`,
    employeeName: name,
    departmentName: 'Operations',
    positionTitle: 'Clerk',
    basicSalary: 300000,
    earnings: [{ code: 'OT', name: 'Overtime', amount: 5000, basis: '' }],
    deductions: [
      { code: 'ADV-SAL', name: 'Advance salary', amount: 5000 + 300000 - net, basis: '' },
    ],
    grossSalary: 305000,
    totalDeductions: 305000 - net,
    netSalary: net,
    periodDays: 30,
    daysEmployed: 30,
    unpaidLeaveDays: 0,
  }) as Payslip;

describe('payslip sheet Excel export', () => {
  it('writes a title, the sheet columns, one row per payslip and a totals row', async () => {
    const blob = await buildPayslipWorkbook(
      [slip(1, 'Aye Aye', 280000), slip(2, '=Bo Bo', 290000)],
      'Payslips, March 2026',
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await blob.arrayBuffer());
    const ws = workbook.getWorksheet('Payslips')!;
    expect(ws.getCell('A1').value).toBe('Payslips, March 2026');
    const headers = (ws.getRow(2).values as unknown[]).slice(1);
    expect(headers).toContain('Overtime');
    expect(headers.at(-1)).toBe('Total after deductions');
    expect(ws.getCell('C3').value).toBe('Aye Aye');
    expect(ws.getCell('C4').value).toBe("'=Bo Bo");
    expect(ws.getCell('G3').value).toBe('30/30');
    expect(ws.getCell('C5').value).toBe('Total (2)');
    expect(ws.getRow(5).getCell(headers.length).value).toBe(570000);
  });

  it('keeps formula-like text as plain text', () => {
    expect(safeText('+1 cell')).toBe("'+1 cell");
    expect(safeText('Aung')).toBe('Aung');
  });
});
