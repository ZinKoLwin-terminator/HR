import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { catchError, finalize, map, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { PagedResult } from '../../../core/models/common.models';
import { PayrollRun, Payslip, PayslipFilter } from '../../../core/models/payroll.models';
import {
  PayrollRunDataService,
  PayslipDataService,
} from '../../../core/services/data/payroll-data.services';
import { PrintService } from '../../../core/services/print.service';
import { downloadFile } from '../../../core/utilities/file-download';
import { isCashPayslip } from '../../../core/utilities/payroll-period';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { CellTemplateDirective } from '../../../shared/components/data-table/cell-template.directive';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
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
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';
import { amount } from '../employee-salaries/employee-salary-utils';
import { PayslipGridComponent } from './payslip-grid.component';
import { buildPayslipWorkbook } from './payslip-grid-excel';
import { PayslipSheetComponent } from './payslip-sheet.component';
import {
  PayslipAccess,
  payslipAccess,
  periodStatusText,
  readAllPayslips,
  shortPeriod,
} from './payslip-support';

/** Remembers whether the payslips page shows the table or the sheet. */
const VIEW_KEY = 'hrms.payslips.view';

/** Payslips of one period at a time: the period picker, the period's totals and its payslips. */
@Component({
  selector: 'app-payslips-list',
  host: { class: 'list-page' },
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
    AvatarComponent,
    CellTemplateDirective,
    DataTableComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
    PayslipSheetComponent,
    PayslipGridComponent,
  ],
  templateUrl: './payslips-list.component.html',
  styleUrl: './payslips-list.component.scss',
})
export class PayslipsListComponent {
  /** `?run=` query parameter: the selected period. Defaults to the newest processed one. */
  readonly run = input<string | undefined>(undefined);

  private readonly payslipsApi = inject(PayslipDataService);
  private readonly runsApi = inject(PayrollRunDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly router = inject(Router);
  private readonly printer = inject(PrintService);
  private readonly notify = inject(UiNotificationService);
  private readonly injector = inject(Injector);
  private readonly appConfig = inject(APP_CONFIG);

  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly query = new ListQuery<PayslipFilter>({
    pageSize: this.appConfig.defaultPageSize,
    sort: { active: 'employeeCode', direction: 'asc' },
  });

  // ---- Periods ---------------------------------------------------------------------------

  protected readonly runsResource = rxResource({ stream: () => this.runsApi.getAll() });
  /** Processed periods (they have payslips), newest first. */
  protected readonly periods = computed(() =>
    (safeValue(this.runsResource) ?? [])
      .filter((r) => r.status !== 'Draft')
      .sort((a, b) => b.year * 12 + b.month - (a.year * 12 + a.month)),
  );
  protected readonly period = computed<PayrollRun | null>(() => {
    const all = this.periods();
    const wanted = Number(this.run());
    return all.find((r) => r.id === wanted) ?? all[0] ?? null;
  });
  protected readonly short = shortPeriod;
  protected readonly statusText = periodStatusText;
  /** Payslips of the period that their employees have opened; null when that could not be read. */
  private readonly views = rxResource({
    params: () => this.period()?.id,
    stream: ({ params }) =>
      this.payslipsApi.views(params).pipe(
        map((views) => new Set(views.map((v) => v.payslipId)) as ReadonlySet<number> | null),
        catchError(() => of(null)),
      ),
  });
  protected readonly canDownload = this.payslipsApi.canDownload;
  protected readonly downloading = signal(false);

  protected accessOf(row: Payslip): PayslipAccess | null {
    const run = this.period();
    if (!run) return null;
    const viewed = safeValue(this.views);
    return payslipAccess(run.status, viewed ? viewed.has(row.id) : null);
  }

  private readonly lookups = rxResource({ stream: () => this.lookupService.load() });
  protected readonly departmentOptions = computed(() =>
    options(safeValue(this.lookups)?.departments ?? [], (d) => d.name),
  );

  // ---- Payslips --------------------------------------------------------------------------

  protected readonly page = rxResource({
    params: () => (this.query.filters().runId ? this.query.request() : undefined),
    stream: ({ params }) => this.payslipsApi.query(params),
  });
  protected readonly result = linkedSignal<
    PagedResult<Payslip> | undefined,
    PagedResult<Payslip> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
  protected readonly filtered = computed(
    () => !!this.query.search() || !!this.query.filters().departmentId,
  );

  protected readonly columns: TableColumn<Payslip>[] = [
    { key: 'employeeName', header: 'Employee', sortable: true },
    { key: 'departmentName', header: 'Department', sortable: true, hideBelow: 'lg' },
    { key: 'grossSalary', header: 'Gross', align: 'end', sortable: true, hideBelow: 'md' },
    { key: 'totalDeductions', header: 'Deductions', align: 'end', hideBelow: 'md' },
    { key: 'netSalary', header: 'Net pay', align: 'end', sortable: true },
    { key: 'access', header: 'Employee access', hideBelow: 'sm', nowrap: true },
  ];
  // ---- Sheet view -------------------------------------------------------------------------

  /** Table: the paged list. Sheet: every payslip of the period, one column per pay line. */
  protected readonly view = signal<'table' | 'sheet'>(
    localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'sheet',
  );
  private readonly sheetResource = rxResource({
    params: () =>
      this.view() === 'sheet' && this.query.filters().runId
        ? {
            runId: this.query.filters().runId,
            departmentId: this.query.filters().departmentId ?? null,
          }
        : undefined,
    stream: ({ params }) => readAllPayslips(this.payslipsApi, params),
  });
  protected readonly sheetLoading = computed(() => this.sheetResource.isLoading());
  protected readonly sheetError = computed(() =>
    this.sheetResource.error() ? errorMessage(this.sheetResource.error()) : '',
  );
  /** The sheet's payslips, after the name or code search. */
  protected readonly sheetRows = computed(() => {
    const all = safeValue(this.sheetResource) ?? [];
    const term = this.query.search().trim().toLowerCase();
    return term
      ? all.filter((p) => `${p.employeeName} ${p.employeeCode}`.toLowerCase().includes(term))
      : all;
  });

  /** The header totals: the sheet's filtered rows when a filter is on, else the whole period. */
  protected readonly summary = computed(() => {
    const r = this.period();
    if (this.view() === 'sheet' && this.filtered() && this.sheetResource.hasValue()) {
      const rows = this.sheetRows();
      const sum = (f: (p: Payslip) => number) =>
        Math.round(rows.reduce((s, p) => s + f(p), 0) * 100) / 100;
      return {
        gross: sum((p) => p.grossSalary),
        deductions: sum((p) => p.totalDeductions),
        net: sum((p) => p.netSalary),
      };
    }
    return {
      gross: r?.totalGross ?? 0,
      deductions: r?.totalDeductions ?? 0,
      net: r?.totalNet ?? 0,
    };
  });

  /** The period's totals beside the title. */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const r = this.period();
    const totals = this.summary();
    const count =
      this.view() === 'sheet'
        ? this.sheetRows().length
        : (this.result()?.total ?? r?.employeeCount);
    return [
      {
        label: this.filtered() ? 'Payslips found' : 'Payslips',
        value: count,
        tone: 'primary',
        hint: r?.periodName,
      },
      { label: 'Gross', value: this.amount(totals.gross), tone: 'neutral' },
      { label: 'Deductions', value: `− ${this.amount(totals.deductions)}`, tone: 'danger' },
      { label: 'Net', value: this.amount(totals.net), tone: 'success' },
    ];
  });

  /** Filters in the Filter drawer that are applied (the period stays in the toolbar). */
  protected readonly filterCount = computed(() => (this.query.filters().departmentId ? 1 : 0));

  protected readonly chips = computed<FilterChip[]>(() => {
    const id = this.query.filters().departmentId;
    if (!id) return [];
    const label = this.departmentOptions().find((o) => o.value === id)?.label ?? `#${id}`;
    return [{ key: 'department', name: 'Department', label }];
  });

  protected readonly downloadLabel = computed(() => {
    const count = this.selectedIds().size;
    return count === 0
      ? 'Download all (ZIP)'
      : count === 1
        ? 'Download PDF'
        : `Download ${count} PDFs`;
  });

  protected readonly printLabel = computed(() => {
    const count = this.selectedIds().size;
    return count ? `Print ${count} payslip${count === 1 ? '' : 's'}` : 'Print all payslips';
  });

  protected readonly exporting = signal(false);

  /** The sheet as it is shown (filters and search applied) as an .xlsx file. */
  protected async exportExcel(): Promise<void> {
    const run = this.period();
    const rows = this.sheetRows();
    if (!run || !rows.length || this.exporting()) return;
    this.exporting.set(true);
    try {
      const blob = await buildPayslipWorkbook(rows, `Payslips, ${run.periodName}`);
      const slug = run.periodName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      downloadFile({ fileName: `payslips-${slug}.xlsx`, blob });
      this.notify.success(`Exported ${rows.length} payslips to Excel.`);
    } catch (e) {
      this.notify.error(errorMessage(e));
    } finally {
      this.exporting.set(false);
    }
  }

  protected setView(view: 'table' | 'sheet'): void {
    this.view.set(view);
    localStorage.setItem(VIEW_KEY, view);
  }

  protected reloadSheet(): void {
    this.sheetResource.reload();
  }

  protected readonly refreshing = computed(
    () =>
      this.runsResource.isLoading() ||
      this.page.isLoading() ||
      this.sheetResource.isLoading() ||
      this.views.isLoading(),
  );

  /** The Refresh button: reads the periods, the payslips and who opened them again, keeping the view. */
  protected refreshData(): void {
    this.runsResource.reload();
    this.page.reload();
    this.sheetResource.reload();
    this.views.reload();
  }

  protected readonly rowLabel = (p: Payslip) => `${p.employeeName}, ${p.periodName}`;
  protected readonly selectedIds = signal<ReadonlySet<number>>(new Set());

  // ---- Printing --------------------------------------------------------------------------

  protected readonly printing = signal<readonly Payslip[]>([]);
  protected readonly preparing = signal(false);

  constructor() {
    // The selected period drives the list; a new period starts on page one with nothing selected.
    effect(() => {
      const id = this.period()?.id ?? null;
      if (untracked(() => this.query.filters().runId) !== id) {
        untracked(() => {
          this.query.setFilter('runId', id);
          this.selectedIds.set(new Set());
        });
      }
    });
    effect(() => {
      const value = safeValue(this.page);
      if (value && value.pageIndex !== this.query.pageIndex()) {
        this.query.pageIndex.set(value.pageIndex);
      }
    });
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printing.set([]));
  }

  protected selectPeriod(run: PayrollRun): void {
    this.router.navigate([], { queryParams: { run: run.id }, replaceUrl: true });
  }

  protected selectPeriodId(id: number): void {
    const run = this.periods().find((r) => r.id === id);
    if (run) this.selectPeriod(run);
  }

  protected setDepartment(value: number | null): void {
    this.query.setFilter('departmentId', value);
  }

  protected clearFilters(): void {
    this.setDepartment(null);
  }

  protected open(row: Payslip): void {
    this.router.navigate(['/payroll/payslips', row.id]);
  }

  /** Prints the selected payslips, or all of the period's when none are selected. */
  protected print(): void {
    const run = this.period();
    if (!run || this.preparing()) return;
    const selected = this.selectedIds();
    this.preparing.set(true);
    readAllPayslips(this.payslipsApi, { runId: run.id })
      .pipe(catchError((e) => (this.notify.error(errorMessage(e)), of(null))))
      .subscribe((all) => {
        this.preparing.set(false);
        if (!all) return;
        const payslips = selected.size ? all.filter((p) => selected.has(p.id)) : all;
        if (!payslips.length) return;
        this.printing.set(payslips);
        afterNextRender(() => this.printer.print(), { injector: this.injector });
      });
  }

  /** One selected payslip as a PDF, several as a ZIP, or the whole period as a ZIP. */
  protected download(): void {
    const run = this.period();
    if (!run || this.downloading()) return;
    const ids = [...this.selectedIds()];
    this.downloading.set(true);
    (ids.length === 1
      ? this.payslipsApi.downloadPdf(ids[0])
      : this.payslipsApi.downloadZip(run.id, ids)
    )
      .pipe(finalize(() => this.downloading.set(false)))
      .subscribe({ next: (file) => downloadFile(file), error: (e) => this.notify.error(e) });
  }

  protected isCash(p: Payslip): boolean {
    return isCashPayslip(p);
  }

  protected amount(value: number): string {
    return amount(Math.round(value));
  }
}
