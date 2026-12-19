import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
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
import { FilterChipsComponent } from '../../../shared/components/filter-chips/filter-chips.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { ISO_DATE_FORMATS, IsoDateAdapter } from '../../../shared/forms/iso-date-adapter';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { downloadCsv, toCsv } from '../../../shared/utilities/csv';
import { addMonths, formatTenure, todayIso } from '../../../shared/utilities/date.util';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';

type View = 'table' | 'cards';

/** Summary cards above the list; each one is also a status filter. */
const STAT_CARDS: { status: EmploymentStatus | null; label: string; icon: string; tone: string }[] =
  [
    { status: null, label: 'All employees', icon: 'group', tone: 'neutral' },
    { status: 'Active', label: 'Active', icon: 'check_circle', tone: 'success' },
    { status: 'Probation', label: 'On probation', icon: 'schedule', tone: 'warning' },
    { status: 'Resigned', label: 'Resigned', icon: 'logout', tone: 'muted' },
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
  host: { class: 'apex-workspace' },
  imports: [
    AppDatePipe,
    FilterChipsComponent,
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule,
    PageHeaderComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
  ],
  providers: [
    { provide: DateAdapter, useClass: IsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ISO_DATE_FORMATS },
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
  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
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

  // ---- Summary cards ------------------------------------------------------------

  /** Head counts for the summary cards (whole organization, not the current filters). */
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
      return forkJoin(STAT_CARDS.map((card) => total(card.status))).pipe(
        catchError(() => of(null)),
      );
    },
  });

  protected readonly statCards = computed(() => {
    const totals = safeValue(this.counts);
    const current = this.query.filters().employmentStatus ?? null;
    return STAT_CARDS.map((card, i) => ({
      ...card,
      count: totals ? totals[i] : null,
      selected: card.status === current,
    }));
  });

  // ---- Filters ------------------------------------------------------------------

  /** Removable chips describing every applied filter (not the edits open in the filter drawer). */
  protected readonly activeChips = computed(() => {
    const request = this.query.request();
    return this.chipsFor(request.filters ?? {}, request.search ?? '');
  });
  /** Number of filters set in the drawer (excluding the search term). */
  protected readonly filterCount = computed(() => this.chipsFor(this.query.filters(), '').length);

  private chipsFor(f: Partial<EmployeeFilter>, term: string) {
    const labelOf = (opts: { value: unknown; label: string }[], v: unknown) =>
      opts.find((o) => o.value === v)?.label ?? String(v);
    const chips: { key: keyof EmployeeFilter | 'search'; name: string; label: string }[] = [];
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

  protected readonly joinPresets = [
    { id: 'year', label: 'This year' },
    { id: '12m', label: 'Last 12 months' },
    { id: 'pre2020', label: 'Before 2020' },
  ] as const;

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

  /** "1–8" of the current page. */
  protected readonly range = computed(() => {
    const total = this.total();
    if (!total) return '0';
    const from = this.query.pageIndex() * this.query.pageSize() + 1;
    const to = Math.min(total, from + this.items().length - 1);
    return `${from}–${to}`;
  });

  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.query.pageSize())),
  );

  /** Page buttons: first, last and the pages around the current one, with gaps as null. */
  protected readonly pages = computed(() => {
    const count = this.pageCount();
    const current = this.query.pageIndex();
    const wanted = new Set([0, count - 1, current - 1, current, current + 1]);
    const list: (number | null)[] = [];
    for (let i = 0; i < count; i++) {
      if (wanted.has(i)) list.push(i);
      else if (list[list.length - 1] !== null) list.push(null);
    }
    return list;
  });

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

  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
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

  /** Search as the user types, once they pause. */
  protected onSearchInput(term: string): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.query.setSearch(term.trim()), 250);
  }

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

  protected applyJoinPreset(id: 'year' | '12m' | 'pre2020'): void {
    const today = todayIso();
    if (id === 'year') {
      this.setFilter('joiningFrom', `${today.slice(0, 4)}-01-01`);
      this.setFilter('joiningTo', null);
    } else if (id === '12m') {
      this.setFilter('joiningFrom', addMonths(today, -12));
      this.setFilter('joiningTo', today);
    } else {
      this.setFilter('joiningFrom', null);
      this.setFilter('joiningTo', '2019-12-31');
    }
  }

  protected removeChip(key: string): void {
    if (key === 'search') this.query.setSearch('');
    else this.setFilter(key as keyof EmployeeFilter, null);
  }

  protected value<K extends keyof EmployeeFilter>(key: K): EmployeeFilter[K] | null {
    return (this.query.filters()[key] ?? null) as EmployeeFilter[K] | null;
  }

  // ---- Paging -------------------------------------------------------------------

  protected goToPage(index: number): void {
    const last = this.pageCount() - 1;
    this.query.onPage({
      pageIndex: Math.min(Math.max(index, 0), last),
      pageSize: this.query.pageSize(),
      length: this.total(),
    });
  }

  protected setPageSize(size: number): void {
    this.query.onPage({ pageIndex: 0, pageSize: size, length: this.total() });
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
