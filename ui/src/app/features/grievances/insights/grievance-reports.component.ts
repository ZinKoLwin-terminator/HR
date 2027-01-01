import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { Entity, PagedResult, SortState } from '../../../core/models/common.models';
import {
  GRIEVANCE_REPORT_FILTER_KEYS,
  GrievanceReportFilter,
  GrievanceReportRow,
} from '../../../core/models/grievance-insight.models';
import {
  GRIEVANCE_PRIORITIES,
  GRIEVANCE_STATUSES,
  GRIEVANCE_STATUS_LABELS,
} from '../../../core/models/grievance.models';
import {
  GrievanceCaseDataService,
  GrievanceInsightDataService,
  MyGrievanceDataService,
} from '../../../core/services/data/grievance-data.services';
import { ADMIN_ROLE_NAME } from '../../../core/models/settings.models';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { PrintService } from '../../../core/services/print.service';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { CellTemplateDirective } from '../../../shared/components/data-table/cell-template.directive';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import {
  DateRange,
  DateRangeFieldComponent,
} from '../../../shared/components/date-range-field/date-range-field.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { ExcelActionsComponent } from '../../../shared/components/excel/excel-actions.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import {
  chipText,
  FilterChip,
  FilterChipsComponent,
  hasFilterValue,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { ListQuery } from '../../../shared/utilities/list-query';
import { GrievancePriorityComponent } from '../shared/grievance-priority.component';
import { grievanceStatusLabel } from '../shared/grievance-status-badge.component';
import { daysText, percentText } from './grievance-insight-bars';
import { safeValue } from '../../../shared/utilities/resource-value';

/** The Excel module of this report (export only; the API's `grievance-cases`). */
export const GRIEVANCE_CASES_EXPORT_MODULE = 'grievance-cases';

/** The date filters: in the toolbar, not the Filter drawer. */
const DATE_KEYS: readonly (keyof GrievanceReportFilter)[] = ['submittedFrom', 'submittedTo'];

/** A report row as the table needs it (keyed by the case id). */
export type GrievanceReportTableRow = GrievanceReportRow & Entity;

/** The columns: the export's, never the subject, description, notes or submitter. */
export const GRIEVANCE_REPORT_COLUMNS: TableColumn<GrievanceReportTableRow>[] = [
  { key: 'caseNo', header: 'Case', sortable: true, nowrap: true },
  { key: 'categoryName', header: 'Category', sortable: true },
  {
    key: 'status',
    header: 'Status',
    type: 'status',
    sortable: true,
    value: (r) => grievanceStatusLabel(r.status),
  },
  { key: 'priority', header: 'Priority', sortable: true },
  {
    key: 'departmentName',
    header: 'Department',
    sortable: true,
    value: (r) => r.departmentName ?? '—',
  },
  { key: 'submittedOn', header: 'Submitted', type: 'date', sortable: true, nowrap: true },
  {
    key: 'targetResolutionDate',
    header: 'Target',
    type: 'date',
    sortable: true,
    nowrap: true,
    hideBelow: 'md',
  },
  {
    key: 'resolvedOn',
    header: 'Resolved',
    type: 'date',
    sortable: true,
    nowrap: true,
    hideBelow: 'md',
  },
  {
    key: 'resolutionDays',
    header: 'Days to resolve',
    type: 'number',
    align: 'end',
    sortable: true,
  },
  {
    key: 'isOverdue',
    header: 'Overdue',
    value: (r) => (r.isOverdue ? 'Yes' : 'No'),
    hideBelow: 'sm',
  },
  {
    key: 'leadInvestigatorName',
    header: 'Lead',
    value: (r) => r.leadInvestigatorName ?? '—',
    hideBelow: 'lg',
  },
  {
    key: 'isEscalated',
    header: 'Escalated',
    value: (r) => (r.isEscalated ? 'Yes' : 'No'),
    hideBelow: 'lg',
  },
];

/**
 * The grievance case report (`grievance-management:View`): the API's filters (submission dates,
 * department, category, status, priority, investigator, days to resolve, overdue), a paged and
 * sortable table, the summary of the same period and category, an Excel export (the export-only
 * `grievance-cases` module) and a print layout (Save as PDF from the browser). Case numbers only:
 * never the subject, the description, notes or the submitter.
 */
@Component({
  selector: 'app-grievance-reports',
  host: { class: 'list-page' },
  imports: [
    AppDatePipe,
    CellTemplateDirective,
    DataTableComponent,
    DateRangeFieldComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    ExcelActionsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    FilterChipsComponent,
    GrievancePriorityComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    MatTooltipModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    RouterLink,
  ],
  template: `
    <app-page-header
      title="Grievance reports"
      description="Cases by the filters you choose, with the summary, Excel export and print. Case numbers only: subjects, descriptions and submitters are never listed."
      [class.no-print]="printing()"
    >
      <app-filter-chips
        pageFilters
        [chips]="filterChips()"
        (removed)="removeChip($event)"
        (cleared)="clear()"
      />
      <app-list-summary pageTools label="Grievance report summary" [items]="summaryItems()" />
      @if (isAdmin()) {
        <a pageActions mat-stroked-button routerLink="/grievances/access-log">
          <mat-icon>history</mat-icon>Access log
        </a>
      }
    </app-page-header>

    @if (page.error() && !result()) {
      <app-empty-state icon="error" title="The report could not be loaded" [message]="errorText()">
        <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
      </app-empty-state>
    } @else {
      @if (page.error()) {
        <app-error-banner [message]="errorText()" (retry)="page.reload()" />
      }
      <app-data-table
        [class.no-print]="printing()"
        caption="Grievance case report"
        [columns]="columns"
        [rows]="result()?.items ?? []"
        [total]="result()?.total ?? 0"
        [pageIndex]="query.pageIndex()"
        [pageSize]="query.pageSize()"
        [pageSizeOptions]="pageSizeOptions"
        [sort]="query.sort()"
        [loading]="page.isLoading()"
        [rowLabel]="rowLabel"
        pager="numbered"
        itemsLabel="cases"
        emptyIcon="query_stats"
        emptyTitle="No case matches"
        emptyMessage="Adjust the filters."
        (pageChange)="query.onPage($event)"
        (sortChange)="sortBy($event)"
      >
        <app-list-toolbar tableToolbar label="Filter the grievance report">
          <!-- Date filter: stays in the toolbar. -->
          <app-date-range-field
            label="Submitted"
            [clearable]="true"
            [from]="filters().submittedFrom ?? null"
            [to]="filters().submittedTo ?? null"
            (rangeChange)="setSubmitted($event)"
          />
          <app-filter-popup
            [activeCount]="drawerFilterCount()"
            [staging]="query"
            (cleared)="clearDrawer()"
          >
            @for (f of selects(); track f.key) {
              <app-filter-field [label]="f.label">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-select
                    placeholder="All"
                    [attr.aria-label]="f.label"
                    [value]="filters()[f.key] ?? null"
                    (selectionChange)="set(f.key, $event.value)"
                  >
                    <mat-option [value]="null">All</mat-option>
                    @for (o of f.options; track o.value) {
                      <mat-option [value]="o.value">{{ o.label }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              </app-filter-field>
            }
            <app-filter-field label="Days to resolve, at least">
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  type="number"
                  min="0"
                  aria-label="Days to resolve, at least"
                  [value]="filters().minResolutionDays ?? ''"
                  (change)="setNumber('minResolutionDays', $event)"
                />
              </mat-form-field>
            </app-filter-field>
            <app-filter-field label="Days to resolve, at most">
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  type="number"
                  min="0"
                  aria-label="Days to resolve, at most"
                  [value]="filters().maxResolutionDays ?? ''"
                  (change)="setNumber('maxResolutionDays', $event)"
                />
              </mat-form-field>
            </app-filter-field>
          </app-filter-popup>
          <ng-container listTools>
            <app-refresh-button
              label="Refresh grievance report"
              [loading]="refreshing()"
              (refresh)="refreshData()"
            />
            <app-excel-actions
              [moduleCode]="exportModule"
              [iconOnly]="true"
              [allowImport]="false"
              [filters]="filters()"
              [filterSummary]="filterSummary()"
            />
            <button
              mat-icon-button
              type="button"
              matTooltip="Print"
              aria-label="Print the grievance report"
              [disabled]="!result()"
              (click)="print()"
            >
              <mat-icon>print</mat-icon>
            </button>
          </ng-container>
        </app-list-toolbar>
        <ng-template appCellTemplate="caseNo" let-row>
          <a
            class="row-link"
            [routerLink]="['/grievances/cases', row.caseId]"
            [attr.aria-label]="'Open case ' + row.caseNo"
            >{{ row.caseNo }}</a
          >
        </ng-template>
        <ng-template appCellTemplate="priority" let-row>
          <app-grievance-priority [priority]="row.priority" />
        </ng-template>
      </app-data-table>
    }

    @if (printing() && result(); as view) {
      <div class="print-only print-landscape grv-print" data-testid="grievance-report-print">
        <header class="grv-print__head">
          <div>
            <!-- Not an h1: the screen's own title is the page's one h1. -->
            <p class="grv-print__title">Grievance case report</p>
            @if (filterSummary().length) {
              <div class="grv-print__filters">
                @for (f of filterSummary(); track f) {
                  <span class="grv-print__chip">{{ f }}</span>
                }
              </div>
            }
          </div>
          <p class="grv-print__date">
            <span>Printed on</span>
            {{ today | appDate }}
          </p>
        </header>
        @if (summary.hasValue() ? summary.value() : undefined; as s) {
          <div class="grv-print__facts">
            <div class="grv-print__fact">
              <span>Cases</span><strong>{{ s.total }}</strong>
            </div>
            <div class="grv-print__fact">
              <span>Open</span><strong>{{ s.open }}</strong>
            </div>
            <div class="grv-print__fact" [class.grv-print__fact--alert]="s.overdue > 0">
              <span>Overdue</span><strong>{{ s.overdue }}</strong>
            </div>
            <div class="grv-print__fact">
              <span>Resolution rate</span><strong>{{ percent(s.resolutionRatePct) }}</strong>
            </div>
            <div class="grv-print__fact">
              <span>Average resolution</span><strong>{{ days(s.averageResolutionDays) }}</strong>
            </div>
          </div>
        }
        <table class="grv-print__table">
          <caption class="cdk-visually-hidden">
            Grievance case report
          </caption>
          <thead>
            <tr>
              @for (c of columns; track c.key) {
                <th scope="col" [class.num]="c.type === 'number'">{{ c.header }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (row of view.items; track row.id) {
              <tr>
                @for (c of columns; track c.key) {
                  <td
                    [class.num]="c.type === 'number'"
                    [class.case]="c.key === 'caseNo'"
                    [class.alert]="c.key === 'isOverdue' && row.isOverdue"
                  >
                    @let value = cell(c, row);
                    @if (c.type === 'date') {
                      {{ value ? ($any(value) | appDate) : '—' }}
                    } @else {
                      {{ value ?? '—' }}
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
        <p class="grv-print__foot">
          {{ view.items.length }} of {{ view.total }} cases · Case numbers only: subjects,
          descriptions and submitters are never listed · Confidential
        </p>
      </div>
    }
  `,
  styles: `
    .grv-print {
      box-sizing: border-box;
      padding: 12mm 10mm;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      color: #1c1c1c;
      font-size: 10.5px;
    }
    .grv-print p {
      margin: 0;
    }
    .grv-print__head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 24px;
      padding: 0 0 12px 16px;
      margin-bottom: 14px;
      border-left: 6px solid #b8860b;
      border-bottom: 1px solid #d9d2c0;
    }
    .grv-print__title {
      font-size: 26px;
      font-weight: 700;
      line-height: 1.2;
    }
    .grv-print__filters {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .grv-print__chip {
      padding: 2px 10px;
      border: 1px solid #d9c98f;
      border-radius: 999px;
      background: #fbf5e0;
      font-size: 11px;
      color: #5c4606;
    }
    .grv-print__date {
      text-align: right;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .grv-print__date span {
      display: block;
      font-size: 10px;
      font-weight: 500;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #6b6b6b;
    }
    .grv-print__facts {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin: 0 0 14px;
    }
    .grv-print__fact {
      min-width: 110px;
      padding: 8px 14px;
      border: 1px solid #e3dcc7;
      border-top: 3px solid #b8860b;
      border-radius: 4px;
      background: #fdfaf0;
    }
    .grv-print__fact--alert {
      border-top-color: #c62828;
      background: #fdf0f0;
    }
    .grv-print__fact span {
      display: block;
      font-size: 9.5px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #6b6b6b;
    }
    .grv-print__fact strong {
      font-size: 18px;
    }
    .grv-print__table {
      width: 100%;
      border-collapse: collapse;
    }
    .grv-print__table th {
      padding: 6px 7px;
      text-align: left;
      font-size: 9.5px;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #fff;
      background: #8a6508;
    }
    .grv-print__table td {
      padding: 5px 7px;
      vertical-align: top;
      border-bottom: 1px solid #e6e0cd;
    }
    .grv-print__table tbody tr:nth-child(even) td {
      background: #faf7ee;
    }
    .grv-print__table .num {
      text-align: right;
    }
    .grv-print__table .case {
      font-weight: 700;
      white-space: nowrap;
      color: #5c4606;
    }
    .grv-print__table .alert {
      font-weight: 700;
      color: #c62828;
    }
    .grv-print__foot {
      margin-top: 10px !important;
      padding-top: 6px;
      border-top: 1px solid #d9d2c0;
      font-size: 9px;
      color: #6b6b6b;
    }
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .row-link {
      font-weight: 600;
      color: var(--mat-sys-primary);
      text-decoration: none;
    }
    .row-link:hover,
    .row-link:focus-visible {
      text-decoration: underline;
    }
  `,
})
export class GrievanceReportsComponent {
  private readonly insights = inject(GrievanceInsightDataService);
  private readonly cases = inject(GrievanceCaseDataService);
  private readonly mine = inject(MyGrievanceDataService);
  private readonly printer = inject(PrintService);
  private readonly injector = inject(Injector);
  private readonly appConfig = inject(APP_CONFIG);
  private readonly user = inject(CurrentUserService);
  /** HR Administrators also get the module-wide access log. */
  protected readonly isAdmin = computed(() => this.user.current().roles.includes(ADMIN_ROLE_NAME));

  protected readonly today = new Date();

  protected readonly exportModule = GRIEVANCE_CASES_EXPORT_MODULE;
  protected readonly columns = GRIEVANCE_REPORT_COLUMNS;
  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly percent = percentText;
  protected readonly days = daysText;
  protected readonly rowLabel = (row: GrievanceReportTableRow) => `Case ${row.caseNo}`;

  protected readonly query = new ListQuery<GrievanceReportFilter>({
    pageSize: this.appConfig.defaultPageSize,
  });
  protected readonly filters = this.query.filters;
  /** Filters set in the Filter drawer (the submission dates stay in the toolbar). */
  protected readonly drawerFilterCount = computed(
    () =>
      Object.entries(this.filters()).filter(
        ([key, value]) =>
          !DATE_KEYS.includes(key as keyof GrievanceReportFilter) && hasFilterValue(value),
      ).length,
  );

  private readonly options = rxResource({
    stream: () => this.mine.options().pipe(catchError(() => of(null))),
  });
  private readonly investigators = rxResource({
    stream: () => this.cases.investigators().pipe(catchError(() => of([]))),
  });

  /** The select filters, with their choices. */
  protected readonly selects = computed(() => {
    const o = safeValue(this.options);
    const yesNo = [
      { value: true, label: 'Yes' },
      { value: false, label: 'No' },
    ];
    return [
      {
        key: 'departmentId' as const,
        label: 'Department',
        options: (o?.departments ?? []).map((d) => ({ value: d.id as unknown, label: d.name })),
      },
      {
        key: 'categoryId' as const,
        label: 'Category',
        options: (o?.categories ?? []).map((c) => ({ value: c.id as unknown, label: c.name })),
      },
      {
        key: 'status' as const,
        label: 'Status',
        options: GRIEVANCE_STATUSES.filter((s) => s !== 'Draft').map((s) => ({
          value: s as unknown,
          label: GRIEVANCE_STATUS_LABELS[s],
        })),
      },
      {
        key: 'priority' as const,
        label: 'Priority',
        options: GRIEVANCE_PRIORITIES.map((p) => ({ value: p as unknown, label: p })),
      },
      {
        key: 'investigatorEmployeeId' as const,
        label: 'Investigator',
        options: (safeValue(this.investigators) ?? []).map((i) => ({
          value: i.employeeId as unknown,
          label: i.displayName,
        })),
      },
      {
        key: 'overdue' as const,
        label: 'Overdue',
        options: yesNo as { value: unknown; label: string }[],
      },
    ];
  });

  protected readonly page = rxResource({
    params: () => this.query.request(),
    stream: ({ params }) =>
      this.insights.casesReport(params).pipe(
        map((page): PagedResult<GrievanceReportTableRow> => ({
          ...page,
          items: page.items.map((r) => ({ ...r, id: r.caseId })),
        })),
      ),
  });
  protected readonly result = linkedSignal<
    PagedResult<GrievanceReportTableRow> | undefined,
    PagedResult<GrievanceReportTableRow> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  /** The summary of the same dates, category and priority (the summary has no other filters). */
  protected readonly summary = rxResource({
    params: () => {
      const f = this.query.request().filters ?? {};
      return {
        submittedFrom: f.submittedFrom,
        submittedTo: f.submittedTo,
        categoryId: f.categoryId,
        priority: f.priority,
      };
    },
    stream: ({ params }) => this.insights.summary(params),
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
  protected readonly refreshing = computed(() => this.page.isLoading() || this.summary.isLoading());

  /** The Refresh button: reads the rows and the summary again, keeping the filters and page. */
  protected refreshData(): void {
    this.page.reload();
    this.summary.reload();
  }

  /**
   * The counts beside the title: the summary of the same dates, category and priority (the
   * summary has no other filters; the table follows all of them).
   */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const s = safeValue(this.summary);
    const scope = 'Follows the date, category and priority filters';
    return [
      { label: 'Cases', value: s?.total, tone: 'primary', hint: scope },
      { label: 'Open', value: s?.open, tone: 'info', hint: scope },
      {
        label: 'Resolved or closed',
        value: s ? s.resolved + s.closed : null,
        tone: 'success',
        hint: s
          ? `Resolution rate ${percentText(s.resolutionRatePct)} · average resolution ${daysText(s.averageResolutionDays)}`
          : scope,
      },
      {
        label: 'Overdue',
        value: s?.overdue,
        tone: s && s.overdue > 0 ? 'danger' : 'neutral',
        hint: scope,
      },
    ];
  });

  /** Chips for the applied search and filters (not the edits open in the filter drawer). */
  protected readonly filterChips = computed<FilterChip[]>(() => {
    const request = this.query.request();
    const f = (request.filters ?? {}) as Partial<GrievanceReportFilter>;
    const chips: FilterChip[] = [];
    if (request.search) chips.push({ key: 'search', name: 'Search', label: request.search });
    for (const key of GRIEVANCE_REPORT_FILTER_KEYS) {
      const value = f[key];
      if (!hasFilterValue(value)) continue;
      const select = this.selects().find((s) => s.key === key);
      const label = select?.options.find((o) => o.value === value)?.label ?? chipText(value);
      chips.push({ key, name: FILTER_LABELS[key], label });
    }
    return chips;
  });

  /** "Status: Under Review" lines: what the rows follow (the export dialog and the print header). */
  protected readonly filterSummary = computed(() =>
    this.filterChips()
      .filter((c) => c.key !== 'search')
      .map((c) => `${c.name}: ${c.label}`),
  );

  protected removeChip(key: string): void {
    if (key === 'search') this.query.setSearch('');
    else this.query.setFilter(key as keyof GrievanceReportFilter, null);
  }

  // ---- Printing -------------------------------------------------------------------------------

  /** True while the print layout is shown (between Print and the end of the browser dialog). */
  protected readonly printing = signal(false);

  constructor() {
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printing.set(false));
  }

  /** Lays out the loaded page for paper and opens the browser's print dialog (Save as PDF there). */
  protected print(): void {
    this.printing.set(true);
    afterNextRender(() => this.printer.print(), { injector: this.injector });
  }

  // ---- Filters --------------------------------------------------------------------------------

  protected set<K extends keyof GrievanceReportFilter>(key: K, value: unknown): void {
    this.query.setFilter(key, (value === '' ? null : value) as GrievanceReportFilter[K] | null);
  }

  protected setNumber(key: 'minResolutionDays' | 'maxResolutionDays', event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    const value = raw === '' ? null : Math.max(0, Math.floor(Number(raw)));
    this.query.setFilter(key, Number.isFinite(value) ? value : null);
  }

  protected clear(): void {
    this.query.reset();
  }

  /** The drawer's "Clear all": every drawer filter, not the submission dates. */
  protected clearDrawer(): void {
    for (const key of Object.keys(this.filters()) as (keyof GrievanceReportFilter)[]) {
      if (!DATE_KEYS.includes(key)) this.query.setFilter(key, null);
    }
  }

  /** From the Submitted date range in the toolbar (no dates = every submission date). */
  protected setSubmitted({ from, to }: DateRange): void {
    this.query.setFilter('submittedFrom', from);
    this.query.setFilter('submittedTo', to);
  }

  protected sortBy(sort: SortState): void {
    this.query.setSort(sort);
  }

  protected cell(
    column: TableColumn<GrievanceReportTableRow>,
    row: GrievanceReportTableRow,
  ): unknown {
    return column.value
      ? column.value(row)
      : (row as unknown as Record<string, unknown>)[column.key];
  }
}

const FILTER_LABELS: Record<keyof GrievanceReportFilter, string> = {
  submittedFrom: 'Submitted from',
  submittedTo: 'Submitted to',
  departmentId: 'Department',
  categoryId: 'Category',
  status: 'Status',
  priority: 'Priority',
  investigatorEmployeeId: 'Investigator',
  minResolutionDays: 'Days to resolve, at least',
  maxResolutionDays: 'Days to resolve, at most',
  overdue: 'Overdue',
};
