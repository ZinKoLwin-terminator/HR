import { OvertimeRecord } from '../models/attendance.models';
import { Employee } from '../models/employee.models';
import { LeaveApplication } from '../models/leave.models';
import { PayrollRun, PayrollRunStatus, Payslip, SalaryAssignment } from '../models/payroll.models';
import { diffInDays, endOfMonth } from '../../shared/utilities/date.util';
import { salaryParts } from './salary-timeline';

/**
 * Screen rules for payroll periods: comparisons, review flags, the checks shown before processing
 * and the pre-processing estimate. SAMPLE DATA ONLY; nothing here is a statutory calculation.
 */

/** Overtime above this many minutes in a month is flagged for a look (10 hours). */
export const HIGH_OVERTIME_MINUTES = 600;

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Change from `previous` to `current` in percent, one decimal; null without a base to compare. */
export function changePercent(current: number, previous: number | null | undefined): number | null {
  return previous ? round1(((current - previous) / previous) * 100) : null;
}

/** The latest processed (not draft) period that starts before `run`. */
export function previousProcessedRun(
  run: PayrollRun,
  runs: readonly PayrollRun[],
): PayrollRun | undefined {
  return runs
    .filter((r) => r.startDate < run.startDate && r.status !== 'Draft')
    .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
}

/**
 * The period that needs attention: the earliest one not yet paid (periods are finished in order),
 * otherwise the latest one. Null when there are none.
 */
export function currentRun(runs: readonly PayrollRun[]): PayrollRun | null {
  const open = runs
    .filter((r) => r.status !== 'Paid')
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (open.length) return open[0];
  return [...runs].sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ?? null;
}

// ---- Month picker ----------------------------------------------------------------------

export type MonthState = 'available' | 'taken' | 'future';

export interface MonthTile {
  month: number;
  label: string;
  state: MonthState;
  /** "Available", "Not open yet" or the status of the period that already exists. */
  note: string;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const STATUS_NOTE: Record<PayrollRunStatus, string> = {
  Draft: 'Draft',
  'Pending Approval': 'Pending',
  Approved: 'Approved',
  Paid: 'Paid',
};

/** One tile per month of `year`: a month can have one period, and none after the current month. */
export function monthTiles(year: number, runs: readonly PayrollRun[], today: string): MonthTile[] {
  const thisMonth = today.slice(0, 7);
  return SHORT_MONTHS.map((label, i) => {
    const month = i + 1;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const run = runs.find((r) => r.year === year && r.month === month);
    if (run) return { month, label, state: 'taken', note: STATUS_NOTE[run.status] };
    if (key > thisMonth) return { month, label, state: 'future', note: 'Not open yet' };
    return { month, label, state: 'available', note: 'Available' };
  });
}

export function monthStart(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

/** "March 2026" */
export function monthName(year: number, month: number): string {
  return new Date(`${monthStart(year, month)}T00:00:00`).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

// ---- Payslip flags ---------------------------------------------------------------------

export type PayslipFlag = 'prorated' | 'highOvertime' | 'unpaidLeave' | 'cash' | 'firstPayroll';

export const PAYSLIP_FLAGS: readonly {
  key: PayslipFlag;
  label: string;
  hint: string;
  tone: 'info' | 'warning' | 'danger' | 'violet';
}[] = [
  {
    key: 'prorated',
    label: 'Prorated new joiners',
    hint: 'Paid for part of the month',
    tone: 'info',
  },
  { key: 'highOvertime', label: 'High overtime', hint: 'More than 10 hours', tone: 'warning' },
  {
    key: 'unpaidLeave',
    label: 'Unpaid leave deducted',
    hint: 'From approved leave',
    tone: 'danger',
  },
  {
    key: 'cash',
    label: 'Paid in cash',
    hint: 'Cash method, or no usable bank account',
    tone: 'info',
  },
  { key: 'firstPayroll', label: 'First payroll', hint: 'Missed an earlier run', tone: 'violet' },
];

export function hasBankAccount(p: Payslip): boolean {
  return !!p.bankName?.trim() && /\d/.test(p.accountMasked ?? '');
}

/** A Cash payslip: marked Cash, or (older data) without a bank account to pay into. */
export function isCashPayslip(p: Payslip): boolean {
  return p.paymentMethod === 'Cash' || !hasBankAccount(p);
}

export interface PaidDays {
  paid: number;
  of: number;
  /** A part month: fewer days paid than the month (or the proration rule's fixed month) has. */
  prorated: boolean;
}

/**
 * The days a payslip's basic was paid for, as it was prorated: "4 of 30" on a 30-day fixed month
 * for someone employed 5 of 31 calendar days. Older payslips without them give the days employed.
 */
export function payslipPaidDays(p: Payslip): PaidDays {
  const paid = p.paidDays ?? p.daysEmployed;
  const of = p.paidDaysOf ?? p.periodDays;
  return { paid, of, prorated: paid < of };
}

export interface PaymentTotals {
  count: number;
  net: number;
}

/** Count and net pay by payment method. The run totals stay the totals of every payslip. */
export function paymentSummary(payslips: readonly Payslip[]): {
  bank: PaymentTotals;
  cash: PaymentTotals;
} {
  const bank: PaymentTotals = { count: 0, net: 0 };
  const cash: PaymentTotals = { count: 0, net: 0 };
  for (const p of payslips) {
    const into = isCashPayslip(p) ? cash : bank;
    into.count++;
    into.net = Math.round((into.net + p.netSalary) * 100) / 100;
  }
  return { bank, cash };
}

/**
 * Rows of the sample bank transfer file (header first): Bank payslips only, masked accounts only,
 * so it can never be sent to a bank. Cash payslips are left out: they are paid in cash.
 */
export function bankTransferRows(payslips: readonly Payslip[], payDate: string): string[][] {
  return [
    ['Employee code', 'Employee', 'Bank', 'Account (masked)', 'Net pay', 'Pay date'],
    ...payslips
      .filter((p) => !isCashPayslip(p))
      .map((p) => [
        p.employeeCode,
        p.employeeName,
        p.bankName ?? '',
        p.accountMasked ?? '',
        p.netSalary.toFixed(2),
        payDate,
      ]),
  ];
}

/**
 * Why a payslip deserves a look. `previous` holds the employee ids paid in the previous processed
 * period, or null when there is none (then nobody is a missed "first payroll").
 * `previousEnd` is the last day of that period.
 */
export function payslipFlags(
  p: Payslip,
  previous: ReadonlySet<number> | null,
  previousEnd: string | null,
): PayslipFlag[] {
  const flags: PayslipFlag[] = [];
  const prorated = p.daysEmployed < p.periodDays;
  if (prorated) flags.push('prorated');
  if (p.overtimeMinutes > HIGH_OVERTIME_MINUTES) flags.push('highOvertime');
  if (p.unpaidLeaveDays > 0) flags.push('unpaidLeave');
  if (isCashPayslip(p)) flags.push('cash');
  // Employed for the whole month but not paid last time: they missed an earlier run.
  if (previous && previousEnd && !prorated && !previous.has(p.employeeId)) {
    flags.push('firstPayroll');
  }
  return flags;
}

// ---- Before processing -----------------------------------------------------------------

export type CheckTone = 'ok' | 'warn';

export interface ReadinessCheck {
  key: 'attendance' | 'overtime' | 'leave' | 'salary' | 'changes';
  tone: CheckTone;
  /** Short label for the period card. */
  short: string;
  title: string;
  detail: string;
  /** In-app link to fix a warning. */
  action?: { label: string; link: string };
}

/** What the checks are read from. A null source could not be read (no permission) and is skipped. */
export interface ReadinessSources {
  today: string;
  employees: readonly Employee[] | null;
  assignments: readonly SalaryAssignment[] | null;
  overtime: readonly OvertimeRecord[] | null;
  leave: readonly LeaveApplication[] | null;
}

/** People still employed at some point in the period. */
export function employedIn(
  run: Pick<PayrollRun, 'startDate' | 'endDate'>,
  employees: readonly Employee[],
) {
  return employees.filter(
    (e) => e.joiningDate <= run.endDate && (!e.exitDate || e.exitDate >= run.startDate),
  );
}

/** The salary in force for an employee at `date`. */
export function salaryAt(
  employeeId: number,
  date: string,
  assignments: readonly SalaryAssignment[],
): SalaryAssignment | undefined {
  return assignments
    .filter((a) => a.employeeId === employeeId && a.effectiveFrom <= date)
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function dayRange(run: Pick<PayrollRun, 'startDate' | 'endDate'>): string {
  const month = new Date(`${run.startDate}T00:00:00`).toLocaleString('en-US', { month: 'short' });
  return `1–${Number(run.endDate.slice(8))} ${month}`;
}

/** Names of employees in the period who have no salary, sorted. Null without the data. */
export function withoutSalary(
  run: Pick<PayrollRun, 'startDate' | 'endDate'>,
  employees: readonly Employee[] | null,
  assignments: readonly SalaryAssignment[] | null,
): Employee[] | null {
  if (!employees?.length || !assignments) return null;
  return employedIn(run, employees)
    .filter((e) => !salaryAt(e.id, run.endDate, assignments))
    .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
}

/** The checks shown before a period is processed. Warnings never block processing. */
export function readinessChecks(run: PayrollRun, s: ReadinessSources): ReadinessCheck[] {
  const checks: ReadinessCheck[] = [];
  const range = dayRange(run);

  const ended = run.endDate < s.today;
  checks.push(
    ended
      ? {
          key: 'attendance',
          tone: 'ok',
          short: 'Attendance closed',
          title: `Attendance closed for ${range}`,
          detail: 'The whole period is in the past.',
        }
      : {
          key: 'attendance',
          tone: 'warn',
          short: 'Attendance still open',
          title: `Attendance runs until ${Number(run.endDate.slice(8))} ${range.split(' ')[1]}`,
          detail: `${plural(diffInDays(s.today, run.endDate), 'day')} left. Later records are not in this run.`,
        },
  );

  if (s.overtime) {
    const pending = s.overtime.filter(
      (o) => o.status === 'Pending' && o.date >= run.startDate && o.date <= run.endDate,
    ).length;
    checks.push(
      pending
        ? {
            key: 'overtime',
            tone: 'warn',
            short: `${plural(pending, 'overtime request')} pending`,
            title: `${plural(pending, 'overtime request')} still pending`,
            detail: 'They’re left out unless approved before you process.',
            action: { label: 'Review overtime', link: '/attendance/overtime' },
          }
        : {
            key: 'overtime',
            tone: 'ok',
            short: 'Overtime decided',
            title: 'Overtime decided',
            detail: 'Approved overtime will be paid.',
          },
    );
  }

  if (s.leave) {
    const waiting = s.leave.filter(
      (l) =>
        l.status === 'Submitted' &&
        !!l.startDate &&
        !!l.endDate &&
        l.startDate <= run.endDate &&
        l.endDate >= run.startDate,
    ).length;
    checks.push(
      waiting
        ? {
            key: 'leave',
            tone: 'warn',
            short: `${plural(waiting, 'leave request')} waiting`,
            title: `${plural(waiting, 'leave request')} waiting for a decision`,
            detail: 'Unpaid leave is deducted only once approved.',
            action: { label: 'Review leave', link: '/leave/approvals' },
          }
        : {
            key: 'leave',
            tone: 'ok',
            short: 'Leave approvals done',
            title: 'Leave approvals done',
            detail: 'Approved unpaid leave will be deducted.',
          },
    );
  }

  const missing = withoutSalary(run, s.employees, s.assignments);
  if (missing) {
    const names = missing.slice(0, 2).map((e) => `${e.firstName} ${e.lastName}`);
    const more = missing.length > 2 ? ` and ${missing.length - 2} more` : '';
    checks.push(
      missing.length
        ? {
            key: 'salary',
            tone: 'warn',
            short: `${plural(missing.length, 'employee')} without a salary`,
            title: `${plural(missing.length, 'employee')} ${missing.length === 1 ? 'has' : 'have'} no salary`,
            detail: `${names.join(' and ')}${more} won’t get a payslip.`,
            action: { label: 'Assign salaries', link: '/payroll/employee-salaries' },
          }
        : {
            key: 'salary',
            tone: 'ok',
            short: 'Everyone has a salary',
            title: 'Everyone has a salary',
            detail: 'Every employee in the period gets a payslip.',
          },
    );
  }

  if (s.employees?.length && s.assignments) {
    const people = employedIn(run, s.employees);
    const ids = new Set(people.map((e) => e.id));
    const joiners = people.filter((e) => e.joiningDate > run.startDate).length;
    const leavers = people.filter((e) => e.exitDate && e.exitDate < run.endDate).length;
    const split = people.filter(
      (e) =>
        salaryParts(
          s.assignments!.filter((a) => a.employeeId === e.id),
          run,
          e,
        ).length > 1,
    ).length;
    const later = s.assignments.filter(
      (a) => ids.has(a.employeeId) && a.effectiveFrom > run.endDate,
    ).length;
    const parts = [
      joiners ? `${plural(joiners, 'new joiner')} will be prorated` : '',
      leavers ? `${plural(leavers, 'leaver')} will be prorated` : '',
      split ? `${plural(split, 'salary change')} in the month will be split by days` : '',
      later ? `${plural(later, 'later change')} ${later === 1 ? 'is' : 'are'} ignored` : '',
    ].filter(Boolean);
    checks.push({
      key: 'changes',
      tone: 'ok',
      short: 'Salary changes up to date',
      title: 'Salary changes',
      detail: parts.length ? parts.join(' · ') : 'Every salary applies to the whole month.',
    });
  }
  return checks;
}

// ---- Estimate --------------------------------------------------------------------------

export interface PayrollEstimate {
  payslips: number;
  basic: number;
  /** Null when no earlier period gives the ratios. */
  gross: number | null;
  deductions: number | null;
  net: number | null;
}

/**
 * A rough figure before processing: basic salaries (prorated for part months, a salary changed in the
 * month by its own days), scaled by
 * the gross/basic and deduction/gross ratios of the previous processed period. Overtime and
 * unpaid leave are only reflected through those ratios.
 */
export function estimatePayroll(
  run: Pick<PayrollRun, 'startDate' | 'endDate'>,
  employees: readonly Employee[],
  assignments: readonly SalaryAssignment[],
  previous: PayrollRun | undefined,
): PayrollEstimate {
  const end = endOfMonth(run.startDate);
  const days = diffInDays(run.startDate, end) + 1;
  let payslips = 0;
  let basic = 0;
  for (const e of employedIn(run, employees)) {
    if (!salaryAt(e.id, run.endDate, assignments)) continue;
    const from = e.joiningDate > run.startDate ? e.joiningDate : run.startDate;
    const to = e.exitDate && e.exitDate < run.endDate ? e.exitDate : run.endDate;
    payslips++;
    const own = assignments.filter((a) => a.employeeId === e.id);
    for (const part of salaryParts(own, run, e)) {
      const worked =
        diffInDays(part.from > from ? part.from : from, part.to < to ? part.to : to) + 1;
      basic += (part.basicSalary * Math.min(days, worked)) / days;
    }
  }
  basic = Math.round(basic);
  if (!previous?.totalBasic || !previous.totalGross) {
    return { payslips, basic, gross: null, deductions: null, net: null };
  }
  const gross = Math.round(basic * (previous.totalGross / previous.totalBasic));
  const deductions = Math.round(gross * (previous.totalDeductions / previous.totalGross));
  return { payslips, basic, gross, deductions, net: gross - deductions };
}
