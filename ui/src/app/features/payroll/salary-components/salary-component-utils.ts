import {
  CalculationMethod,
  ComponentType,
  SalaryComponent,
} from '../../../core/models/payroll.models';

/**
 * Monthly basic salaries the screen works examples out on. Sample figures, chosen to span the job
 * grade bands; not anyone's salary.
 */
export const SAMPLE_BASICS: readonly number[] = [500_000, 1_000_000, 3_000_000, 8_000_000];

/** The basics the details dialog shows an example for. */
export const DETAIL_BASICS: readonly number[] = SAMPLE_BASICS.slice(0, 3);

export interface ChoiceOption<T> {
  value: T;
  label: string;
  hint: string;
}

export const TYPE_CHOICES: readonly ChoiceOption<ComponentType>[] = [
  { value: 'Earning', label: 'Earning', hint: 'Added to pay' },
  { value: 'Deduction', label: 'Deduction', hint: 'Taken from pay' },
];

export const CALCULATION_CHOICES: readonly ChoiceOption<CalculationMethod>[] = [
  { value: 'Fixed', label: 'Fixed amount', hint: 'Same every month' },
  { value: 'PercentOfBasic', label: '% of basic', hint: 'Grows with basic salary' },
  { value: 'PercentOfGross', label: '% of gross', hint: 'Basic plus earnings' },
];

/** Short chip text for a calculation method. */
export function methodLabel(method: CalculationMethod): string {
  return method === 'Fixed' ? 'Fixed' : method === 'PercentOfBasic' ? '% of basic' : '% of gross';
}

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** "1,234,500" (up to two decimals, no currency). */
export function amountText(value: number): string {
  return NUMBER.format(value);
}

/** "MMK 50,000". */
export function moneyText(value: number, currency: string): string {
  return `${currency} ${amountText(value)}`;
}

/** "+ 50,000" for an earning, "– 47,750" for a deduction. */
export function signedText(type: ComponentType, value: string): string {
  return `${type === 'Earning' ? '+' : '–'} ${value}`;
}

/** The calculation as a value: "MMK 50,000" for a fixed amount, otherwise "10%". */
export function valueText(
  component: Pick<SalaryComponent, 'calculation' | 'value'>,
  currency: string,
): string {
  return component.calculation === 'Fixed'
    ? moneyText(component.value, currency)
    : `${amountText(component.value)}%`;
}

/** Whether the calculation depends on gross pay (only a deduction can). */
export function usesGross(component: Pick<SalaryComponent, 'type' | 'calculation'>): boolean {
  return component.type === 'Deduction' && component.calculation === 'PercentOfGross';
}

/** "Basic 500,000" or, for a % of gross deduction, "Basic 500,000 (gross 955,000)". */
export function basisText(
  component: Pick<SalaryComponent, 'type' | 'calculation'>,
  basic: number,
  gross: number,
): string {
  const base = `Basic ${amountText(basic)}`;
  return usesGross(component) ? `${base} (gross ${amountText(gross)})` : base;
}

/** Earnings first, then deductions; in the order they were set up within each. */
export function compareComponents(a: SalaryComponent, b: SalaryComponent): number {
  if (a.type !== b.type) {
    return a.type === 'Earning' ? -1 : 1;
  }
  return a.id - b.id;
}

/**
 * The components a salary can get from its structure (`usage`: structure names by component id).
 * One in no structure is paid only as a pay item, with the amount of each item, so its own value
 * never counts. While usage is unknown (null) every component counts.
 */
export function structureComponents<T extends { id: number }>(
  components: readonly T[],
  usage: ReadonlyMap<number, readonly string[]> | null,
): T[] {
  return usage ? components.filter((c) => (usage.get(c.id)?.length ?? 0) > 0) : [...components];
}
