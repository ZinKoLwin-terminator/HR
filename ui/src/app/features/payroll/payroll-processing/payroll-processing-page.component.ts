import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { catchError, filter, of } from 'rxjs';
import { PayrollRun, PayrollRunStatus } from '../../../core/models/payroll.models';
import { PayrollRunDataService } from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  changePercent,
  currentRun,
  previousProcessedRun,
  readinessChecks,
  withoutSalary,
} from '../../../core/utilities/payroll-period';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import {
  ListPagerComponent,
  pageSlice,
} from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  amount,
  dayMonth,
  percentText,
  relativeDate,
} from '../employee-salaries/employee-salary-utils';
import { NewPeriodData, NewPeriodDialogComponent } from './new-period-dialog.component';
import { PayrollActionData, PayrollActionDialogComponent } from './payroll-action-dialog.component';
import { PayrollReadinessLoader } from './payroll-readiness';
import { PayrollStatusComponent, PayrollStepsComponent } from './payroll-steps.component';

type StatusFilter = 'all' | PayrollRunStatus;

/** Rows per page at first. */
const PAGE_SIZE = 10;

interface PeriodRow {
  run: PayrollRun;
  change: number | null;
}

const MONTH_SHORT = [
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

/** Payroll periods: the current one with its checks, net pay by month and every period. Sample data. */
@Component({
  selector: 'app-payroll-processing-page',
  host: { class: 'list-page' },
  imports: [
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
    PayrollStatusComponent,
    PayrollStepsComponent,
  ],
  templateUrl: './payroll-processing-page.component.html',
  styleUrl: './payroll-processing-page.component.scss',
})
export class PayrollProcessingPageComponent {
  private readonly api = inject(PayrollRunDataService);
  private readonly readiness = inject(PayrollReadinessLoader);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. Deleting a period needs payroll:Edit (no Delete permission).
  protected readonly canCreate = computed(() => this.permissions.can('payroll:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));
  protected readonly canApprove = computed(() => this.permissions.can('payroll:Approve'));

  protected readonly today = todayIso();
  protected readonly status = signal<StatusFilter>('all');
  protected readonly search = signal('');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);
  /** Periods deleted but still undoable: hidden until the toast closes. */
  private readonly hidden = signal<ReadonlySet<number>>(new Set());

  protected readonly runs = rxResource({ stream: () => this.api.getAll() });
  private readonly sources = rxResource({
    stream: () => this.readiness.load().pipe(catchError(() => of(null))),
  });
  protected readonly refreshing = computed(() => this.runs.isLoading() || this.sources.isLoading());

  protected readonly all = computed(() => {
    const hidden = this.hidden();
    return (safeValue(this.runs) ?? [])
      .filter((r) => !hidden.has(r.id))
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  });

  protected readonly current = computed(() => currentRun(this.all()));

  protected readonly checks = computed(() => {
    const run = this.current();
    const sources = safeValue(this.sources);
    return run?.status === 'Draft' && sources ? readinessChecks(run, sources) : [];
  });

  /** Employees with a salary in the current draft period: what processing will produce. */
  protected readonly toPay = computed(() => {
    const run = this.current();
    const s = safeValue(this.sources);
    if (!run || run.status !== 'Draft' || !s?.employees?.length || !s.assignments) return null;
    const missing = withoutSalary(run, s.employees, s.assignments)?.length ?? 0;
    const employed = s.employees.filter(
      (e) => e.joiningDate <= run.endDate && (!e.exitDate || e.exitDate >= run.startDate),
    ).length;
    return employed - missing;
  });

  /** The Status filter's choices with their counts ("All" is the empty choice). */
  protected readonly statusOptions = computed(() => {
    const runs = this.all();
    const count = (s: PayrollRunStatus) => runs.filter((r) => r.status === s).length;
    return [
      { value: 'Draft' as PayrollRunStatus, label: 'Draft', count: count('Draft') },
      {
        value: 'Pending Approval' as PayrollRunStatus,
        label: 'Pending approval',
        count: count('Pending Approval'),
      },
      { value: 'Approved' as PayrollRunStatus, label: 'Approved', count: count('Approved') },
      { value: 'Paid' as PayrollRunStatus, label: 'Paid', count: count('Paid') },
    ];
  });

  /** Counts beside the title. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const count = (s: PayrollRunStatus) =>
      this.statusOptions().find((o) => o.value === s)?.count ?? 0;
    return [
      { label: 'Total periods', value: this.all().length, tone: 'primary', filter: 'all' },
      { label: 'Draft', value: count('Draft'), tone: 'neutral', filter: 'Draft' },
      {
        label: 'Pending approval',
        value: count('Pending Approval'),
        tone: 'warning',
        filter: 'Pending Approval',
      },
      { label: 'Paid', value: count('Paid'), tone: 'success', filter: 'Paid' },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(() => (this.status() === 'all' ? 0 : 1));

  protected readonly chips = computed<FilterChip[]>(() => {
    const status = this.status();
    if (status === 'all') return [];
    const label = this.statusOptions().find((o) => o.value === status)?.label ?? status;
    return [{ key: 'status', name: 'Status', label }];
  });

  protected readonly rows = computed<PeriodRow[]>(() => {
    const runs = this.all();
    const status = this.status();
    const term = this.search().trim().toLowerCase();
    return runs
      .filter((r) => status === 'all' || r.status === status)
      .filter((r) => !term || r.periodName.toLowerCase().includes(term))
      .map((run) => ({
        run,
        change:
          run.status === 'Draft'
            ? null
            : changePercent(run.totalNet, previousProcessedRun(run, runs)?.totalNet),
      }));
  });

  /** One page of rows; every row while the whole list prints. */
  protected readonly pageRows = computed(() =>
    this.printer.printingAll()
      ? this.rows()
      : pageSlice(this.rows(), this.pageIndex(), this.pageSize()),
  );

  /** The last six processed periods, oldest first. */
  protected readonly chart = computed(() => {
    const runs = this.all()
      .filter((r) => r.status !== 'Draft' && r.totalNet > 0)
      .slice(0, 6)
      .reverse();
    const max = Math.max(...runs.map((r) => r.totalNet), 1);
    return runs.map((r, i) => ({
      run: r,
      label: MONTH_SHORT[r.month - 1],
      value: (r.totalNet / 1_000_000).toFixed(1),
      height: Math.max(4, Math.round((r.totalNet / max) * 100)),
      latest: i === runs.length - 1,
    }));
  });

  protected readonly chartSummary = computed(() => {
    const bars = this.chart();
    if (bars.length < 2)
      return bars.length ? `${bars[0].run.periodName} is the only processed period.` : '';
    const last = bars[bars.length - 1].run;
    const prev = bars[bars.length - 2].run;
    const change = changePercent(last.totalNet, prev.totalNet) ?? 0;
    const month = (r: PayrollRun) => r.periodName.split(' ')[0];
    const people = last.employeeCount - prev.employeeCount;
    const direction =
      change === 0
        ? 'the same as'
        : `${Math.abs(change).toFixed(1)}% ${change > 0 ? 'above' : 'below'}`;
    const staff =
      people === 0
        ? 'with the same number of employees'
        : `with ${Math.abs(people)} ${people > 0 ? 'more' : 'fewer'} employee${Math.abs(people) === 1 ? '' : 's'}`;
    return `${month(last)} net was ${direction} ${month(prev)}, ${staff}.`;
  });

  protected readonly errorText = computed(() =>
    this.runs.error() ? errorMessage(this.runs.error()) : '',
  );

  // ---- Template helpers -------------------------------------------------------------

  protected money(value: number): string {
    return amount(Math.round(value));
  }

  protected percent(value: number): string {
    return value === 0 ? '+0.0%' : percentText(value);
  }

  protected day(iso: string): string {
    return dayMonth(iso);
  }

  protected relative(iso: string): string {
    return relativeDate(iso, this.today);
  }

  protected title(run: PayrollRun): string {
    return `${run.periodName} payroll`;
  }

  protected setStatus(status: StatusFilter): void {
    this.status.set(status);
    this.pageIndex.set(0);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus((value ?? 'all') as StatusFilter);
  }

  protected clearFilters(): void {
    this.setStatus('all');
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  // ---- Actions ----------------------------------------------------------------------

  /** The Refresh button: reads the periods and the readiness checks again, keeping the filters. */
  protected refreshData(): void {
    this.runs.reload();
    this.sources.reload();
  }

  protected open(run: PayrollRun): void {
    this.router.navigate(['/payroll/processing', run.id]);
  }

  /** Prints every matching row, not only the page shown. */
  protected print(): void {
    this.printer.printAllRows();
  }

  protected newPeriod(): void {
    const data: NewPeriodData = {
      runs: this.all(),
      today: this.today,
      sources: safeValue(this.sources) ?? null,
    };
    this.dialog
      .open<NewPeriodDialogComponent, NewPeriodData, PayrollRun>(NewPeriodDialogComponent, {
        data,
        width: '620px',
        maxWidth: '96vw',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .pipe(filter((run): run is PayrollRun => !!run))
      .subscribe((run) => {
        this.toast.success(`${run.periodName} created as a draft.`);
        this.runs.reload();
      });
  }

  protected markPaid(run: PayrollRun): void {
    const data: PayrollActionData = {
      icon: 'payments',
      title: `Mark ${run.periodName} as paid?`,
      message:
        'This only records the period as paid in the demo. No payment is made and no bank is contacted.',
      rows: [
        { label: 'Payslips', value: String(run.employeeCount) },
        {
          label: `Net paid on ${dayMonth(run.payDate, false)}`,
          value: this.money(run.totalNet),
          tone: 'good',
        },
      ],
      confirmText: 'Mark as paid',
    };
    this.dialog
      .open<PayrollActionDialogComponent, PayrollActionData, boolean>(
        PayrollActionDialogComponent,
        {
          data,
          width: '520px',
          maxWidth: '96vw',
        },
      )
      .afterClosed()
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.markPaid(run.id).subscribe({
          next: () => {
            this.toast.success(`${run.periodName} marked as paid.`);
            this.runs.reload();
          },
          error: (e: unknown) => this.toast.error(e),
        }),
      );
  }

  /** Hides the draft at once and deletes it when the Undo toast closes without Undo. */
  protected remove(run: PayrollRun): void {
    this.hidden.update((ids) => new Set([...ids, run.id]));
    const show = () => this.hidden.update((ids) => new Set([...ids].filter((id) => id !== run.id)));
    this.toast.successWithAction(`${run.periodName} deleted.`, 'Undo').subscribe((undone) => {
      if (undone) {
        show();
        return;
      }
      this.api.delete(run.id).subscribe({
        // The id stays hidden: the period is gone, and showing it until the reload would flicker.
        next: () => this.runs.reload(),
        error: (e: unknown) => {
          show();
          this.toast.error(e);
        },
      });
    });
  }
}
