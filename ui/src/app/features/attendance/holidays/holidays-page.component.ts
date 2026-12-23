import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { catchError, filter, of } from 'rxjs';
import { Holiday } from '../../../core/models/attendance.models';
import { Company } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import { CompanyDataService } from '../../../core/services/data/organization-data.services';
import { holidayAppliesTo } from '../../../core/utilities/holiday-scope';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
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
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { diffInDays, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  HolidayDetailsData,
  HolidayDetailsDialogComponent,
  HolidayDetailsResult,
} from './holiday-details-dialog.component';
import {
  HolidayFormData,
  HolidayFormDialogComponent,
  HolidayFormResult,
} from './holiday-form-dialog.component';
import { HolidayDateTileComponent } from './holiday-date-tile.component';
import {
  HolidayGroup,
  MONTHS,
  addDays,
  companyLabel,
  daysLabel,
  groupHolidays,
  isWorkingDay,
  rangeLabel,
  weekday,
  whenLabel,
} from './holiday-utils';

type TypeFilter = 'all' | Holiday['type'];
/** 'all', or a company id: the holidays that apply to that company (its own plus every company's). */
type CompanyFilter = 'all' | number;
type View = 'list' | 'calendar';

/** A day cell of the year calendar (null = blank before the 1st). */
interface DayCell {
  date: string;
  day: number;
  weekend: boolean;
  today: boolean;
  /** Holidays on the date: one for every company, or one per company (empty = none). */
  holidays: HolidayGroup[];
}

/**
 * Public and company holidays. They are excluded from leave day counts, working days and payroll
 * for the employees they apply to (a company holiday only for that company's staff). A date holds
 * one holiday for every company, or one per company.
 */
@Component({
  selector: 'app-holidays-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
    HolidayDateTileComponent,
  ],
  templateUrl: './holidays-page.component.html',
  styleUrl: './holidays-page.component.scss',
})
export class HolidaysPageComponent {
  private readonly holidaysApi = inject(HolidayDataService);
  private readonly companiesApi = inject(CompanyDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  /** Description shown under the title (holidays do not count as leave or payable working days). */
  readonly description = "Holidays aren't counted as leave days or payable working days.";

  // Changing the calendar needs attendance:Edit on the server (Create is for the employee's own
  // punches). UX only; the server enforces.
  protected readonly canEdit = computed(() => this.permissions.can('attendance:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('attendance:Delete'));

  protected readonly today = todayIso();
  protected readonly year = signal(Number(this.today.slice(0, 4)));
  protected readonly search = signal('');
  protected readonly type = signal<TypeFilter>('all');
  protected readonly company = signal<CompanyFilter>('all');
  protected readonly view = signal<View>('list');

  /** The Type filter's choices ("All" is the empty choice). */
  protected readonly typeOptions: Holiday['type'][] = ['Public', 'Company'];
  protected readonly weekLetters = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  protected readonly holidays = rxResource({ stream: () => this.holidaysApi.getAll() });
  protected readonly errorText = computed(() =>
    this.holidays.error() ? errorMessage(this.holidays.error()) : '',
  );

  /** For company names only: empty when the role cannot list companies (names then fall back). */
  private readonly companies = rxResource({
    stream: () => this.companiesApi.getAll().pipe(catchError(() => of([] as Company[]))),
  });
  private readonly companyNames = computed(
    () => new Map((safeValue(this.companies) ?? []).map((c) => [c.id, c.name])),
  );
  /** Company filter choices: active companies plus any a holiday is for. */
  protected readonly companyOptions = computed(() => {
    const used = new Set(this.groups().map((g) => g.companyId));
    return (safeValue(this.companies) ?? [])
      .filter((c) => c.status === 'Active' || used.has(c.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({ id: c.id, name: c.name }));
  });

  /** Every holiday (all years): consecutive days with the same name, type and company grouped. */
  private readonly groups = computed(() => groupHolidays(safeValue(this.holidays) ?? []));

  /** Holidays that touch the selected year. */
  protected readonly yearGroups = computed(() => {
    const year = String(this.year());
    return this.groups().filter((g) => g.start.startsWith(year) || g.end.startsWith(year));
  });

  /** After the search and type filters. */
  protected readonly visible = computed(() => {
    const term = this.search().trim().toLowerCase();
    const type = this.type();
    const company = this.company();
    return this.yearGroups().filter(
      (g) =>
        (type === 'all' || g.type === type) &&
        (company === 'all' || holidayAppliesTo(g, company)) &&
        (!term || g.name.toLowerCase().includes(term)),
    );
  });

  /** Every holiday by date (unfiltered): decides whether another company holiday fits a date. */
  private readonly allByDate = computed(() => byDate(this.groups()));

  /** List view: months that have holidays. */
  protected readonly months = computed(() => {
    const byMonth = new Map<number, HolidayGroup[]>();
    for (const g of this.visible()) {
      const month = Number(g.start.slice(5, 7)) - 1;
      byMonth.set(month, [...(byMonth.get(month) ?? []), g]);
    }
    return [...byMonth.entries()]
      .sort(([a], [b]) => a - b)
      .map(([month, groups]) => ({ month, name: MONTHS[month], groups }));
  });

  /** Summary cards. */
  protected readonly summary = computed(() => {
    const year = String(this.year());
    const days = this.yearGroups()
      .flatMap((g) => g.days)
      .filter((d) => d.date.startsWith(year));
    const next = this.groups().find((g) => g.end >= this.today) ?? null;
    return {
      holidays: this.yearGroups().length,
      daysOff: days.length,
      workingDays: days.filter((d) => isWorkingDay(d.date)).length,
      next,
      nextIn: next
        ? next.start <= this.today
          ? 'Today'
          : diffInDays(this.today, next.start) === 1
            ? 'Tomorrow'
            : `in ${diffInDays(this.today, next.start)} days`
        : '',
    };
  });

  /** Counts beside the title (the year's holidays, whatever the filters), then the next holiday. */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const sum = this.summary();
    const next = sum.next;
    return [
      { label: `Holidays in ${this.year()}`, value: sum.holidays, tone: 'primary' },
      { label: 'Days off', value: sum.daysOff, tone: 'info' },
      { label: 'On working days', value: sum.workingDays, tone: 'neutral' },
      {
        label: 'Next holiday',
        value: next ? `${next.name} · ${sum.nextIn}` : 'None planned',
        tone: 'success',
        hint: next
          ? `${rangeLabel(next.start, next.end)}${next.type === 'Company' ? ` · ${this.companyOf(next)}` : ''}`
          : '',
      },
    ];
  });

  /** Filters in the Filter drawer that are applied (the year stays in the toolbar). */
  protected readonly filterCount = computed(
    () => (this.type() === 'all' ? 0 : 1) + (this.company() === 'all' ? 0 : 1),
  );
  protected readonly filterChips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const type = this.type();
    if (type !== 'all') chips.push({ key: 'type', name: 'Type', label: type });
    const company = this.company();
    if (company !== 'all') {
      chips.push({
        key: 'company',
        name: 'Company',
        label: companyLabel(company, this.companyNames()),
      });
    }
    return chips;
  });

  /** Calendar view: twelve months, Monday first, holidays from the filtered list. */
  protected readonly calendar = computed(() => {
    const year = this.year();
    const visibleByDate = byDate(this.visible());
    const currentMonth = this.today.slice(0, 7);
    return MONTHS.map((name, m) => {
      const first = `${year}-${String(m + 1).padStart(2, '0')}-01`;
      const lead = (weekday(first) + 6) % 7; // blanks before the 1st (Monday first)
      const cells: (DayCell | null)[] = Array.from({ length: lead }, () => null);
      let date = first;
      let holidayDays = 0;
      while (date.slice(5, 7) === first.slice(5, 7)) {
        const holidays = visibleByDate.get(date) ?? [];
        // Holiday days, like the summary: two companies' holidays on one date count twice.
        holidayDays += holidays.length;
        const dow = weekday(date);
        cells.push({
          date,
          day: Number(date.slice(8, 10)),
          weekend: dow === 0 || dow === 6,
          today: date === this.today,
          holidays,
        });
        date = addDays(date, 1);
      }
      return { name, cells, holidayDays, current: first.slice(0, 7) === currentMonth };
    });
  });

  // ---- Template helpers ---------------------------------------------------------

  protected readonly rangeLabel = rangeLabel;
  protected readonly daysLabel = daysLabel;

  protected when(group: HolidayGroup): string {
    return whenLabel(group, this.today);
  }

  protected isPast(group: HolidayGroup): boolean {
    return group.end < this.today;
  }

  /** "All companies" or the company name. */
  protected companyOf(group: HolidayGroup): string {
    return companyLabel(group.companyId, this.companyNames());
  }

  /** "Christmas Day (Public)" or "Logistics Family Day (APEX Logistics); Team Day (…)". */
  protected dayTitle(cell: DayCell): string {
    return cell.holidays
      .map((h) => `${h.name} (${h.type === 'Public' ? 'Public' : this.companyOf(h)})`)
      .join('; ');
  }

  protected removeChip(key: string): void {
    if (key === 'type') this.type.set('all');
    if (key === 'company') this.company.set('all');
  }

  protected clearFilters(): void {
    this.type.set('all');
    this.company.set('all');
  }

  // ---- Actions ------------------------------------------------------------------

  protected changeYear(delta: number): void {
    this.year.update((y) => y + delta);
  }

  protected print(): void {
    this.printer.print();
  }

  /**
   * Details of one holiday (list) or of every holiday on a calendar date. From a date, another
   * company holiday can be added unless a holiday for every company already takes it.
   */
  protected openDetails(groups: HolidayGroup[], date?: string): void {
    const onDate = date ? (this.allByDate().get(date) ?? []) : [];
    const addDate =
      date && this.canEdit() && !onDate.some((h) => h.companyId === null) ? date : undefined;
    this.dialog
      .open<HolidayDetailsDialogComponent, HolidayDetailsData, HolidayDetailsResult>(
        HolidayDetailsDialogComponent,
        {
          data: {
            holidays: groups,
            companyNames: this.companyNames(),
            canEdit: this.canEdit(),
            canDelete: this.canDelete(),
            addDate,
          },
          width: '560px',
          maxWidth: '96vw',
          autoFocus: 'dialog',
        },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result?.action === 'edit') this.openForm(result.holiday);
        if (result?.action === 'delete') this.remove(result.holiday);
        if (result?.action === 'add') this.addCompanyHoliday(result.date, onDate);
      });
  }

  /** Another company holiday on a date: preselects the first company without one there. */
  private addCompanyHoliday(date: string, onDate: readonly HolidayGroup[]): void {
    const taken = new Set(onDate.map((h) => h.companyId));
    const free = this.companyOptions().find((c) => !taken.has(c.id));
    this.openForm(null, { date, type: 'Company', companyId: free?.id ?? null });
  }

  protected openForm(
    group: HolidayGroup | null = null,
    prefill: Omit<HolidayFormData, 'holiday'> = {},
  ): void {
    this.dialog
      .open<HolidayFormDialogComponent, HolidayFormData, HolidayFormResult>(
        HolidayFormDialogComponent,
        {
          data: { holiday: group, ...prefill },
          width: '560px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .subscribe((saved) => {
        // Reload even after a failed multi-day save: some days may have been written.
        this.holidays.reload();
        if (saved) {
          this.toast.success(
            `Holiday "${saved.name}" ${group ? 'updated' : 'created'} successfully.`,
          );
        }
      });
  }

  private remove(group: HolidayGroup): void {
    const label =
      group.days.length > 1 ? `${group.name} (${daysLabel(group.days.length)})` : group.name;
    this.confirm
      .confirmDelete('Holiday', label)
      .pipe(filter(Boolean))
      .subscribe(() => this.deleteDays(group, 0));
  }

  /** Deletes the days one by one (one record per date). */
  private deleteDays(group: HolidayGroup, index: number): void {
    const day = group.days[index];
    if (!day) {
      this.toast.success(`Holiday "${group.name}" deleted.`);
      this.holidays.reload();
      return;
    }
    this.holidaysApi.delete(day.id).subscribe({
      next: () => this.deleteDays(group, index + 1),
      error: (error: unknown) => {
        this.toast.error(error);
        this.holidays.reload();
      },
    });
  }
}

/** Groups by each date they cover (a date may hold several: one per company). */
function byDate(groups: readonly HolidayGroup[]): Map<string, HolidayGroup[]> {
  const map = new Map<string, HolidayGroup[]>();
  for (const g of groups) {
    for (const d of g.days) map.set(d.date, [...(map.get(d.date) ?? []), g]);
  }
  return map;
}
