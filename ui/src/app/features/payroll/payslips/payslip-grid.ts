import { PayLine, Payslip } from '../../../core/models/payroll.models';

/**
 * PAYSLIP SHEET VIEW: the payslips of a period as one wide table, like the payroll spreadsheet: who,
 * basic, days, one column per earning and per deduction that appears in the period, then the totals.
 */

export type GridColumnKind = 'text' | 'money' | 'days' | 'earning' | 'deduction' | 'total';

export interface GridColumn {
  key: string;
  header: string;
  kind: GridColumnKind;
  /** Pay line columns: the component code. */
  code?: string;
  /** Kept in view when the sheet scrolls sideways. */
  sticky?: boolean;
}

export interface GridRow {
  payslip: Payslip;
  no: number;
  /** Values by column key: text or a number. */
  values: Record<string, string | number>;
}

/** Deductions shown first and last; the others follow by name. */
const FIRST_DEDUCTIONS = ['ABS', 'UNPAID'];
const LAST_DEDUCTIONS = ['ADV-SAL'];

function lineColumns(
  payslips: readonly Payslip[],
  pick: (p: Payslip) => PayLine[],
  kind: 'earning' | 'deduction',
): GridColumn[] {
  const names = new Map<string, string>();
  for (const p of payslips)
    for (const l of pick(p)) if (!names.has(l.code)) names.set(l.code, l.name);
  const rank = (code: string) =>
    kind === 'deduction' && FIRST_DEDUCTIONS.includes(code)
      ? 0
      : kind === 'deduction' && LAST_DEDUCTIONS.includes(code)
        ? 2
        : 1;
  return [...names.entries()]
    .sort(([a, an], [b, bn]) => rank(a) - rank(b) || an.localeCompare(bn))
    .map(([code, name]) => ({ key: `${kind[0]}:${code}`, header: name, kind, code }));
}

export function payslipGridColumns(payslips: readonly Payslip[]): GridColumn[] {
  return [
    { key: 'no', header: 'No.', kind: 'text', sticky: true },
    { key: 'code', header: 'ID', kind: 'text', sticky: true },
    { key: 'name', header: 'Name', kind: 'text', sticky: true },
    { key: 'department', header: 'Department', kind: 'text' },
    { key: 'position', header: 'Position', kind: 'text' },
    { key: 'basic', header: 'Basic', kind: 'money' },
    { key: 'days', header: 'Days employed', kind: 'days' },
    { key: 'leave', header: 'Unpaid leave days', kind: 'days' },
    ...lineColumns(payslips, (p) => p.earnings, 'earning'),
    { key: 'gross', header: 'Total before deductions', kind: 'total' },
    ...lineColumns(payslips, (p) => p.deductions, 'deduction'),
    { key: 'deductions', header: 'Total deductions', kind: 'total' },
    { key: 'net', header: 'Total after deductions', kind: 'total' },
  ];
}

function sumOf(lines: PayLine[], code: string): number {
  return lines.filter((l) => l.code === code).reduce((s, l) => s + l.amount, 0);
}

export function payslipGridRows(
  payslips: readonly Payslip[],
  columns: readonly GridColumn[],
): GridRow[] {
  return payslips.map((p, i) => {
    const values: Record<string, string | number> = {
      no: i + 1,
      code: p.employeeCode,
      name: p.employeeName,
      department: p.departmentName,
      position: p.positionTitle,
      basic: p.basicSalary,
      days: p.daysEmployed,
      leave: p.unpaidLeaveDays,
      gross: p.grossSalary,
      deductions: p.totalDeductions,
      net: p.netSalary,
    };
    for (const c of columns) {
      if (c.kind === 'earning') values[c.key] = sumOf(p.earnings, c.code!);
      if (c.kind === 'deduction') values[c.key] = sumOf(p.deductions, c.code!);
    }
    return { payslip: p, no: i + 1, values };
  });
}

/** The sum of every number column (the sheet's last row). */
export function payslipGridTotals(
  rows: readonly GridRow[],
  columns: readonly GridColumn[],
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const c of columns) {
    if (c.kind === 'text' || c.key === 'days') continue;
    totals[c.key] =
      Math.round(rows.reduce((s, r) => s + Number(r.values[c.key] ?? 0), 0) * 100) / 100;
  }
  return totals;
}

/** Rows sorted by a column; numbers by value, text alphabetically. */
export function sortGridRows(
  rows: readonly GridRow[],
  key: string,
  direction: 'asc' | 'desc',
): GridRow[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = a.values[key];
    const y = b.values[key];
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x ?? '').localeCompare(String(y ?? ''));
    return order * sign || a.no - b.no;
  });
}
