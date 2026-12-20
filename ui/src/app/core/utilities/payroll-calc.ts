import { LeaveApplication, LeaveType, hasDates } from '../models/leave.models';
import { PayLine, PaymentMethod, SalaryComponent } from '../models/payroll.models';
import { countWorkingDays, diffInDays } from '../../shared/utilities/date.util';
import {
  ProrationBasis,
  describeProrationBasis,
  prorateAmount,
  prorationDaysPastFixed,
  prorationPaidDays,
} from './proration';

// SAMPLE payroll rules: demonstration only, NOT real tax, social-security or labour-law calculations.

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** "•••• 4821": four bullets, a space and the last four digits; null without four trailing digits. */
export function maskAccount(accountNumber: string | null | undefined): string | null {
  const digits = (accountNumber ?? '').trim();
  return /\d{4}$/.test(digits) ? `•••• ${digits.slice(-4)}` : null;
}

export interface PayslipPayment {
  paymentMethod: PaymentMethod;
  bankName: string | null;
  accountMasked: string | null;
  /**
   * Set when the method is Bank but the payslip is paid in cash: no bank account, or a number that
   * cannot be masked. Names the employee by code only.
   */
  warning?: string;
}

/**
 * How a payslip is paid, as the API decides it from the employee's payment method:
 *
 *  - Cash: Cash, with no bank fields and no warning, even when an account is on file;
 *  - Bank with a usable account (a bank name and a number that can be masked): Bank, with the bank
 *    name and the masked account;
 *  - Bank with a number that cannot be masked: Cash, with a warning;
 *  - Bank without a bank account: Cash, with a warning.
 *
 * A missing method (records from before it existed) counts as Bank.
 */
export function payslipPayment(
  employeeCode: string,
  method: PaymentMethod | null | undefined,
  bank: { bankName?: string | null; accountNumber?: string | null } | null | undefined,
): PayslipPayment {
  const cash: PayslipPayment = { paymentMethod: 'Cash', bankName: null, accountMasked: null };
  if (method === 'Cash') return cash;
  const bankName = bank?.bankName?.trim();
  if (!bankName) {
    return {
      ...cash,
      warning: `${employeeCode}: the payment method is Bank but there is no bank account; the payslip is marked Cash.`,
    };
  }
  const accountMasked = maskAccount(bank?.accountNumber);
  return accountMasked
    ? { paymentMethod: 'Bank', bankName, accountMasked }
    : {
        ...cash,
        warning: `${employeeCode}: the bank account number is not usable; the payslip is marked Cash.`,
      };
}

/** "1 payslip is paid in cash: …", as the API notes it after processing; null when none is. */
export function cashNote(cashCount: number): string | null {
  if (cashCount === 0) return null;
  return cashCount === 1
    ? '1 payslip is paid in cash (payment method Cash, or no usable bank account).'
    : `${cashCount} payslips are paid in cash (payment method Cash, or no usable bank account).`;
}

/** "10% of basic", "2% of gross" or "Fixed 50". */
export function describeComponent(
  component: Pick<SalaryComponent, 'calculation' | 'value'>,
): string {
  switch (component.calculation) {
    case 'PercentOfBasic':
      return `${component.value}% of basic`;
    case 'PercentOfGross':
      return `${component.value}% of gross`;
    default:
      return `Fixed ${component.value}`;
  }
}

/**
 * Full-month amount of one component, by the same rules as {@link calculatePay}: a fixed amount, or a
 * percentage of basic. Only a deduction can be a percentage of gross; an earning set to "% of gross"
 * is paid on basic, as the payroll run does.
 */
export function componentAmount(
  component: Pick<SalaryComponent, 'type' | 'calculation' | 'value'>,
  basic: number,
  gross: number,
): number {
  if (component.calculation === 'Fixed') {
    return round2(component.value);
  }
  const base =
    component.type === 'Deduction' && component.calculation === 'PercentOfGross' ? gross : basic;
  return round2((base * component.value) / 100);
}

/** Full-month gross for a basic salary: basic plus every active earning. */
export function sampleGross(basic: number, components: readonly SalaryComponent[]): number {
  return round2(
    basic +
      components
        .filter((c) => c.type === 'Earning' && c.status === 'Active')
        .reduce((sum, c) => sum + componentAmount(c, basic, 0), 0),
  );
}

export interface ComponentTotals {
  gross: number;
  totalDeductions: number;
  net: number;
  /** Amount of every component (inactive ones too, for display) by id. */
  amounts: Map<number, number>;
}

/**
 * What a full month on `basic` comes to if every active component applied (no proration, overtime or
 * unpaid leave). Sample figures for the salary components screen, not a payslip.
 */
export function componentTotals(
  basic: number,
  components: readonly SalaryComponent[],
): ComponentTotals {
  const gross = sampleGross(basic, components);
  const amounts = new Map<number, number>();
  let totalDeductions = 0;
  for (const c of components) {
    const amount = componentAmount(c, basic, gross);
    amounts.set(c.id, amount);
    if (c.type === 'Deduction' && c.status === 'Active') {
      totalDeductions += amount;
    }
  }
  totalDeductions = round2(totalDeductions);
  return { gross, totalDeductions, net: round2(gross - totalDeductions), amounts };
}

export interface PayInput {
  /** Full-month basic salary. */
  basicSalary: number;
  /** Active components of the employee's structure, in display order. */
  components: readonly SalaryComponent[];
  periodStart: string;
  periodEnd: string;
  joiningDate: string;
  exitDate: string | null;
  /** Working days in the period (weekends and holidays excluded). */
  workingDays: number;
  unpaidLeaveDays: number;
  /** Overtime pay, worked out by the overtime policies (see overtime-run.ts). */
  overtimeLines: readonly PayLine[];
  /** Monthly pay items of type Earning (see {@link payItemLines}): not prorated or capped. */
  itemEarnings?: readonly PayLine[];
  /** Monthly pay items of type Deduction: not prorated or capped, after unpaid leave and absence. */
  itemDeductions?: readonly PayLine[];
  /** Absent days to deduct and the divisor of the daily rate; absent when no rule applies. */
  absence?: AbsenceDeduction | null;
  /** The fixed month a part month is prorated on (see proration.ts); absent for calendar days. */
  proration?: ProrationBasis | null;
}

/** Absent days of the period (0.5 steps) and what the full-month basic is divided by for one. */
export interface AbsenceDeduction {
  days: number;
  divisor: number;
}

/**
 * The ABS payslip line: days × full-month basic ÷ divisor, never more than the prorated basic (a
 * guard against bad attendance data). Null when there is nothing to deduct. As the API's
 * PayCalculator.AbsenceLine.
 */
export function absenceLine(
  absence: AbsenceDeduction | null | undefined,
  basicSalary: number,
  proratedBasic: number,
): PayLine | null {
  if (!absence || !(absence.days > 0) || !(absence.divisor > 0)) return null;
  const daily = basicSalary / absence.divisor;
  const amount = Math.min(
    round2((absence.days * basicSalary) / absence.divisor),
    Math.max(0, proratedBasic),
  );
  if (!(amount > 0)) return null;
  return {
    code: 'ABS',
    name: 'Absence',
    amount,
    basis: `${absence.days} day(s) × ${round2(daily)}`,
  };
}

export interface PayResult {
  basic: number;
  earnings: PayLine[];
  deductions: PayLine[];
  gross: number;
  totalDeductions: number;
  net: number;
  periodDays: number;
  daysEmployed: number;
  /** The days the basic and the Fixed components were paid for, of `paidDaysOf` (see `Payslip`). */
  paidDays: number;
  paidDaysOf: number;
}

/**
 * Sample pay calculation for one employee and period:
 *  1. Part-month employment (joiners / leavers) prorates basic and fixed components by calendar days,
 *     or on the fixed month of the proration rule (`proration`; the Fixed lines then say
 *     "26 of 30 days not employed").
 *  2. Earnings: fixed amounts, or a percentage of the (prorated) basic, then the overtime lines,
 *     then the month's pay item earnings (as entered).
 *  3. Gross = basic + earnings (so item earnings raise percent-of-gross deductions).
 *  4. Deductions: fixed amounts, a percentage of basic, or a percentage of gross, plus unpaid leave at
 *     the daily rate (full basic ÷ working days), absent days at the rule's daily rate (full basic ÷
 *     divisor, capped at the prorated basic), then the month's pay item deductions (as entered).
 *  5. Net = gross − deductions.
 * Returns `null` when the employee was not employed on any day of the period.
 */
export function calculatePay(input: PayInput): PayResult | null {
  const periodDays = diffInDays(input.periodStart, input.periodEnd) + 1;
  const from = input.joiningDate > input.periodStart ? input.joiningDate : input.periodStart;
  const to = input.exitDate && input.exitDate < input.periodEnd ? input.exitDate : input.periodEnd;
  const daysEmployed = Math.max(0, diffInDays(from, to) + 1);
  if (daysEmployed === 0) {
    return null;
  }
  const basis = input.proration ?? null;
  const pastFixed = basis
    ? prorationDaysPastFixed(
        basis.fixedDays,
        diffInDays(input.periodStart, from) + 1,
        diffInDays(input.periodStart, to) + 1,
      )
    : 0;
  const prorate = (amount: number): number =>
    prorateAmount(amount, periodDays, daysEmployed, basis, pastFixed);
  const basic = round2(prorate(input.basicSalary));
  // A part month on a fixed month says so on the Fixed lines; calendar days keep the plain basis.
  const fixedNote =
    basis && daysEmployed < periodDays
      ? `, ${describeProrationBasis(basis, periodDays, daysEmployed, pastFixed)}`
      : '';
  const describe = (c: SalaryComponent): string =>
    describeComponent(c) + (c.calculation === 'Fixed' ? fixedNote : '');

  const earnings: PayLine[] = [];
  for (const c of input.components.filter((x) => x.type === 'Earning' && x.status === 'Active')) {
    const amount = c.calculation === 'Fixed' ? prorate(c.value) : (basic * c.value) / 100;
    earnings.push({
      code: c.code,
      name: c.name,
      amount: round2(amount),
      basis: describe(c),
    });
  }
  earnings.push(...input.overtimeLines);
  earnings.push(...(input.itemEarnings ?? []));
  const gross = round2(basic + earnings.reduce((sum, l) => sum + l.amount, 0));

  const deductions: PayLine[] = [];
  for (const c of input.components.filter((x) => x.type === 'Deduction' && x.status === 'Active')) {
    const base = c.calculation === 'PercentOfGross' ? gross : basic;
    const amount = c.calculation === 'Fixed' ? prorate(c.value) : (base * c.value) / 100;
    deductions.push({
      code: c.code,
      name: c.name,
      amount: round2(amount),
      basis: describe(c),
    });
  }
  if (input.unpaidLeaveDays > 0 && input.workingDays > 0) {
    const daily = input.basicSalary / input.workingDays;
    deductions.push({
      code: 'UL',
      name: 'Unpaid leave',
      amount: round2(input.unpaidLeaveDays * daily),
      basis: `${input.unpaidLeaveDays} day(s) × ${round2(daily)}`,
    });
  }
  const absence = absenceLine(input.absence, input.basicSalary, basic);
  if (absence) deductions.push(absence);
  deductions.push(...(input.itemDeductions ?? []));
  const totalDeductions = round2(deductions.reduce((sum, l) => sum + l.amount, 0));
  return {
    basic,
    earnings,
    deductions,
    gross,
    totalDeductions,
    net: round2(gross - totalDeductions),
    periodDays,
    daysEmployed,
    paidDays: basis ? prorationPaidDays(basis, periodDays, daysEmployed, pastFixed) : daysEmployed,
    paidDaysOf: basis ? basis.fixedDays : periodDays,
  };
}

/** The basis shown on a payslip line that comes from a monthly pay item. */
export const PAY_ITEM_BASIS = 'Monthly item';

/**
 * Payslip lines of an employee's monthly pay items, split by the component's type. Code and name
 * come from the component (the item's note is never shown); the amount is used as entered.
 * Items whose component is unknown are left out.
 */
export function payItemLines(
  items: readonly { componentId: number; amount: number }[],
  componentById: (id: number) => Pick<SalaryComponent, 'code' | 'name' | 'type'> | undefined,
): { earnings: PayLine[]; deductions: PayLine[] } {
  const earnings: PayLine[] = [];
  const deductions: PayLine[] = [];
  for (const item of items) {
    const component = componentById(item.componentId);
    if (!component) continue;
    const line: PayLine = {
      code: component.code,
      name: component.name,
      amount: round2(item.amount),
      basis: PAY_ITEM_BASIS,
    };
    (component.type === 'Earning' ? earnings : deductions).push(line);
  }
  return { earnings, deductions };
}

/** Approved unpaid-leave days of one employee inside a period. */
export function collectUnpaidLeaveDays(
  employeeId: number,
  periodStart: string,
  periodEnd: string,
  leaves: readonly LeaveApplication[],
  leaveTypes: readonly LeaveType[],
  holidays: ReadonlySet<string>,
  weekendDays: readonly number[],
): number {
  const unpaidTypes = new Set(leaveTypes.filter((t) => !t.isPaid).map((t) => t.id));
  let unpaidLeaveDays = 0;
  for (const l of leaves) {
    if (
      l.employeeId !== employeeId ||
      l.status !== 'Approved' ||
      !unpaidTypes.has(l.leaveTypeId) ||
      !hasDates(l)
    )
      continue;
    const start = l.startDate > periodStart ? l.startDate : periodStart;
    const end = l.endDate < periodEnd ? l.endDate : periodEnd;
    if (start <= end) {
      unpaidLeaveDays += l.halfDay ? 0.5 : countWorkingDays(start, end, weekendDays, holidays);
    }
  }
  return unpaidLeaveDays;
}

/** Working days of a period: Monday–Friday style per the configured weekend, minus holidays. */
export function periodWorkingDays(
  periodStart: string,
  periodEnd: string,
  holidays: ReadonlySet<string>,
  weekendDays: readonly number[],
): number {
  return countWorkingDays(periodStart, periodEnd, weekendDays, holidays);
}
