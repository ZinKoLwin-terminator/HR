import { Component, computed, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { PagedResult, SortState } from '../../../core/models/common.models';
import {
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  EmployeeFilter,
  EmployeeListItem,
  EmploymentStatus,
  EmploymentType,
} from '../../../core/models/employee.models';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { ExcelExportService } from '../../../shared/components/excel/excel-export.service';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { PeriodFilterComponent } from '../../../shared/components/period-filter/period-filter.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { DateRange } from '../../../shared/utilities/date-presets';
import { downloadCsv, toCsv } from '../../../shared/utilities/csv';
import { addMonths, formatTenure, todayIso } from '../../../shared/utilities/date.util';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';

type View = 'table' | 'cards';

/** Head counts beside the title (whole organization, not the current filters). */
const SUMMARY: { status: EmploymentStatus | null; label: string; tone: ListSummaryItem['tone'] }[] =
  [
    { status: null, label: 'Total employees', tone: 'primary' },
    { status: 'Active', label: 'Active', tone: 'success' },
    { status: 'Probation', label: 'On probation', tone: 'warning' },
    { status: 'Resigned', label: 'Resigned', tone: 'neutral' },
  ];

/** The Joined date choices of the toolbar (a date filter: never in the Filter drawer). */
type JoinPeriod = 'all' | 'year' | '12m' | 'pre2020' | 'custom';
const JOIN_PERIODS: readonly { key: JoinPeriod; label: string }[] = [
  { key: 'all', label: 'Joined any time' },
  { key: 'year', label: 'Joined this year' },
  { key: '12m', label: 'Joined last 12 months' },
  { key: 'pre2020', label: 'Joined before 2020' },
  { key: 'custom', label: 'Custom range' },
];

/** The joining dates of a preset, counted from today. */
function joinRange(period: Exclude<JoinPeriod, 'custom'>, today = todayIso()): DateRange {
  switch (period) {
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: null };
    case '12m':
      return { from: addMonths(today, -12), to: today };
    case 'pre2020':
      return { from: null, to: '2019-12-31' };
    default:
      return { from: null, to: null };
  }
}

/** Filters set in the Filter drawer (the joining dates stay in the toolbar). */
const DRAWER_FILTERS: (keyof EmployeeFilter)[] = [
  'employmentStatus',
  'companyId',
  'departmentId',
  'branchId',
  'employmentType',
];

const STATUS_LABELS: Partial<Record<EmploymentStatus, string>> = { Probation: 'On probation' };

const AVATAR_COLORS = [
  '#d97706',
  '#c026d3',
  '#7c3aed',
  '#db2777',
  '#2563eb',
  '#65a30d',
  '#0369a1',
  '#4f46e5',
  '#0f766e',
  '#b45309',
];

@Component({
  selector: 'app-employee-list',
  host: { class: 'list-page' },
  imports: [
    AppDatePipe,
    FilterChipsComponent,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PeriodFilterComponent,
    SearchFieldComponent,
  ],
  templateUrl: './employee-list.component.html',
  styleUrl: './employee-list.component.scss',
})
export class EmployeeListComponent {
  private readonly employeesApi = inject(EmployeeDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly router = inject(Router);
  private readonly appConfig = inject(APP_CONFIG);
  private readonly excelExport = inject(ExcelExportService);
  protected readonly permissions = inject(PermissionService);

  /** `?search=` query parameter (bound by the router; used by the header search box). */
  readonly search = input<string>();

  /** Cards on narrow screens (as in the reference design), the table elsewhere. */
  protected readonly view = signal<View>(
    globalThis.matchMedia?.('(max-width: 849.98px)').matches ? 'cards' : 'table',
  );
  protected readonly query = new ListQuery<EmployeeFilter>({
    pageSize: this.appConfig.defaultPageSize,
    sort: { active: 'employeeCode', direction: 'asc' },
  });

  protected readonly lookups = rxResource({ stream: () => this.lookupService.organization() });
  protected readonly companyOptions = computed(() =>
    options(safeValue(this.lookups)?.companies ?? [], (c) => c.name),
  );
  /** Branches and departments of the chosen company only (all when no company is chosen). */
  protected readonly branchOptions = computed(() => {
    const company = this.query.filters().companyId ?? null;
    const branches = safeValue(this.lookups)?.branches ?? [];
    return options(
      company ? branches.filter((b) => b.companyId === company) : branches,
      (b) => b.name,
    );
  });
  protected readonly departmentOptions = computed(() => {
    const company = this.query.filters().companyId ?? null;
    const departments = safeValue(this.lookups)?.departments ?? [];
    return options(
      company ? departments.filter((d) => d.companyId === company) : departments,
      (d) => d.name,
    );
  });
  protected readonly statusOptions = EMPLOYMENT_STATUSES;
  protected readonly typeOptions = EMPLOYMENT_TYPES;

  // ---- Summary ------------------------------------------------------------------

  /** Head counts beside the title (whole organization, not the current filters). */
  protected readonly counts = rxResource({
    stream: () => {
      const total = (status: EmploymentStatus | null) =>
        this.employeesApi
          .query({
            pageIndex: 0,
            pageSize: 1,
            filters: status ? { employmentStatus: status } : {},
          })
          .pipe(map((page) => page.total));
      return forkJoin(SUMMARY.map((item) => total(item.status))).pipe(catchError(() => of(null)));
    },
  });

  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const totals = safeValue(this.counts);
    return SUMMARY.map((item, i) => ({
      label: item.label,
      value: totals ? totals[i] : null,
      tone: item.tone,
      filter: item.status ?? 'all',
    }));
  });
  /** The count matching the applied Status filter (not the edits open in the filter drawer). */
  protected readonly summaryFilter = computed(
    () => this.query.request().filters?.employmentStatus ?? 'all',
  );

  // ---- Filters ------------------------------------------------------------------

  /** Removable chips describing every applied filter (not the edits open in the filter drawer). */
  protected readonly activeChips = computed(() => {
    const request = this.query.request();
    return this.chipsFor(request.filters ?? {}, request.search ?? '');
  });
  /** Number of filters set in the drawer (not the search term or the joining dates). */
  protected readonly filterCount = computed(() => {
    const f = this.query.filters();
    return DRAWER_FILTERS.filter((key) => f[key] !== null && f[key] !== undefined && f[key] !== '')
      .length;
  });

  private chipsFor(f: Partial<EmployeeFilter>, term: string): FilterChip[] {
    const labelOf = (opts: { value: unknown; label: string }[], v: unknown) =>
      opts.find((o) => o.value === v)?.label ?? String(v);
    const chips: FilterChip[] = [];
    if (term) chips.push({ key: 'search', name: 'Search', label: term });
    if (f.employmentStatus)
      chips.push({
        key: 'employmentStatus',
        name: 'Status',
        label: this.statusLabel(f.employmentStatus),
      });
    if (f.companyId)
      chips.push({
        key: 'companyId',
        name: 'Company',
        label: labelOf(this.companyOptions(), f.companyId),
      });
    if (f.departmentId)
      chips.push({
        key: 'departmentId',
        name: 'Department',
        label: labelOf(this.departmentOptions(), f.departmentId),
      });
    if (f.branchId)
      chips.push({
        key: 'branchId',
        name: 'Branch',
        label: labelOf(this.branchOptions(), f.branchId),
      });
    if (f.employmentType)
      chips.push({ key: 'employmentType', name: 'Type', label: f.employmentType });
    if (f.joiningFrom)
      chips.push({ key: 'joiningFrom', name: 'Joined from', label: f.joiningFrom });
    if (f.joiningTo) chips.push({ key: 'joiningTo', name: 'Joined to', label: f.joiningTo });
    return chips;
  }

  // ---- Joined date (toolbar) ----------------------------------------------------

  protected readonly joinPeriods = JOIN_PERIODS;
  /** The applied joining dates (a new value only when a date changes). */
  private readonly joinDates = computed<DateRange>(
    () => ({
      from: this.query.filters().joiningFrom ?? null,
      to: this.query.filters().joiningTo ?? null,
    }),
    { equal: (a, b) => a.from === b.from && a.to === b.to },
  );
  /**
   * The Joined choice shown: the preset the dates match, else a custom range. "Custom range"
   * stays chosen while its dates change, so the calendar field does not vanish.
   */
  protected readonly joinPeriod = linkedSignal<DateRange, JoinPeriod>({
    source: this.joinDates,
    computation: ({ from, to }, previous) => {
      if (!from && !to) return 'all';
      if (previous?.value === 'custom') return 'custom';
      const preset = (['year', '12m', 'pre2020'] as const).find((p) => {
        const range = joinRange(p);
        return range.from === from && range.to === to;
      });
      return preset ?? 'custom';
    },
  });

  // ---- Page data ----------------------------------------------------------------

  protected readonly page = rxResource({
    params: () => this.query.request(),
    stream: ({ params }) => this.employeesApi.query(params),
  });
  /** Keeps the previous page visible while the next one loads. */
  protected readonly result = linkedSignal<
    PagedResult<EmployeeListItem> | undefined,
    PagedResult<EmployeeListItem> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly items = computed(() => this.result()?.items ?? []);
  protected readonly total = computed(() => this.result()?.total ?? 0);
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
  /** True while the list or the head counts are loading. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.counts.isLoading());

  /** The Refresh button: reads the list and the head counts again, keeping filters and selection. */
  protected refreshData(): void {
    this.page.reload();
    this.counts.reload();
  }

  // ---- Selection ----------------------------------------------------------------

  /** Selected employees by id (kept across pages). */
  protected readonly selected = signal<ReadonlyMap<number, EmployeeListItem>>(new Map());
  protected readonly selectedCount = computed(() => this.selected().size);
  protected readonly allOnPageSelected = computed(
    () => this.items().length > 0 && this.items().every((e) => this.selected().has(e.id)),
  );
  protected readonly someOnPageSelected = computed(
    () => !this.allOnPageSelected() && this.items().some((e) => this.selected().has(e.id)),
  );

  constructor() {
    effect(() => {
      const term = this.search();
      if (term !== undefined && term !== this.query.search()) {
        this.query.setSearch(term);
      }
    });
    // After a change on the last page the service clamps the index; follow it.
    effect(() => {
      const value = safeValue(this.page);
      if (value && value.pageIndex !== this.query.pageIndex()) {
        this.query.pageIndex.set(value.pageIndex);
      }
    });
  }

  // ---- Template helpers ---------------------------------------------------------

  protected statusLabel(status: EmploymentStatus): string {
    return STATUS_LABELS[status] ?? status;
  }

  protected statusTone(status: EmploymentStatus): string {
    switch (status) {
      case 'Active':
        return 'success';
      case 'Probation':
      case 'On Leave':
        return 'warning';
      case 'Suspended':
      case 'Terminated':
        return 'danger';
      default:
        return 'muted';
    }
  }

  protected typeTone(type: EmploymentType): string {
    return type.toLowerCase().replace(/[^a-z]+/g, '-');
  }

  protected tenure(row: EmployeeListItem): string {
    return formatTenure(row.joiningDate, todayIso());
  }

  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');
  }

  /** Photo URLs that failed to load (gone, or not served to this user): the initials show instead. */
  private readonly brokenPhotos = signal<ReadonlySet<string>>(new Set());

  protected showPhoto(url: string | null): boolean {
    return !!url && !this.brokenPhotos().has(url);
  }

  protected photoFailed(url: string | null): void {
    if (url) {
      this.brokenPhotos.update((urls) => new Set(urls).add(url));
    }
  }

  protected avatarColor(name: string): string {
    let hash = 0;
    for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
  }

  protected sortState(key: string): 'ascending' | 'descending' | 'none' {
    const sort = this.query.sort();
    if (sort.active !== key || !sort.direction) return 'none';
    return sort.direction === 'asc' ? 'ascending' : 'descending';
  }

  protected sortBy(key: string): void {
    const sort = this.query.sort();
    const next: SortState =
      sort.active === key && sort.direction === 'asc'
        ? { active: key, direction: 'desc' }
        : { active: key, direction: 'asc' };
    this.query.setSort(next);
  }

  // ---- Filter actions -----------------------------------------------------------

  protected setFilter<K extends keyof EmployeeFilter>(
    key: K,
    value: EmployeeFilter[K] | null,
  ): void {
    this.query.setFilter(key, value === '' ? null : value);
  }

  /** Choosing a company clears a branch or department of another company. */
  protected setCompany(companyId: number | null): void {
    this.setFilter('companyId', companyId);
    const lookups = safeValue(this.lookups);
    if (!companyId || !lookups) return;
    const f = this.query.filters();
    if (f.branchId && lookups.branches.find((b) => b.id === f.branchId)?.companyId !== companyId) {
      this.setFilter('branchId', null);
    }
    if (
      f.departmentId &&
      lookups.departments.find((d) => d.id === f.departmentId)?.companyId !== companyId
    ) {
      this.setFilter('departmentId', null);
    }
  }

  protected setStatus(status: EmploymentStatus | null): void {
    this.setFilter('employmentStatus', status);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as EmploymentStatus));
  }

  /** A Joined preset sets the joining dates; "Custom range" opens the calendar on the dates set. */
  protected setJoinPeriod(period: JoinPeriod): void {
    if (period !== 'custom') {
      const { from, to } = joinRange(period);
      this.setFilter('joiningFrom', from);
      this.setFilter('joiningTo', to);
    }
    this.joinPeriod.set(period);
  }

  /** From the Joined calendar (custom range). */
  protected setJoinRange({ from, to }: DateRange): void {
    this.setFilter('joiningFrom', from);
    this.setFilter('joiningTo', to);
  }

  /** The drawer's "Clear all": its own filters only (the search and the dates stay). */
  protected clearDrawerFilters(): void {
    for (const key of DRAWER_FILTERS) this.setFilter(key, null);
  }

  protected removeChip(key: string): void {
    if (key === 'search') this.query.setSearch('');
    else this.setFilter(key as keyof EmployeeFilter, null);
  }

  protected value<K extends keyof EmployeeFilter>(key: K): EmployeeFilter[K] | null {
    return (this.query.filters()[key] ?? null) as EmployeeFilter[K] | null;
  }

  // ---- Selection actions --------------------------------------------------------

  protected isSelected(row: EmployeeListItem): boolean {
    return this.selected().has(row.id);
  }

  protected toggle(row: EmployeeListItem): void {
    this.selected.update((current) => {
      const next = new Map(current);
      if (next.has(row.id)) next.delete(row.id);
      else next.set(row.id, row);
      return next;
    });
  }

  protected togglePage(): void {
    const selectAll = !this.allOnPageSelected();
    this.selected.update((current) => {
      const next = new Map(current);
      for (const row of this.items()) {
        if (selectAll) next.set(row.id, row);
        else next.delete(row.id);
      }
      return next;
    });
  }

  protected clearSelection(): void {
    this.selected.set(new Map());
  }

  /** CSV of the selected employees (only the columns shown in the list). */
  protected exportSelected(): void {
    const rows = [...this.selected().values()].map((e) => [
      e.employeeCode,
      e.fullName,
      e.workEmail,
      e.positionTitle,
      e.departmentName,
      e.branchName,
      e.employmentType,
      e.joiningDate,
      e.employmentStatus,
    ]);
    const csv = toCsv(
      [
        'Code',
        'Name',
        'Work email',
        'Position',
        'Department',
        'Branch',
        'Type',
        'Joined',
        'Status',
      ],
      rows,
    );
    downloadCsv(`employees-selected-${todayIso()}.csv`, csv);
  }

  /** mailto: link addressed (Bcc) to the selected employees' work emails. */
  protected readonly mailtoSelected = computed(() => {
    const emails = [...this.selected().values()].map((e) => e.workEmail).filter(Boolean);
    return `mailto:?bcc=${encodeURIComponent(emails.join(','))}`;
  });

  // ---- Navigation / export ------------------------------------------------------

  /** Exports the employees matching the current search and filters (server-side, not just this page). */
  protected openExport(): void {
    const labelOf = (opts: { value: unknown; label: string }[], value: unknown) =>
      opts.find((o) => o.value === value)?.label ?? String(value);
    const summary: string[] = [];
    const f = this.query.filters();
    if (f.companyId) summary.push(`Company: ${labelOf(this.companyOptions(), f.companyId)}`);
    if (f.departmentId)
      summary.push(`Department: ${labelOf(this.departmentOptions(), f.departmentId)}`);
    if (f.branchId) summary.push(`Branch: ${labelOf(this.branchOptions(), f.branchId)}`);
    if (f.employmentStatus) summary.push(`Status: ${f.employmentStatus}`);
    if (f.employmentType) summary.push(`Type: ${f.employmentType}`);
    if (f.joiningFrom) summary.push(`Joined from: ${f.joiningFrom}`);
    if (f.joiningTo) summary.push(`Joined to: ${f.joiningTo}`);
    this.excelExport
      .open({
        moduleCode: 'employees',
        search: this.query.search() || undefined,
        filters: { ...f },
        filterSummary: summary,
      })
      .subscribe();
  }

  protected openProfile(row: EmployeeListItem): void {
    this.router.navigate(['/employees', row.id]);
  }
}
