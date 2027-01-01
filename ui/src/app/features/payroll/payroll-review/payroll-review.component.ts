import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { EMPTY, Observable, catchError, expand, filter, map, of, reduce } from 'rxjs';
import { PagedResult } from '../../../core/models/common.models';
import { PayrollRun, Payslip } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  PayrollRunDataService,
  PayslipDataService,
} from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { downloadFile } from '../../../core/utilities/file-download';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  PAYSLIP_FLAGS,
  PayslipFlag,
  bankTransferRows,
  changePercent,
  estimatePayroll,
  paymentSummary,
  payslipFlags,
  previousProcessedRun,
  readinessChecks,
} from '../../../core/utilities/payroll-period';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { formatDuration } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  amount,
  compactAmount,
  dayMonth,
  percentText,
} from '../employee-salaries/employee-salary-utils';
import {
  PayrollActionData,
  PayrollActionDialogComponent,
} from '../payroll-processing/payroll-action-dialog.component';
import { PayrollReadinessLoader } from '../payroll-processing/payroll-readiness';
import {
  PayrollStatusComponent,
  PayrollStepsComponent,
} from '../payroll-processing/payroll-steps.component';
import { PayslipSheetComponent } from '../payslips/payslip-sheet.component';
import { FineIssuesComponent } from './fine-issues.component';
import {
  PayslipDrawerComponent,
  PayslipDrawerData,
  PayslipDrawerResult,
} from './payslip-drawer.component';

/** Table chips; a "Needs a look" item filters by one flag. */
type View = 'all' | 'flagged' | 'overtime' | PayslipFlag;

interface Row {
  payslip: Payslip;
  flags: PayslipFlag[];
  change: number | null;
  /** Null when there is no earlier period; true when the employee was not in it. */
  isNew: boolean | null;
  tags: { text: string; tone: 'info' | 'neutral' | 'danger' }[];
}

const PAGE = 10;

/** Review a payroll period: checks before processing, then totals, flags, departments and payslips. */
@Component({
  selector: 'app-payroll-review',
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    AvatarComponent,
    EmptyStateComponent,
    PayrollStatusComponent,
    PayrollStepsComponent,
    PayslipSheetComponent,
    FineIssuesComponent,
    RefreshButtonComponent,
  ],
  templateUrl: './payroll-review.component.html',
  styleUrl: './payroll-review.component.scss',
})
export class PayrollReviewComponent {
  /** `:id` route parameter. */
  readonly id = input.required<string>();

  private readonly runsApi = inject(PayrollRunDataService);
  private readonly payslipsApi = inject(PayslipDataService);
  private readonly readiness = inject(PayrollReadinessLoader);
  private readonly lookups = inject(OrganizationLookupService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly settings = inject(AppSettingsService);
  private readonly permissions = inject(PermissionService);
  private readonly printer = inject(PrintService);
  private readonly injector = inject(Injector);

  /** UX only (the server enforces): process needs payroll:Edit, the other actions payroll:Approve. */
  protected readonly canProcess = computed(() => this.permissions.can('payroll:Edit'));
  protected readonly canApprove = computed(() => this.permissions.can('payroll:Approve'));
  protected readonly currency = this.settings.currencyCode;

  protected readonly runId = computed(() => Number(this.id()));
  protected readonly runs = rxResource({ stream: () => this.runsApi.getAll() });
  protected readonly run = computed(
    () => safeValue(this.runs)?.find((r) => r.id === this.runId()) ?? null,
  );
  protected readonly notFound = computed(() => !!safeValue(this.runs) && !this.run());
  protected readonly isDraft = computed(() => this.run()?.status === 'Draft');
  protected readonly locked = computed(
    () => this.run()?.status === 'Approved' || this.run()?.status === 'Paid',
  );
  protected readonly previous = computed(() => {
    const run = this.run();
    return run ? previousProcessedRun(run, safeValue(this.runs) ?? []) : undefined;
  });
  protected readonly previousLabel = computed(() => {
    const prev = this.previous();
    return prev ? prev.periodName.slice(0, 3) : null;
  });
  /** "+2 vs Oct", "−1 vs Oct", "Same as Oct" or "First period". */
  protected readonly countChange = computed(() => {
    const run = this.run();
    const prev = this.previous();
    if (!run || !prev) return 'First period';
    const diff = run.employeeCount - prev.employeeCount;
    return diff === 0
      ? `Same as ${this.previousLabel()}`
      : `${diff > 0 ? '+' : '−'}${Math.abs(diff)} vs ${this.previousLabel()}`;
  });
  protected readonly netChange = computed(() => {
    const run = this.run();
    return run ? changePercent(run.totalNet, this.previous()?.totalNet) : null;
  });

  // ---- Draft: checks and estimate ------------------------------------------------------

  private readonly sources = rxResource({
    params: () => (this.isDraft() ? this.runId() : undefined),
    stream: () => this.readiness.load(),
  });
  protected readonly checks = computed(() => {
    const run = this.run();
    const s = safeValue(this.sources);
    return run && s ? readinessChecks(run, s) : [];
  });
  protected readonly estimate = computed(() => {
    const run = this.run();
    const s = safeValue(this.sources);
    if (!run || !s?.employees?.length || !s.assignments) return null;
    return estimatePayroll(run, s.employees, s.assignments, this.previous());
  });

  // ---- Processed: payslips -------------------------------------------------------------

  private readonly allPayslips = rxResource({
    params: () => (this.run() && !this.isDraft() ? this.runId() : undefined),
    stream: ({ params }) => this.allPayslipsOf(params),
  });
  private readonly previousPayslips = rxResource({
    params: () => (this.run() && !this.isDraft() ? this.previous()?.id : undefined),
    stream: ({ params }) =>
      this.allPayslipsOf(params).pipe(catchError(() => of(null as PagedResult<Payslip> | null))),
  });
  /** Joining dates, for the "Joined 18 Nov" notes; empty without employees:View. */
  private readonly people = rxResource({
    params: () => (this.run() && !this.isDraft() ? true : undefined),
    stream: () => this.lookups.people(),
  });

  protected readonly loadingPayslips = computed(() => this.allPayslips.isLoading());
  protected readonly refreshing = computed(
    () => this.runs.isLoading() || this.sources.isLoading() || this.allPayslips.isLoading(),
  );
  protected readonly payslipsError = computed(() =>
    this.allPayslips.error() ? errorMessage(this.allPayslips.error()) : '',
  );

  /** Every payslip of the period, in employee-code order. */
  protected readonly payslipList = computed(() =>
    [...(safeValue(this.allPayslips)?.items ?? [])].sort((a, b) =>
      a.employeeCode.localeCompare(b.employeeCode),
    ),
  );
  private readonly previousNet = computed(
    () =>
      new Map(
        (safeValue(this.previousPayslips)?.items ?? []).map((p) => [p.employeeId, p.netSalary]),
      ),
  );
  private readonly joined = computed(
    () =>
      new Map((safeValue(this.people)?.employeeRecords ?? []).map((e) => [e.id, e.joiningDate])),
  );

  protected readonly rows = computed<Row[]>(() => {
    const prevLoaded = !!safeValue(this.previousPayslips);
    const prevNet = this.previousNet();
    const prevIds = prevLoaded ? new Set(prevNet.keys()) : null;
    const prevEnd = this.previous()?.endDate ?? null;
    const run = this.run();
    const joined = this.joined();
    return this.payslipList().map((p) => {
      const before = prevNet.get(p.employeeId);
      const tags: Row['tags'] = [];
      if (p.daysEmployed < p.periodDays) {
        const j = joined.get(p.employeeId);
        tags.push({
          text:
            j && run && j > run.startDate
              ? `Joined ${dayMonth(j, false)}`
              : `Part month ${p.daysEmployed}/${p.periodDays}`,
          tone: 'info',
        });
      }
      if (p.overtimeMinutes)
        tags.push({ text: `Overtime ${formatDuration(p.overtimeMinutes)}`, tone: 'neutral' });
      if (p.unpaidLeaveDays)
        tags.push({ text: `Unpaid leave ${p.unpaidLeaveDays}d`, tone: 'danger' });
      if (p.basicNote) tags.push({ text: 'Salary changed', tone: 'info' });
      // One line per salary when the salary changed in the month.
      const absence = p.deductions
        .filter((l) => l.code === 'ABS')
        .reduce((sum, l) => sum + l.amount, 0);
      if (absence) tags.push({ text: `Absence ${amount(absence)}`, tone: 'danger' });
      const fined = p.deductions
        .filter((l) => l.code.startsWith('FINE-'))
        .reduce((sum, l) => sum + l.amount, 0);
      if (fined) tags.push({ text: `Fines ${amount(fined)}`, tone: 'danger' });
      const flags = payslipFlags(p, prevIds, prevEnd);
      if (flags.includes('cash')) tags.push({ text: 'Cash', tone: 'info' });
      return {
        payslip: p,
        flags,
        change: before === undefined ? null : changePercent(p.netSalary, before),
        isNew: prevIds ? before === undefined : null,
        tags,
      };
    });
  });

  /** Bank and Cash payslips: count and net pay. The run totals stay the totals of all payslips. */
  protected readonly payments = computed(() => paymentSummary(this.payslipList()));

  protected readonly flagSummary = computed(() => {
    const rows = this.rows();
    return PAYSLIP_FLAGS.map((f) => ({
      ...f,
      count: rows.filter((r) => r.flags.includes(f.key)).length,
    })).filter((f) => f.count > 0);
  });
  protected readonly flaggedCount = computed(
    () => this.rows().filter((r) => r.flags.length).length,
  );

  protected readonly departments = computed(() => {
    const map = new Map<number, { id: number; name: string; count: number; net: number }>();
    for (const p of this.payslipList()) {
      const row = map.get(p.departmentId) ?? {
        id: p.departmentId,
        name: p.departmentName,
        count: 0,
        net: 0,
      };
      row.count++;
      row.net += p.netSalary;
      map.set(p.departmentId, row);
    }
    const list = [...map.values()].sort((a, b) => b.net - a.net);
    const max = Math.max(...list.map((d) => d.net), 1);
    return list.map((d) => ({ ...d, width: Math.max(2, Math.round((d.net / max) * 100)) }));
  });

  // ---- Table filters ---------------------------------------------------------------------

  protected readonly view = signal<View>('all');
  protected readonly department = signal<number | null>(null);
  protected readonly search = signal('');
  protected readonly showAll = signal(false);

  protected readonly chips = computed(() => {
    const rows = this.rows();
    return [
      { value: 'all' as View, label: 'All', count: rows.length },
      { value: 'flagged' as View, label: 'Flagged', count: this.flaggedCount() },
      {
        value: 'prorated' as View,
        label: 'Prorated',
        count: rows.filter((r) => r.flags.includes('prorated')).length,
      },
      {
        value: 'overtime' as View,
        label: 'Overtime',
        count: rows.filter((r) => r.payslip.overtimeMinutes > 0).length,
      },
      {
        value: 'unpaidLeave' as View,
        label: 'Unpaid leave',
        count: rows.filter((r) => r.flags.includes('unpaidLeave')).length,
      },
      {
        value: 'cash' as View,
        label: 'Cash',
        count: rows.filter((r) => r.flags.includes('cash')).length,
      },
    ];
  });
  /** A flag picked from "Needs a look" that has no chip of its own. */
  protected readonly extraFilter = computed(() => {
    const v = this.view();
    return this.chips().some((c) => c.value === v)
      ? null
      : (PAYSLIP_FLAGS.find((f) => f.key === v) ?? null);
  });

  protected readonly filtered = computed(() => {
    const view = this.view();
    const dept = this.department();
    const term = this.search().trim().toLowerCase();
    return this.rows().filter((r) => {
      const p = r.payslip;
      if (view === 'flagged' && !r.flags.length) return false;
      if (view === 'overtime' && !p.overtimeMinutes) return false;
      if (view !== 'all' && view !== 'flagged' && view !== 'overtime' && !r.flags.includes(view))
        return false;
      if (dept !== null && p.departmentId !== dept) return false;
      return (
        !term ||
        p.employeeName.toLowerCase().includes(term) ||
        p.employeeCode.toLowerCase().includes(term)
      );
    });
  });
  protected readonly visible = computed(() =>
    this.showAll() ? this.filtered() : this.filtered().slice(0, PAGE),
  );

  // ---- Printing --------------------------------------------------------------------------

  /** Payslips laid out for printing (one per page); empty when not printing. */
  protected readonly printing = signal<readonly Payslip[]>([]);

  protected readonly errorText = computed(() =>
    this.runs.error() ? errorMessage(this.runs.error()) : '',
  );

  constructor() {
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printing.set([]));
  }

  /** Every payslip of a run, read in pages (the API serves at most 200 per page). */
  private allPayslipsOf(runId: number): Observable<PagedResult<Payslip>> {
    const pageSize = 200;
    const read = (pageIndex: number) =>
      this.payslipsApi.query({ pageIndex, pageSize, filters: { runId } });
    return read(0).pipe(
      expand((page) =>
        (page.pageIndex + 1) * page.pageSize < page.total ? read(page.pageIndex + 1) : EMPTY,
      ),
      reduce((all, page) => ({ ...page, items: [...all.items, ...page.items] }), {
        items: [] as Payslip[],
        total: 0,
        pageIndex: 0,
        pageSize,
      } as PagedResult<Payslip>),
      map((all) => ({ ...all, pageIndex: 0, pageSize: all.items.length })),
    );
  }

  // ---- Template helpers ------------------------------------------------------------------

  protected money(value: number): string {
    return amount(Math.round(value));
  }

  protected compact(value: number): string {
    return compactAmount(value);
  }

  protected percent(value: number): string {
    return value === 0 ? '+0.0%' : percentText(value);
  }

  protected day(iso: string | null, withYear = true): string {
    return iso ? dayMonth(iso, withYear) : '';
  }

  protected setView(view: View): void {
    this.view.set(view);
    this.showAll.set(false);
  }

  protected setDepartment(value: string): void {
    this.department.set(value ? Number(value) : null);
    this.showAll.set(false);
  }

  /** Filters the table from "Needs a look" or the department chart and scrolls to it. */
  protected focusTable(view: View, department: number | null = null): void {
    this.view.set(view);
    this.department.set(department);
    this.showAll.set(false);
    document.getElementById('payslips-heading')?.scrollIntoView({ behavior: 'smooth' });
  }

  // ---- Actions ---------------------------------------------------------------------------

  protected openPayslip(index: number): void {
    const run = this.run();
    if (!run) return;
    const data: PayslipDrawerData = {
      payslips: this.filtered().map((r) => r.payslip),
      index,
      previousNet: this.previousNet(),
      previousLabel: this.previousLabel(),
      joined: this.joined(),
      periodStart: run.startDate,
      currency: this.currency(),
    };
    this.dialog
      .open<PayslipDrawerComponent, PayslipDrawerData, PayslipDrawerResult>(
        PayslipDrawerComponent,
        {
          data,
          width: '500px',
          maxWidth: '100vw',
          height: '100%',
          maxHeight: '100vh',
          position: { right: '0', top: '0' },
          panelClass: 'app-side-sheet',
          autoFocus: 'dialog',
        },
      )
      .afterClosed()
      .pipe(filter((r): r is { print: Payslip } => !!r))
      .subscribe((r) => this.print([r.print]));
  }

  protected printAll(): void {
    this.print(this.payslipList());
  }

  private print(payslips: readonly Payslip[]): void {
    this.printing.set(payslips);
    afterNextRender(() => this.printer.print(), { injector: this.injector });
  }

  /**
   * The bank transfer file (CSV). With the API it is built on the server with the full account
   * numbers (payroll:View + employees:ViewBank). The browser-only demo builds a sample from the
   * payslips instead: masked accounts only, so it can never be sent to a bank. Cash payslips are
   * left out either way: they are paid in cash.
   */
  protected downloadBankFile(run: PayrollRun): void {
    if (this.payslipsApi.canDownload) {
      // The API builds the file with the full account numbers (payroll:View + employees:ViewBank).
      this.payslipsApi.downloadBankTransfer(run.id).subscribe({
        next: (file) => downloadFile(file),
        error: (e) => this.toast.error(e),
      });
      return;
    }

    const quote = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = bankTransferRows(this.payslipList(), run.payDate).map((row) =>
      row.map(quote).join(','),
    );
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bank-transfer-sample-${run.startDate.slice(0, 7)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private ask(data: PayrollActionData): Observable<boolean> {
    return this.dialog
      .open<PayrollActionDialogComponent, PayrollActionData, boolean>(
        PayrollActionDialogComponent,
        { data, width: '520px', maxWidth: '96vw' },
      )
      .afterClosed()
      .pipe(filter((ok): ok is true => !!ok));
  }

  /** The Refresh button: reads the period, its checks and its payslips again, keeping the view. */
  protected refreshData(): void {
    this.runs.reload();
    this.sources.reload();
    this.allPayslips.reload();
  }

  private act(request: Observable<PayrollRun>, message: string): void {
    request.subscribe({
      next: () => {
        this.toast.success(message);
        this.showAll.set(false);
        this.runs.reload();
        this.allPayslips.reload();
      },
      error: (error: unknown) => this.toast.error(error),
    });
  }

  protected process(run: PayrollRun): void {
    const e = this.estimate();
    const warnings = this.checks().filter((c) => c.tone === 'warn').length;
    const rows: PayrollActionData['rows'] = [];
    if (e) rows.push({ label: 'Payslips to create', value: String(e.payslips) });
    rows.push({
      label: 'Warnings',
      value: String(warnings),
      tone: warnings ? 'warn' : undefined,
    });
    if (e?.net)
      rows.push({
        label: 'Estimated net',
        value: `${this.currency()} ${this.money(e.net)}`,
        tone: 'good',
      });
    this.ask({
      icon: 'payments',
      title: `Process ${run.periodName} payroll?`,
      message:
        'Payslips are calculated from salaries, approved overtime and unpaid leave as they are now. You can review them before approving.',
      rows,
      confirmText: 'Process payroll',
    }).subscribe(() =>
      this.act(
        this.runsApi.process(run.id),
        `${run.periodName} processed. Review the payslips, then approve.`,
      ),
    );
  }

  protected approve(run: PayrollRun): void {
    this.ask({
      icon: 'payments',
      title: `Approve ${run.periodName} payroll?`,
      message: 'Approving locks every payslip. You can still reopen it until it’s marked as paid.',
      rows: [
        { label: 'Payslips', value: String(run.employeeCount) },
        {
          label: 'Flagged for review',
          value: String(this.flaggedCount()),
          tone: this.flaggedCount() ? 'warn' : undefined,
        },
        {
          label: `Net to pay on ${this.day(run.payDate, false)}`,
          value: `${this.currency()} ${this.money(run.totalNet)}`,
          tone: 'good',
        },
      ],
      confirmText: 'Approve payroll',
    }).subscribe(() => this.act(this.runsApi.approve(run.id), `${run.periodName} approved.`));
  }

  protected markPaid(run: PayrollRun): void {
    this.ask({
      icon: 'account_balance',
      title: `Mark ${run.periodName} as paid?`,
      message:
        'This only records the period as paid in the demo. No payment is made and no bank is contacted. Paid periods can’t be reopened.',
      rows: [
        { label: 'Payslips', value: String(run.employeeCount) },
        {
          label: `Net paid on ${this.day(run.payDate, false)}`,
          value: `${this.currency()} ${this.money(run.totalNet)}`,
          tone: 'good',
        },
      ],
      confirmText: 'Mark as paid',
    }).subscribe(() =>
      this.act(this.runsApi.markPaid(run.id), `${run.periodName} marked as paid.`),
    );
  }

  protected returnToDraft(run: PayrollRun): void {
    const reopen = run.status === 'Approved';
    this.confirm
      .prompt({
        title: reopen ? 'Reopen this period?' : 'Return to draft?',
        message: `The payslips for ${run.periodName} will be removed and the period goes back to draft.`,
        label: 'Reason (optional)',
        confirmText: reopen ? 'Reopen' : 'Return to draft',
        destructive: true,
      })
      .pipe(filter((text): text is string => text !== null))
      .subscribe((reason) =>
        this.act(
          this.runsApi.returnToDraft(run.id, reason),
          `${run.periodName} returned to draft.`,
        ),
      );
  }
}
