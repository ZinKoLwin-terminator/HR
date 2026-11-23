import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import {
  PayrollRun,
  PayrollRunStatus,
  Payslip,
  PayslipFilter,
} from '../../../core/models/payroll.models';
import { PayslipDataService } from '../../../core/services/data/payroll-data.services';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Every payslip matching the filter, read in pages (the API serves at most 200 per page), in employee-code order. */
export function readAllPayslips(
  api: PayslipDataService,
  filters: Partial<PayslipFilter>,
): Observable<Payslip[]> {
  const pageSize = 200;
  const read = (pageIndex: number) =>
    api.query({
      pageIndex,
      pageSize,
      filters,
      sort: { active: 'employeeCode', direction: 'asc' },
    });
  return read(0).pipe(
    expand((page) =>
      (page.pageIndex + 1) * page.pageSize < page.total ? read(page.pageIndex + 1) : EMPTY,
    ),
    reduce((all, page) => [...all, ...page.items], [] as Payslip[]),
    map((all) => [...all].sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))),
  );
}

/**
 * Whether the employee can see, and has opened, a payslip. "My payslips" (web and app) serves
 * Approved and Paid runs only; a Pending Approval run can still change. `viewed` is null when the
 * views could not be read: then a released payslip is only "Released".
 */
export type PayslipAccess =
  'Not released' | 'Released' | 'Released, not opened' | 'Viewed by employee';

export function payslipAccess(
  status: PayrollRunStatus,
  viewed: boolean | null = null,
): PayslipAccess {
  if (status !== 'Approved' && status !== 'Paid') return 'Not released';
  if (viewed === null) return 'Released';
  return viewed ? 'Viewed by employee' : 'Released, not opened';
}

/** "Nov 2026". */
export function shortPeriod(run: Pick<PayrollRun, 'year' | 'month'>): string {
  return `${MONTHS[run.month - 1]} ${run.year}`;
}

/** "Nov". */
export function shortMonth(run: Pick<PayrollRun, 'month'>): string {
  return MONTHS[run.month - 1];
}

/** "30 Nov" from an ISO date or date-time. */
export function dayMonthShort(iso: string | null | undefined): string {
  if (!iso) return '';
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return m && d ? `${d} ${MONTHS[m - 1]}` : '';
}

/** Status line of a period card: "Pending approval", "Approved · pay 30 Nov", "Paid 31 Oct". */
export function periodStatusText(run: PayrollRun): string {
  switch (run.status) {
    case 'Pending Approval':
      return 'Pending approval';
    case 'Approved':
      return `Approved · pay ${dayMonthShort(run.payDate)}`;
    case 'Paid':
      return `Paid ${dayMonthShort(run.paidOn ?? run.payDate)}`;
    default:
      return run.status;
  }
}

/** True when any amount on the payslip has a fractional part, so the sheet must show decimals to add up. */
export function hasFractions(p: Payslip): boolean {
  const amounts = [
    p.basicSalary,
    p.grossSalary,
    p.totalDeductions,
    p.netSalary,
    ...p.earnings.map((l) => l.amount),
    ...p.deductions.map((l) => l.amount),
  ];
  return amounts.some((a) => Math.round(a * 100) % 100 !== 0);
}

// ---- Amount in words ---------------------------------------------------------------------

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion'];

function belowThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) parts.push(`${ONES[hundreds]} hundred`);
  if (rest >= 20)
    parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ''));
  else if (rest) parts.push(ONES[rest]);
  return parts.join(' ');
}

/** 8948617 → "eight million nine hundred forty-eight thousand six hundred seventeen". */
export function numberInWords(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return 'zero';
  const groups: string[] = [];
  for (let scale = 0; n > 0 && scale < SCALES.length; scale++) {
    const group = n % 1000;
    if (group) groups.unshift(belowThousand(group) + (SCALES[scale] ? ` ${SCALES[scale]}` : ''));
    n = Math.floor(n / 1000);
  }
  return groups.join(' ');
}

const CURRENCY_WORDS: Record<string, [major: string, majorPlural: string, minor: string]> = {
  MMK: ['kyat', 'kyats', 'pyas'],
  USD: ['dollar', 'dollars', 'cents'],
  SGD: ['dollar', 'dollars', 'cents'],
  THB: ['baht', 'baht', 'satang'],
};

/** 8948617 → "Eight million … seventeen kyats"; fractions as "… and twenty-nine pyas". */
export function amountInWords(value: number, currencyCode: string): string {
  const cents = Math.round(Math.abs(value) * 100);
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  const [major, majorPlural, minor] = CURRENCY_WORDS[currencyCode] ?? [
    currencyCode,
    currencyCode,
    'hundredths',
  ];
  let text = `${numberInWords(whole)} ${whole === 1 ? major : majorPlural}`;
  if (fraction) text += ` and ${numberInWords(fraction)} ${minor}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---- History: year to date and trend -----------------------------------------------------

const periodIndex = (run: Pick<PayrollRun, 'year' | 'month'>) => run.year * 12 + run.month - 1;

export interface YearToDate {
  gross: number;
  net: number;
  totalDeductions: number;
  /** Deductions by line, in the order of the current payslip. */
  deductions: { code: string; name: string; amount: number }[];
  /** Payslips counted, the current one included. */
  count: number;
  /** "Apr 2026": first month of the fiscal year. */
  since: string;
}

/**
 * Totals of the employee's payslips from the start of the fiscal year (general settings) up to and
 * including the current period. Payslips whose run is unknown are left out.
 */
export function yearToDate(
  current: Payslip,
  history: readonly Payslip[],
  runs: ReadonlyMap<number, PayrollRun>,
  fiscalStartMonth: number,
): YearToDate | null {
  const run = runs.get(current.runId);
  if (!run) return null;
  const startYear = run.month >= fiscalStartMonth ? run.year : run.year - 1;
  const from = startYear * 12 + fiscalStartMonth - 1;
  const to = periodIndex(run);
  const slips = [current, ...history.filter((p) => p.id !== current.id)].filter((p) => {
    const r = runs.get(p.runId);
    return !!r && periodIndex(r) >= from && periodIndex(r) <= to;
  });
  const byCode = new Map<string, number>();
  for (const p of slips) {
    for (const line of p.deductions)
      byCode.set(line.code, (byCode.get(line.code) ?? 0) + line.amount);
  }
  const sum = (pick: (p: Payslip) => number) => slips.reduce((t, p) => t + pick(p), 0);
  return {
    gross: sum((p) => p.grossSalary),
    net: sum((p) => p.netSalary),
    totalDeductions: sum((p) => p.totalDeductions),
    deductions: current.deductions.map((l) => ({
      code: l.code,
      name: l.name,
      amount: byCode.get(l.code) ?? 0,
    })),
    count: slips.length,
    since: shortPeriod({ year: startYear, month: fiscalStartMonth }),
  };
}

export interface HistoryEntry {
  payslip: Payslip;
  run: PayrollRun;
  label: string;
}

/** The employee's payslips with a known run, newest first. */
export function payslipHistory(
  history: readonly Payslip[],
  runs: ReadonlyMap<number, PayrollRun>,
): HistoryEntry[] {
  return history
    .flatMap((payslip) => {
      const run = runs.get(payslip.runId);
      return run ? [{ payslip, run, label: shortPeriod(run) }] : [];
    })
    .sort((a, b) => periodIndex(b.run) - periodIndex(a.run));
}

/** Up to `count` periods ending with the current one, oldest first, for the net-pay chart. */
export function netPayTrend(
  entries: readonly HistoryEntry[],
  current: Payslip,
  count = 6,
): HistoryEntry[] {
  const at = entries.findIndex((e) => e.payslip.id === current.id);
  if (at < 0) return [];
  return entries.slice(at, at + count).reverse();
}
