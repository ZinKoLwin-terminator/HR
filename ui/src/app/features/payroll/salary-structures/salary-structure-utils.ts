import {
  SalaryComponent,
  SalaryStructure,
  SalaryStructureSummary,
} from '../../../core/models/payroll.models';
import { componentTotals } from '../../../core/utilities/payroll-calc';
import {
  compareComponents,
  methodLabel,
  valueText,
} from '../salary-components/salary-component-utils';

/**
 * Monthly basic salaries the pay preview can be worked out on. Sample figures spanning the job
 * grade bands; not anyone's salary.
 */
export const PREVIEW_BASICS: readonly number[] = [500_000, 1_000_000, 3_000_000, 8_000_000];

/** The basic the screen starts on. */
export const DEFAULT_BASIC = PREVIEW_BASICS[1];

/** A summary row for a structure the server has not counted (or when the summary failed). */
export function emptySummary(structureId: number): SalaryStructureSummary {
  return { structureId, employeeCount: 0, employeeIds: [], modifiedBy: null };
}

/** The structure's components, in the structure's display order (unknown ids are skipped). */
export function componentsOf(
  structure: Pick<SalaryStructure, 'componentIds'>,
  byId: ReadonlyMap<number, SalaryComponent>,
): SalaryComponent[] {
  return structure.componentIds.map((id) => byId.get(id)).filter((c): c is SalaryComponent => !!c);
}

/** One line of the pay preview. */
export interface PayPreviewLine {
  component: SalaryComponent;
  amount: number;
}

/**
 * What a full month on `basic` comes to with these components, by the payroll rules (inactive
 * components are skipped, % of gross deductions are worked out on basic plus active earnings).
 * Sample figures, not a payslip.
 */
export interface PayPreview {
  basic: number;
  earnings: PayPreviewLine[];
  deductions: PayPreviewLine[];
  gross: number;
  totalDeductions: number;
  net: number;
}

export function payPreview(basic: number, components: readonly SalaryComponent[]): PayPreview {
  const active = [...components].filter((c) => c.status === 'Active').sort(compareComponents);
  const totals = componentTotals(basic, active);
  const line = (component: SalaryComponent) => ({
    component,
    amount: totals.amounts.get(component.id) ?? 0,
  });
  return {
    basic,
    earnings: active.filter((c) => c.type === 'Earning').map(line),
    deductions: active.filter((c) => c.type === 'Deduction').map(line),
    gross: totals.gross,
    totalDeductions: totals.totalDeductions,
    net: totals.net,
  };
}

/** Chip text: "10% of basic", "Fixed 50,000" or "5% of gross" (no currency, to stay short). */
export function chipText(component: Pick<SalaryComponent, 'calculation' | 'value'>): string {
  return component.calculation === 'Fixed'
    ? `Fixed ${valueText(component, '').trim()}`
    : `${valueText(component, '')} ${methodLabel(component.calculation).replace('% ', '')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "12 Sep 2026" in the browser's time zone; empty for a missing or invalid time. */
export function changedOnText(iso: string | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  // Month names are spelled out here: browsers disagree on "Sep" and "Sept".
  return Number.isNaN(date.getTime())
    ? ''
    : `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "48 employees", "1 employee". */
export function employeesText(count: number): string {
  return `${count} employee${count === 1 ? '' : 's'}`;
}

/** Structures by status filter and code / name search. */
export function matchesStructure(
  structure: SalaryStructure,
  status: 'all' | 'Active' | 'Inactive',
  term: string,
): boolean {
  const t = term.trim().toLowerCase();
  return (
    (status === 'all' || structure.status === status) &&
    (!t || structure.code.toLowerCase().includes(t) || structure.name.toLowerCase().includes(t))
  );
}

/**
 * The components newly added to a structure that already have pay items (`payItemCounts`: pay item
 * count by component id). Such a component is meant to be paid only as pay items, with the amount of
 * each item; in a structure its own value (often a placeholder of 1) is paid every month to everyone
 * on the structure as well. Components the structure already had are not reported again.
 */
export function addedPayItemComponents<T extends { id: number }>(
  chosen: readonly T[],
  original: readonly number[],
  payItemCounts: ReadonlyMap<number, number>,
): T[] {
  return chosen.filter((c) => !original.includes(c.id) && (payItemCounts.get(c.id) ?? 0) > 0);
}
