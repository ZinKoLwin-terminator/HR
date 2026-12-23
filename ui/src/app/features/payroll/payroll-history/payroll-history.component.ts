import { Component, computed, effect, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { PayrollRun, Payslip } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import {
  PayrollRunDataService,
  PayslipDataService,
} from '../../../core/services/data/payroll-data.services';
import { PrintService } from '../../../core/services/print.service';
import { changePercent } from '../../../core/utilities/payroll-period';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { downloadCsv, toCsv } from '../../../shared/utilities/csv';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  amount,
  compactAmount,
  dayMonth,
  percentText,
} from '../employee-salaries/employee-salary-utils';
import { PayrollStatusComponent } from '../payroll-processing/payroll-steps.component';
import { readAllPayslips } from '../payslips/payslip-support';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Scope = 'all' | 'paid';
type View = 'chart' | 'table';

/** One processed period with the figures the page shows next to it. */
interface Period {
  run: PayrollRun;
  month: string;
  /** Net pay change against the period before it in the list; null for the first. */
  change: number | null;
  pending: boolean;
}

/** One line of "Where gross pay went". */
interface Share {
  label: string;
  amount: number;
  /** Percent of gross. */
  percent: number;
  kind: 'earning' | 'deduction';
}

/**
 * Past payroll periods: totals, gross split into net and deductions per period (select a bar for
 * its breakdown) and a table of every period. Sample figures only.
 */
@Component({
  selector: 'app-payroll-history',
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    EmptyStateComponent,
    PayrollStatusComponent,
  ],
  templateUrl: './payroll-history.component.html',
  styleUrl: './payroll-history.component.scss',
})
export class PayrollHistoryComponent {
  private readonly runsApi = inject(PayrollRunDataService);
  private readonly payslipsApi = inject(PayslipDataService);
  private readonly printer = inject(PrintService);
  private readonly settings = inject(AppSettingsService);

  protected readonly currency = this.settings.currencyCode;
  protected readonly scope = signal<Scope>('all');
  protected readonly view = signal<View>('chart');

  protected readonly resource = rxResource({ stream: () => this.runsApi.getAll() });

  /** Processed periods in scope (drafts have no figures), oldest first. */
  protected readonly periods = computed<Period[]>(() => {
    const runs = (safeValue(this.resource) ?? [])
      .filter((r) => r.status !== 'Draft' && (this.scope() === 'all' || r.status === 'Paid'))
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    return runs.map((run, i) => ({
      run,
      month: MONTHS[run.month - 1] ?? run.periodName.slice(0, 3),
      change: i ? changePercent(run.totalNet, runs[i - 1].totalNet) : null,
      pending: run.status === 'Pending Approval',
    }));
  });
  /** Newest first, for the table. */
  protected readonly newestFirst = computed(() => [...this.periods()].reverse());

  protected readonly totals = computed(() => {
    const periods = this.periods();
    const runs = periods.map((p) => p.run);
    const sum = (pick: (r: PayrollRun) => number) => runs.reduce((s, r) => s + pick(r), 0);
    const gross = sum((r) => r.totalGross);
    const net = sum((r) => r.totalNet);
    const payslips = sum((r) => r.employeeCount);
    const count = (status: PayrollRun['status']) => runs.filter((r) => r.status === status).length;
    const parts = [
      [count('Paid'), 'paid'],
      [count('Approved'), 'approved'],
      [count('Pending Approval'), 'pending approval'],
    ]
      .filter(([n]) => n)
      .map(([n, label]) => `${n} ${label}`);
    const first = runs[0];
    const last = runs.at(-1);
    const headDiff = first && last ? last.employeeCount - first.employeeCount : 0;
    return {
      periods: runs.length,
      gross,
      net,
      deductions: sum((r) => r.totalDeductions),
      payslips,
      statusText: parts.join(', '),
      averageNet: runs.length ? net / runs.length : 0,
      perPayslip: payslips ? net / payslips : 0,
      deductionShare: gross ? (sum((r) => r.totalDeductions) / gross) * 100 : 0,
      headFrom: first?.employeeCount ?? 0,
      headTo: last?.employeeCount ?? 0,
      headText:
        first && last && first !== last
          ? headDiff === 0
            ? `No change since ${MONTHS[first.month - 1]}`
            : `${headDiff > 0 ? '+' : '−'}${Math.abs(headDiff)} since ${MONTHS[first.month - 1]}`
          : 'One period',
    };
  });

  // ---- Chart -----------------------------------------------------------------------------

  /** A rounded top for the money axis and its gridlines (four lines including zero). */
  protected readonly axis = computed(() => {
    const max = Math.max(0, ...this.periods().map((p) => p.run.totalGross));
    const step = niceStep(max / 3);
    const top = step * Math.max(1, Math.ceil(max / step));
    const ticks: number[] = [];
    for (let v = top; v >= 0; v -= step) ticks.push(v);
    return { top, ticks };
  });

  protected barHeight(value: number): number {
    const top = this.axis().top;
    return top ? (value / top) * 100 : 0;
  }

  protected barLabel(p: Period): string {
    const r = p.run;
    const change = p.change === null ? '' : `, net ${percentText(p.change)} on the period before`;
    return `${r.periodName}${p.pending ? ' (pending approval)' : ''}: gross ${amount(r.totalGross)}, deductions ${amount(r.totalDeductions)}, net ${amount(r.totalNet)}${change}`;
  }

  // ---- Selected period -------------------------------------------------------------------

  private readonly selectedId = signal<number | null>(null);
  /** The chosen period, or the latest one when none is chosen (or it left the list). */
  protected readonly selected = computed(() => {
    const periods = this.periods();
    return periods.find((p) => p.run.id === this.selectedId()) ?? periods.at(-1) ?? null;
  });

  protected select(p: Period): void {
    this.selectedId.set(p.run.id);
  }

  private readonly payslips = rxResource({
    params: () => this.selected()?.run.id,
    stream: ({ params }) => readAllPayslips(this.payslipsApi, { runId: params }),
  });
  protected readonly loadingShares = computed(() => this.payslips.isLoading());
  protected readonly sharesFailed = computed(() => !!this.payslips.error());
  protected readonly refreshing = computed(
    () => this.resource.isLoading() || this.payslips.isLoading(),
  );

  /** Gross split into basic, allowances and overtime, then what was deducted from it. */
  protected readonly shares = computed<Share[]>(() => {
    const payslips = safeValue(this.payslips);
    const gross = this.selected()?.run.totalGross ?? 0;
    if (!payslips || !gross) return [];
    return breakdown(payslips).map((s) => ({ ...s, percent: (s.amount / gross) * 100 }));
  });

  constructor() {
    // Reset the chosen bar when the scope hides it (the latest period is shown instead).
    effect(() => {
      const id = this.selectedId();
      if (id !== null && !this.periods().some((p) => p.run.id === id)) this.selectedId.set(null);
    });
  }

  // ---- Actions ---------------------------------------------------------------------------

  /** The Refresh button: reads the periods and the chosen period's breakdown again. */
  protected refreshData(): void {
    this.resource.reload();
    this.payslips.reload();
  }

  protected exportCsv(): void {
    const header = [
      'Period',
      'Status',
      'Start date',
      'End date',
      'Pay date',
      'Employees',
      `Gross (${this.currency()})`,
      `Deductions (${this.currency()})`,
      `Net (${this.currency()})`,
      'Net change %',
    ];
    const rows = this.newestFirst().map((p) => [
      p.run.periodName,
      p.run.status,
      p.run.startDate,
      p.run.endDate,
      p.run.payDate,
      p.run.employeeCount,
      Math.round(p.run.totalGross),
      Math.round(p.run.totalDeductions),
      Math.round(p.run.totalNet),
      p.change ?? '',
    ]);
    const suffix = this.scope() === 'paid' ? '-paid' : '';
    downloadCsv(`payroll-history${suffix}.csv`, toCsv(header, rows));
  }

  protected print(): void {
    this.printer.print();
  }

  // ---- Template helpers ------------------------------------------------------------------

  protected money(value: number): string {
    return amount(Math.round(value));
  }

  protected compact(value: number): string {
    return compactAmount(value);
  }

  protected percent(value: number | null): string {
    return value === null ? '—' : percentText(value);
  }

  protected share(value: number): string {
    return `${value.toFixed(1)}%`;
  }

  /** "1–30 Nov". */
  protected range(run: PayrollRun): string {
    const start = Number(run.startDate.slice(8, 10));
    return `${start}–${dayMonth(run.endDate, false)}`;
  }

  protected date(iso: string): string {
    return dayMonth(iso);
  }
}

/** 1, 2, 2.5 or 5 times a power of ten, at least `raw`. */
function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10;
  return step * power;
}

/**
 * Totals a period's payslips: basic, overtime (code OT) and every other earning as allowances,
 * then each deduction by name in the order first met.
 */
function breakdown(payslips: readonly Payslip[]): Omit<Share, 'percent'>[] {
  let basic = 0;
  let allowances = 0;
  let overtime = 0;
  const deductions = new Map<string, number>();
  for (const p of payslips) {
    basic += p.basicSalary;
    for (const line of p.earnings) {
      if (line.code === 'OT') overtime += line.amount;
      else allowances += line.amount;
    }
    for (const line of p.deductions) {
      deductions.set(line.name, (deductions.get(line.name) ?? 0) + line.amount);
    }
  }
  const earnings: Omit<Share, 'percent'>[] = [
    { label: 'Basic salary', amount: basic, kind: 'earning' },
    { label: 'Allowances', amount: allowances, kind: 'earning' },
    { label: 'Overtime', amount: overtime, kind: 'earning' },
  ];
  return [
    ...earnings.filter((e) => e.amount > 0 || e.label === 'Basic salary'),
    ...[...deductions].map(([label, value]) => ({
      label,
      amount: value,
      kind: 'deduction' as const,
    })),
  ];
}
