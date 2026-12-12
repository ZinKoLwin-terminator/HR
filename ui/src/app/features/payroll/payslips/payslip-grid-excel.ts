import type { Workbook } from 'exceljs';
import { Payslip } from '../../../core/models/payroll.models';
import { GridColumn, payslipGridColumns, payslipGridRows, payslipGridTotals } from './payslip-grid';

/**
 * PAYSLIP SHEET AS EXCEL: the sheet view written to an .xlsx workbook, one row per payslip, with
 * the same columns, a title row, frozen headers and names, header filters and a totals row.
 */

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const FILLS: Record<GridColumn['kind'], string> = {
  text: 'FF1F3A68',
  money: 'FF1F3A68',
  days: 'FF1F3A68',
  earning: 'FF2E6B4F',
  deduction: 'FF9A3434',
  total: 'FF14284A',
};

/** Text that a spreadsheet could run as a formula is kept as plain text. */
export function safeText(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** The value written to a cell: numbers stay numbers, the days column reads "17/30". */
export function excelValue(
  column: GridColumn,
  payslip: Payslip,
  value: string | number,
): string | number {
  if (column.key === 'days') return `${payslip.daysEmployed}/${payslip.periodDays}`;
  return typeof value === 'number' ? value : safeText(value ?? '');
}

export async function buildPayslipWorkbook(
  payslips: readonly Payslip[],
  title: string,
): Promise<Blob> {
  type ExcelLibrary = typeof import('exceljs');
  const module = await import('exceljs');
  const lib = ((module as { default?: ExcelLibrary }).default ?? module) as ExcelLibrary;
  const workbook: Workbook = new lib.Workbook();
  workbook.creator = 'APEX HRMS';
  workbook.title = title;
  workbook.created = new Date();

  const columns = payslipGridColumns(payslips);
  const rows = payslipGridRows(payslips, columns);
  const totals = payslipGridTotals(rows, columns);
  const ws = workbook.addWorksheet('Payslips');

  // Row 1: the title. Row 2: the headers.
  ws.mergeCells(1, 1, 1, Math.min(columns.length, 8));
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 14 };
  ws.getRow(1).height = 22;

  const head = ws.getRow(2);
  head.height = 32;
  columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: FILLS[c.kind] } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: c.kind === 'text' ? 'left' : 'center',
      wrapText: true,
    };
    const widest = rows.reduce(
      (max, r) => Math.max(max, String(excelValue(c, r.payslip, r.values[c.key])).length),
      Math.min(c.header.length, 16),
    );
    ws.getColumn(i + 1).width = Math.min(36, Math.max(c.key === 'no' ? 6 : 10, widest + 2));
  });

  rows.forEach((r, ri) => {
    const row = ws.getRow(ri + 3);
    columns.forEach((c, ci) => {
      const cell = row.getCell(ci + 1);
      cell.value = excelValue(c, r.payslip, r.values[c.key]);
      if (typeof cell.value === 'number' && c.key !== 'no') cell.numFmt = '#,##0;-#,##0;"-"';
      if (c.key === 'days') cell.alignment = { horizontal: 'right' };
      if (c.kind === 'deduction') cell.font = { color: { argb: 'FFB3261E' } };
      if (c.kind === 'total') cell.font = { bold: true };
    });
  });

  const totalRow = ws.getRow(rows.length + 3);
  totalRow.getCell(3).value = `Total (${rows.length})`;
  columns.forEach((c, ci) => {
    const cell = totalRow.getCell(ci + 1);
    if (c.key in totals) {
      cell.value = totals[c.key];
      cell.numFmt = '#,##0;-#,##0;"-"';
    }
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EAF0' } };
    cell.border = { top: { style: 'thin', color: { argb: 'FF8A8F98' } } };
  });

  ws.views = [{ state: 'frozen', xSplit: 3, ySplit: 2 }];
  ws.autoFilter = {
    from: { row: 2, column: 1 },
    to: { row: rows.length + 2, column: columns.length },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as ArrayBuffer], { type: XLSX_TYPE });
}
