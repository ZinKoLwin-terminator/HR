import { SalaryComponent } from '../../../core/models/payroll.models';
import {
  addedPayItemComponents,
  changedOnText,
  chipText,
  componentsOf,
  matchesStructure,
  payPreview,
} from './salary-structure-utils';

const c = (
  id: number,
  type: SalaryComponent['type'],
  calculation: SalaryComponent['calculation'],
  value: number,
  status: SalaryComponent['status'] = 'Active',
): SalaryComponent => ({
  id,
  code: `C${id}`,
  name: `Component ${id}`,
  type,
  calculation,
  value,
  description: '',
  status,
});

const housing = c(1, 'Earning', 'PercentOfBasic', 10);
const transport = c(2, 'Earning', 'Fixed', 50_000);
const meal = c(3, 'Earning', 'Fixed', 30_000);
const tax = c(6, 'Deduction', 'PercentOfGross', 5);
const social = c(7, 'Deduction', 'PercentOfGross', 2);
const pension = c(8, 'Deduction', 'PercentOfBasic', 3, 'Inactive');

describe('salary structure utils', () => {
  it('works out the staff example of the design: net 1,097,400 on a basic of 1,000,000', () => {
    const p = payPreview(1_000_000, [tax, housing, social, transport, meal]);

    expect(p.earnings.map((l) => [l.component.id, l.amount])).toEqual([
      [1, 100_000],
      [2, 50_000],
      [3, 30_000],
    ]);
    expect(p.gross).toBe(1_180_000);
    expect(p.deductions.map((l) => l.amount)).toEqual([59_000, 23_600]);
    expect(p.totalDeductions).toBe(82_600);
    expect(p.net).toBe(1_097_400);
  });

  it('skips inactive components, as the payroll run does', () => {
    const p = payPreview(1_000_000, [housing, pension]);

    expect(p.deductions).toEqual([]);
    expect(p.net).toBe(1_100_000);
  });

  it('gives an empty breakdown with no components', () => {
    const p = payPreview(500_000, []);

    expect([p.gross, p.totalDeductions, p.net]).toEqual([500_000, 0, 500_000]);
  });

  it('writes short chips', () => {
    expect(chipText(housing)).toBe('10% of basic');
    expect(chipText(transport)).toBe('Fixed 50,000');
    expect(chipText(tax)).toBe('5% of gross');
  });

  it('keeps the structure order and skips unknown component ids', () => {
    const byId = new Map([housing, tax].map((x) => [x.id, x]));

    expect(componentsOf({ componentIds: [6, 99, 1] }, byId).map((x) => x.id)).toEqual([6, 1]);
  });

  it('filters by status and searches code and name', () => {
    const s = {
      id: 1,
      code: 'EXEC',
      name: 'Executive structure',
      description: '',
      componentIds: [],
      status: 'Active' as const,
    };

    expect(matchesStructure(s, 'all', 'exe')).toBe(true);
    expect(matchesStructure(s, 'Inactive', '')).toBe(false);
    expect(matchesStructure(s, 'Active', 'staff')).toBe(false);
  });

  it('formats the last change date and ignores a missing one', () => {
    expect(changedOnText('2026-09-12T03:30:00Z')).toBe('12 Sep 2026');
    expect(changedOnText(undefined)).toBe('');
    expect(changedOnText('not a date')).toBe('');
  });
});

describe('addedPayItemComponents', () => {
  const counts = new Map([
    [5, 85],
    [7, 174],
  ]);

  it('reports newly added components that already have pay items', () => {
    const chosen = [{ id: 1 }, { id: 5 }, { id: 7 }];
    expect(addedPayItemComponents(chosen, [1], counts).map((c) => c.id)).toEqual([5, 7]);
  });

  it('does not report a component the structure already had', () => {
    expect(addedPayItemComponents([{ id: 5 }], [5], counts)).toEqual([]);
  });

  it('does not report a component without pay items', () => {
    expect(addedPayItemComponents([{ id: 3 }], [], counts)).toEqual([]);
  });
});
