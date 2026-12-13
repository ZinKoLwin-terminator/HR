import { PayItemSource } from '../../core/models/payroll.models';
import { startOfMonth, todayIso } from '../../shared/utilities/date.util';
import { MOCK_EMPLOYEES } from '../employees/employees.mock';
import { MOCK_SALARY_ASSIGNMENTS, MOCK_SALARY_COMPONENTS } from './salary-setup.mock';

/** A pay item as the mock keeps it: the component type and the lock are worked out when read. */
export interface StoredPayItem {
  id: number;
  employeeId: number;
  year: number;
  month: number;
  componentId: number;
  amount: number;
  note: string;
  /** Missing on items saved in the browser before the generator existed: Manual. */
  source?: PayItemSource;
  countedDays?: number | null;
}

const componentId = (code: string) => MOCK_SALARY_COMPONENTS.find((c) => c.code === code)!.id;

/** A few current employees with a salary (from the 10th on, so not the demo users' own records). */
function sampleEmployees(): number[] {
  const month = startOfMonth(todayIso());
  const paid = new Set(MOCK_SALARY_ASSIGNMENTS.map((a) => a.employeeId));
  return MOCK_EMPLOYEES.filter(
    (e) =>
      e.id >= 10 &&
      e.employmentStatus === 'Active' &&
      e.joiningDate < month &&
      !e.exitDate &&
      paid.has(e.id),
  )
    .slice(0, 3)
    .map((e) => e.id);
}

function build(): StoredPayItem[] {
  const today = todayIso();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const [first, second, third] = sampleEmployees();
  const plus = componentId('DIFF-PLUS');
  const minus = componentId('DIFF-MINUS');
  const rows: Omit<StoredPayItem, 'id' | 'year' | 'month'>[] = [
    { employeeId: first, componentId: plus, amount: 25000, note: 'Sample: last month underpaid' },
    { employeeId: second, componentId: minus, amount: 12000, note: 'Sample: advance repaid' },
    { employeeId: third, componentId: plus, amount: 8000, note: '' },
    { employeeId: third, componentId: minus, amount: 3000, note: 'Sample: uniform' },
  ];
  return rows
    .filter((r) => r.employeeId !== undefined)
    .map((r, i) => ({
      id: i + 1,
      year,
      month,
      ...r,
      source: 'Manual' as const,
      countedDays: null,
    }));
}

/** SAMPLE DATA — fictional pay items in the current (draft) month. */
export const MOCK_PAY_ITEMS: StoredPayItem[] = build();
