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
import { MatProgressBarModule } from '@angular/material/progress-bar';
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
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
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
  pageItems,
  periodRange,
  shiftHours,
  shortDuration,
  sourcesText,
  statusLabel,
  statusTone,
} from './attendance-list.utils';
import { openAttendanceRecord } from './attendance-record-dialog.component';

export type { AttendanceListMode } from './attendance-list.utils';

/** Rows per page: the records list pages by 10, the late / early lists show up to 50. */
const RECORDS_PAGE_SIZE = 10;
const EXCEPTIONS_PAGE_SIZE = 50;

/** Records open on today, Late & early on the last 14 days (a pattern needs a few days). */
function defaultPeriod(records: boolean): PeriodKey {
  return records ? 'today' : '14d';
}
/** Order of the status chips: attended first, then the days nobody worked (as in the design). */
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

interface StatusChip {
  status: AttendanceStatus | null;
  label: string;
  count: number | null;
  tone: StatusTone | null;
}

/**
 * Attendance records (`all`) and the Late & early lists (`late` / `early`): page header with
 * Export, filter bar (search, period, department, plus status chips or delay chips), a table of
 * the day records and a pager. Late & early also shows the two summary cards that switch the view
 * (`modeChange`). A row opens the record dialog.
 */
@Component({
  selector: 'app-attendance-list',
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    AvatarComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    ExcelActionsComponent,
    PageHeaderComponent,
    PeriodFilterComponent,
    SearchFieldComponent,
  ],
  templateUrl: './attendance-list.component.html',
  styleUrls: ['./attendance-tones.scss', './attendance-list.component.scss'],
})
export class AttendanceListComponent {
  readonly mode = input<AttendanceListMode>('all');
  /** Late & early: the summary card the user picked. */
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
  protected readonly pageSize = computed(() =>
    this.isRecords() ? RECORDS_PAGE_SIZE : EXCEPTIONS_PAGE_SIZE,
  );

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

  /** Something differs from the defaults (shows Clear). */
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

  /** Counts of the chips and cards; ignores the status and delay (each shows its own total). */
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

  protected readonly total = computed(() => this.result()?.total ?? 0);
  protected readonly countText = computed(() => {
    const n = this.total();
    switch (this.mode()) {
      case 'late':
        return `${n} late arrival${n === 1 ? '' : 's'}`;
      case 'early':
        return `${n} early departure${n === 1 ? '' : 's'}`;
      default:
        return `${n} record${n === 1 ? '' : 's'}`;
    }
  });

  protected readonly cards = computed(() => {
    const s = this.summary.error() ? undefined : this.counts();
    const people = (n: number | undefined) =>
      n === undefined ? '' : `${n} ${n === 1 ? 'person' : 'people'}`;
    return [
      {
        view: 'late' as const,
        title: 'Late arrivals',
        text: 'Checked in after the grace period',
        icon: 'login',
        count: s ? String(s.late) : '—',
        people: people(s?.latePeople),
      },
      {
        view: 'early' as const,
        title: 'Early departures',
        text: 'Checked out before the shift ended',
        icon: 'logout',
        count: s ? String(s.early) : '—',
        people: people(s?.earlyPeople),
      },
    ];
  });

  /**
   * "All" and one chip per status with records, each with its count from the summary. Until the
   * summary arrives, or when it fails (an API without `/summary`), only "All" is shown, counted with
   * the list total (plus the selected status, if any, counted the same way, so it can be cleared).
   */
  protected readonly statusChips = computed<StatusChip[]>(() => {
    const s = this.summary.error() ? undefined : this.counts();
    const selected = this.status();
    const listTotal = this.result() ? this.total() : null;
    const chip = (status: AttendanceStatus, count: number | null): StatusChip => ({
      status,
      label: statusLabel(status),
      count,
      tone: statusTone(status),
    });
    if (!s) {
      const all: StatusChip = {
        status: null,
        label: 'All',
        count: selected === null ? listTotal : null,
        tone: null,
      };
      return selected ? [all, chip(selected, listTotal)] : [all];
    }
    const order = (status: AttendanceStatus) => CHIP_ORDER.indexOf(status);
    const chips = s.statusCounts
      .filter((c) => c.count > 0)
      .sort((a, b) => order(a.status) - order(b.status))
      .map((c) => chip(c.status, c.count));
    if (selected && !chips.some((c) => c.status === selected)) {
      chips.push(chip(selected, 0));
    }
    return [{ status: null, label: 'All', count: s.total, tone: null }, ...chips];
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

  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.total() / this.pageSize())),
  );
  protected readonly pages = computed(() => pageItems(this.pageIndex(), this.pageCount()));
  protected readonly rangeText = computed(() => {
    const total = this.total();
    if (!total) return '';
    const from = this.pageIndex() * this.pageSize() + 1;
    const to = Math.min(total, from + this.pageSize() - 1);
    return `Showing ${from}–${to} of ${total}`;
  });
  protected readonly showPager = computed(
    () => this.total() > 0 && (this.isRecords() || this.pageCount() > 1),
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

  /** Arrow keys move between the two cards (tabs), Home / End to the first / last. */
  protected onCardKey(event: KeyboardEvent): void {
    const keys: Record<string, 'late' | 'early'> = {
      ArrowLeft: 'late',
      ArrowUp: 'late',
      Home: 'late',
      ArrowRight: 'early',
      ArrowDown: 'early',
      End: 'early',
    };
    const view = keys[event.key];
    if (!view) return;
    event.preventDefault();
    this.selectView(view);
    const list = (event.currentTarget as HTMLElement).closest('[role="tablist"]');
    list?.querySelector<HTMLElement>(`[data-view="${view}"]`)?.focus();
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

  protected goTo(index: number): void {
    if (index >= 0 && index < this.pageCount()) this.pageIndex.set(index);
  }

  protected clear(): void {
    this.search.set('');
    this.period.set(defaultPeriod(this.isRecords()));
    this.companyId.set(null);
    this.departmentId.set(null);
    this.source.set(null);
    this.status.set(null);
    this.workingDaysOnly.set(true);
    this.delay.set(0);
  }

  protected open(row: Row): void {
    openAttendanceRecord(this.dialog, row.item);
  }

  protected onRowKey(event: Event, row: Row): void {
    event.preventDefault();
    this.open(row);
  }
}
