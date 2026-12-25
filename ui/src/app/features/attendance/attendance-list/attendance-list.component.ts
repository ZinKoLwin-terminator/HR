import { formatDate } from '@angular/common';
import {
  Component,
  LOCALE_ID,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { PagedResult } from '../../../core/models/common.models';
import {
  AttendanceFilter,
  AttendanceListItem,
  AttendanceRecordSummary,
  AttendanceSource,
  ATTENDANCE_SOURCES,
  AttendanceStatus,
} from '../../../core/models/attendance.models';
import { AttendanceRecordDataService } from '../../../core/services/data/attendance-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { DateRange } from '../../../shared/utilities/date-presets';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { ExcelActionsComponent } from '../../../shared/components/excel/excel-actions.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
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
import { parseIsoDate } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  AttendanceListMode,
  DELAYS,
  PERIODS,
  PeriodKey,
  StatusTone,
  delayRatio,
  lateAfter,
  periodRange,
  shiftHours,
  shortDuration,
  sourcesText,
  statusLabel,
  statusTone,
} from './attendance-list.utils';
import { openAttendanceRecord } from './attendance-record-dialog.component';

export type { AttendanceListMode } from './attendance-list.utils';

/** Rows per page at first. */
const PAGE_SIZE = 10;

/** Records open on today, Late & early on the last 14 days (a pattern needs a few days). */
function defaultPeriod(records: boolean): PeriodKey {
  return records ? 'today' : '14d';
}
/** Order of the status choices: attended first, then the days nobody worked (as in the design). */
const CHIP_ORDER: readonly AttendanceStatus[] = [
  'Present',
  'Late',
  'Half Day',
  'On Leave',
  'Absent',
  'Holiday',
  'Weekend',
];

interface Row {
  item: AttendanceListItem;
  dateText: string;
  hours: string;
  worked: string;
  overtime: string;
  status: string;
  tone: StatusTone;
  lateAfter: string;
  late: string;
  early: string;
  ratio: number;
  label: string;
  /** How the times were made ("Fingerprint → Mobile"), empty without a check-in. */
  sources: string;
}

interface StatusOption {
  status: AttendanceStatus | null;
  label: string;
}

/**
 * Attendance records (`all`) and the Late & early lists (`late` / `early`): page header with the
 * counts, a list card whose toolbar holds the search and the period (the other filters are in the
 * Filter drawer: status or exception and delay, company, department, source) and Export, a table of
 * the day records and a pager. Late & early switches the view with the Exception filter
 * (`modeChange`). A row opens the record dialog.
 */
@Component({
  selector: 'app-attendance-list',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    AvatarComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    ExcelActionsComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    PeriodFilterComponent,
    SearchFieldComponent,
  ],
  templateUrl: './attendance-list.component.html',
  styleUrls: ['./attendance-tones.scss', './attendance-list.component.scss'],
})
export class AttendanceListComponent {
  readonly mode = input<AttendanceListMode>('all');
  /** Late & early: the exception the user picked. */
  readonly modeChange = output<'late' | 'early'>();

  private readonly api = inject(AttendanceRecordDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly dialog = inject(MatDialog);
  private readonly locale = inject(LOCALE_ID);

  protected readonly delays = DELAYS;
  protected readonly isRecords = computed(() => this.mode() === 'all');

  // ---- Filters -----------------------------------------------------------------------
  protected readonly search = signal('');
  protected readonly periods = PERIODS;
  /** A preset, or `custom` (the calendar); back to the view's default (`defaultPeriod`) on a change. */
  protected readonly period = linkedSignal<boolean, PeriodKey | 'custom'>({
    source: this.isRecords,
    computation: (records) => defaultPeriod(records),
  });
  /** The dates picked on the calendar while the period is `custom`. */
  protected readonly customRange = signal(periodRange('today'));
  /** The inclusive dates the list, the counts and the export use. */
  protected readonly range = computed(() => {
    const period = this.period();
    return period === 'custom' ? this.customRange() : periodRange(period);
  });
  protected readonly companyId = signal<number | null>(null);
  protected readonly departmentId = signal<number | null>(null);
  protected readonly status = signal<AttendanceStatus | null>(null);
  protected readonly workingDaysOnly = signal(true);
  /** Only records with a time made through this source (any view). */
  protected readonly source = signal<AttendanceSource | null>(null);
  protected readonly sources = ATTENDANCE_SOURCES;
  protected readonly delay = signal(0);
  /** Back to the first page whenever the view or a filter changes. */
  protected readonly pageIndex = linkedSignal({
    source: () => [
      this.mode(),
      this.search(),
      this.range(),
      this.companyId(),
      this.departmentId(),
      this.status(),
      this.workingDaysOnly(),
      this.source(),
      this.delay(),
    ],
    computation: () => 0,
  });
  protected readonly pageSize = signal(PAGE_SIZE);

  private readonly organization = rxResource({
    stream: () => this.lookupService.organization(),
  });
  protected readonly companies = computed(() =>
    [...(safeValue(this.organization)?.companies ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
  );
  /** Departments of the chosen company (all of them when none is chosen). */
  protected readonly departments = computed(() => {
    const companyId = this.companyId();
    return [...(safeValue(this.organization)?.departments ?? [])]
      .filter((d) => companyId === null || d.companyId === companyId)
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  /** The applied filters, as the list request and the Excel export use them. */
  protected readonly filters = computed<Partial<AttendanceFilter>>(() => {
    const mode = this.mode();
    const delay = this.delay() || null;
    return {
      ...this.range(),
      companyId: this.companyId(),
      departmentId: this.departmentId(),
      status: mode === 'all' ? this.status() : null,
      workingDaysOnly: mode === 'all' && this.workingDaysOnly() ? true : null,
      lateOnly: mode === 'late' ? true : null,
      earlyOnly: mode === 'early' ? true : null,
      minLateMinutes: mode === 'late' ? delay : null,
      minEarlyMinutes: mode === 'early' ? delay : null,
      source: this.source(),
    };
  });

  /** Something differs from the defaults (offers Clear filters when nothing is found). */
  protected readonly hasFilters = computed(
    () =>
      !!this.search() ||
      this.period() !== defaultPeriod(this.isRecords()) ||
      this.companyId() !== null ||
      this.departmentId() !== null ||
      this.source() !== null ||
      (this.isRecords() && (this.status() !== null || !this.workingDaysOnly())) ||
      (!this.isRecords() && this.delay() !== 0),
  );

  protected readonly excelSummary = computed(() => {
    const { dateFrom, dateTo } = this.range();
    const day = (iso: string) => formatDate(parseIsoDate(iso), 'dd/MM/yyyy', this.locale);
    const dates = dateFrom === dateTo ? day(dateFrom) : `${day(dateFrom)} – ${day(dateTo)}`;
    const preset = PERIODS.find((p) => p.key === this.period() && p.key !== 'custom');
    const summary = [`Period: ${preset ? `${preset.label} (${dates})` : dates}`];
    const company = this.companies().find((c) => c.id === this.companyId());
    if (company) summary.push(`Company: ${company.name}`);
    const department = this.departments().find((d) => d.id === this.departmentId());
    if (department) summary.push(`Department: ${department.name}`);
    if (this.source()) summary.push(`Source: ${this.source()}`);
    if (this.mode() === 'all') {
      if (this.status()) summary.push(`Status: ${statusLabel(this.status()!)}`);
      if (this.workingDaysOnly()) summary.push('Days off and holidays hidden');
    } else {
      summary.push(this.mode() === 'late' ? 'Late arrivals' : 'Early departures');
      const delay = DELAYS.find((d) => d.minutes === this.delay());
      if (delay && delay.minutes) summary.push(`Delay: ${delay.label}`);
    }
    return summary;
  });

  // ---- Data --------------------------------------------------------------------------------
  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: this.pageSize(),
      search: this.search(),
      filters: this.filters(),
      sort: {
        active:
          this.mode() === 'late'
            ? 'lateMinutes'
            : this.mode() === 'early'
              ? 'earlyLeaveMinutes'
              : 'date',
        direction: 'desc' as const,
      },
    }),
    stream: ({ params }) => this.api.query(params),
  });
  protected readonly result = linkedSignal<
    PagedResult<AttendanceListItem> | undefined,
    PagedResult<AttendanceListItem> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  /** Counts of the summary and the filter choices; ignores the status and delay. */
  protected readonly summary = rxResource({
    params: () => ({
      search: this.search(),
      filters: {
        ...this.range(),
        companyId: this.companyId(),
        departmentId: this.departmentId(),
        workingDaysOnly: this.isRecords() && this.workingDaysOnly() ? true : null,
        source: this.source(),
      },
    }),
    stream: ({ params }) => this.api.summarize(params),
  });
  private readonly counts = linkedSignal<
    AttendanceRecordSummary | undefined,
    AttendanceRecordSummary | undefined
  >({
    source: () => safeValue(this.summary),
    computation: (value, previous) => value ?? previous?.value,
  });
  /** True while the list or the counts are loading. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.summary.isLoading());

  protected readonly total = computed(() => this.result()?.total ?? 0);
  /** Plural noun of the rows, for the pager. */
  protected readonly itemsLabel = computed(() => {
    switch (this.mode()) {
      case 'late':
        return 'late arrivals';
      case 'early':
        return 'early departures';
      default:
        return 'records';
    }
  });

  /** The summary counts, or undefined until they arrive or when they fail. */
  private readonly summaryCounts = computed(() =>
    this.summary.error() ? undefined : this.counts(),
  );

  /** Late & early: the Exception filter's choices, with their counts. */
  protected readonly views = computed(() => {
    const s = this.summaryCounts();
    const label = (text: string, n: number | undefined) =>
      n === undefined ? text : `${text} (${n})`;
    return [
      { view: 'late' as const, label: label('Late arrivals', s?.late) },
      { view: 'early' as const, label: label('Early departures', s?.early) },
    ];
  });

  /** Counts beside the title. */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const s = this.summaryCounts();
    const people = (n: number | undefined) =>
      n === undefined ? '' : `${n} ${n === 1 ? 'person' : 'people'}`;
    if (!this.isRecords()) {
      return [
        {
          label: 'Late arrivals',
          value: s?.late,
          tone: 'warning',
          hint: people(s?.latePeople),
          filter: 'late',
        },
        {
          label: 'Early departures',
          value: s?.early,
          tone: 'danger',
          hint: people(s?.earlyPeople),
          filter: 'early',
        },
      ];
    }
    const count = (status: AttendanceStatus) =>
      s ? (s.statusCounts.find((c) => c.status === status)?.count ?? 0) : undefined;
    // Without the summary, the list total counts every record while no status is chosen.
    const total = s ? s.total : this.result() && this.status() === null ? this.total() : undefined;
    return [
      { label: 'Total records', value: total, tone: 'primary', filter: 'all' },
      { label: 'Present', value: count('Present'), tone: 'success', filter: 'Present' },
      { label: 'Late', value: count('Late'), tone: 'warning', filter: 'Late' },
      { label: 'Absent', value: count('Absent'), tone: 'danger', filter: 'Absent' },
    ];
  });

  /**
   * "All" and one choice per status with records, each with its count from the summary. Until the
   * summary arrives, or when it fails (an API without `/summary`), only "All" is offered, counted
   * with the list total (plus the selected status, if any, counted the same way, so it can be
   * cleared).
   */
  protected readonly statusOptions = computed<StatusOption[]>(() => {
    const s = this.summaryCounts();
    const selected = this.status();
    const listTotal = this.result() ? this.total() : null;
    const option = (status: AttendanceStatus | null, text: string, count: number | null) => ({
      status,
      label: count === null ? text : `${text} (${count})`,
    });
    if (!s) {
      const all = option(null, 'All', selected === null ? listTotal : null);
      return selected ? [all, option(selected, statusLabel(selected), listTotal)] : [all];
    }
    const order = (status: AttendanceStatus) => CHIP_ORDER.indexOf(status);
    const options = s.statusCounts
      .filter((c) => c.count > 0)
      .sort((a, b) => order(a.status) - order(b.status))
      .map((c) => option(c.status, statusLabel(c.status), c.count));
    if (selected && !options.some((o) => o.status === selected)) {
      options.push(option(selected, statusLabel(selected), 0));
    }
    return [option(null, 'All', s.total), ...options];
  });

  /** Filters in the Filter drawer that differ from the defaults (search and period excluded). */
  protected readonly filterCount = computed(
    () =>
      [this.companyId(), this.departmentId(), this.source()].filter((v) => v !== null).length +
      (this.isRecords()
        ? (this.status() !== null ? 1 : 0) + (this.workingDaysOnly() ? 0 : 1)
        : this.delay() !== 0
          ? 1
          : 0),
  );

  /** The drawer's applied filters, under the title. */
  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const company = this.companies().find((c) => c.id === this.companyId());
    if (company) chips.push({ key: 'company', name: 'Company', label: company.name });
    const department = this.departments().find((d) => d.id === this.departmentId());
    if (department) chips.push({ key: 'department', name: 'Department', label: department.name });
    const source = this.source();
    if (source) chips.push({ key: 'source', name: 'Source', label: source });
    if (this.isRecords()) {
      const status = this.status();
      if (status) chips.push({ key: 'status', name: 'Status', label: statusLabel(status) });
      if (!this.workingDaysOnly()) {
        chips.push({ key: 'daysOff', name: 'Days off & holidays', label: 'Shown' });
      }
    } else {
      const delay = DELAYS.find((d) => d.minutes === this.delay());
      if (delay && delay.minutes) chips.push({ key: 'delay', name: 'Delay', label: delay.label });
    }
    return chips;
  });

  protected readonly rows = computed<Row[]>(() =>
    (this.result()?.items ?? []).map((item) => {
      const dateText = formatDate(parseIsoDate(item.date), 'EEE, d MMM', this.locale);
      const late = shortDuration(item.lateMinutes);
      const early = shortDuration(item.earlyLeaveMinutes);
      const extra =
        this.mode() === 'late'
          ? `, ${late} late`
          : this.mode() === 'early'
            ? `, left ${early} early`
            : `, ${statusLabel(item.status)}`;
      return {
        item,
        dateText,
        hours: shiftHours(item),
        worked: shortDuration(item.workedMinutes),
        overtime: shortDuration(item.overtimeMinutes),
        status: statusLabel(item.status),
        tone: statusTone(item.status),
        lateAfter: lateAfter(item),
        late,
        early,
        ratio: delayRatio(this.mode() === 'early' ? item.earlyLeaveMinutes : item.lateMinutes),
        label: `Open attendance of ${item.employeeName} on ${dateText}${extra}`,
        sources: sourcesText(item),
      };
    }),
  );

  protected readonly title = computed(() =>
    this.isRecords() ? 'Attendance records' : 'Late arrivals & early departures',
  );
  protected readonly description = computed(() =>
    this.isRecords()
      ? 'Daily check-in and check-out for every scheduled employee.'
      : 'Arrivals after the grace period and departures before the end of the shift.',
  );
  protected readonly emptyTitle = computed(() =>
    this.mode() === 'late'
      ? 'No late arrivals found'
      : this.mode() === 'early'
        ? 'No early departures found'
        : 'No attendance records found',
  );
  protected readonly skeleton = [0, 1, 2, 3, 4];

  // ---- Actions ----------------------------------------------------------------------------
  protected selectView(view: 'late' | 'early'): void {
    if (view !== this.mode()) this.modeChange.emit(view);
  }

  /**
   * A summary count was chosen: the Status filter on the records, or the exception on Late & early
   * (which always shows one, so choosing the current one again changes nothing).
   */
  protected onSummaryFilter(value: string | null): void {
    if (this.isRecords()) {
      this.status.set(value === null || value === 'all' ? null : (value as AttendanceStatus));
    } else if (value === 'late' || value === 'early') {
      this.selectView(value);
    }
  }

  /** Choosing a company drops a department of another company. */
  protected setCompany(id: number | null): void {
    this.companyId.set(id);
    const department = safeValue(this.organization)?.departments.find(
      (d) => d.id === this.departmentId(),
    );
    if (id !== null && department && department.companyId !== id) this.departmentId.set(null);
  }

  protected setDepartment(id: number | null): void {
    this.departmentId.set(id);
  }

  /** "Custom range" starts the calendar on the dates shown so far. */
  protected setPeriod(choice: PeriodKey | 'custom'): void {
    if (choice === 'custom') this.customRange.set(this.range());
    this.period.set(choice);
  }

  /** From the calendar (custom period). */
  protected setRange({ from, to }: DateRange): void {
    if (from && to) this.customRange.set({ dateFrom: from, dateTo: to });
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** The Refresh button: reads the list and the counts again, keeping search, filters and page. */
  protected refreshData(): void {
    this.page.reload();
    this.summary.reload();
  }

  protected removeChip(key: string): void {
    if (key === 'company') this.setCompany(null);
    if (key === 'department') this.departmentId.set(null);
    if (key === 'source') this.source.set(null);
    if (key === 'status') this.status.set(null);
    if (key === 'daysOff') this.workingDaysOnly.set(true);
    if (key === 'delay') this.delay.set(0);
  }

  /** Back to the drawer's defaults; the search and the period stay. */
  protected clearDrawer(): void {
    this.companyId.set(null);
    this.departmentId.set(null);
    this.source.set(null);
    this.status.set(null);
    this.workingDaysOnly.set(true);
    this.delay.set(0);
  }

  /** Everything back to the defaults, the search and the period included. */
  protected clear(): void {
    this.search.set('');
    this.period.set(defaultPeriod(this.isRecords()));
    this.clearDrawer();
  }

  protected open(row: Row): void {
    openAttendanceRecord(this.dialog, row.item);
  }

  protected onRowKey(event: Event, row: Row): void {
    event.preventDefault();
    this.open(row);
  }
}
