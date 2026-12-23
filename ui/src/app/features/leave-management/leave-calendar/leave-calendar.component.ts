import { DatePipe } from '@angular/common';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { catchError, forkJoin, of } from 'rxjs';
import {
  LeaveCalendarDay,
  LeaveCalendarEntry,
  LeaveCalendarMonth,
  LeaveType,
} from '../../../core/models/leave.models';
import {
  LeaveCalendarDataService,
  LeaveTypeDataService,
} from '../../../core/services/data/leave-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { addDays, addMonths, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';
import {
  CalendarStatusFilter,
  dayEntries,
  filterByStatus,
  layoutWeeks,
  shortTypeName,
} from './leave-calendar-layout';

const STATUS_OPTIONS: readonly { value: CalendarStatusFilter; label: string }[] = [
  { value: 'all', label: 'All leave' },
  { value: 'approved', label: 'Approved' },
  { value: 'waiting', label: 'Waiting' },
];

const WEEKDAYS: readonly { short: string; long: string }[] = [
  { short: 'Mon', long: 'Monday' },
  { short: 'Tue', long: 'Tuesday' },
  { short: 'Wed', long: 'Wednesday' },
  { short: 'Thu', long: 'Thursday' },
  { short: 'Fri', long: 'Friday' },
  { short: 'Sat', long: 'Saturday' },
  { short: 'Sun', long: 'Sunday' },
];

/** Arrow keys move the selected day by these many days. */
const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/**
 * Month calendar of approved and waiting leave. Each leave is one bar per week; the selected day's
 * people are listed in the side panel.
 */
@Component({
  selector: 'app-leave-calendar',
  imports: [
    AvatarComponent,
    DatePipe,
    EmptyStateComponent,
    ErrorBannerComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './leave-calendar.component.html',
  styleUrl: './leave-calendar.component.scss',
})
export class LeaveCalendarComponent {
  private readonly calendarApi = inject(LeaveCalendarDataService);
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly today = todayIso();
  protected readonly weekdays = WEEKDAYS;
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly shortTypeName = shortTypeName;

  protected readonly month = signal(this.today.slice(0, 7));
  protected readonly departmentId = signal<number | null>(null);
  protected readonly leaveTypeId = signal<number | null>(null);
  protected readonly status = signal<CalendarStatusFilter>('all');
  /** Today in the current month, else the first of the month shown. */
  protected readonly selected = linkedSignal(() =>
    this.month() === this.today.slice(0, 7) ? this.today : `${this.month()}-01`,
  );

  private readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        org: this.lookupService.organization(),
        types: this.typesApi.getAll().pipe(catchError(() => of([] as LeaveType[]))),
      }),
  });
  protected readonly departmentOptions = computed(() =>
    options(safeValue(this.lookups)?.org.departments ?? [], (d) => d.name),
  );
  /** Active leave types, for the colour legend (which also filters by type). */
  protected readonly legend = computed(() =>
    (safeValue(this.lookups)?.types ?? [])
      .filter((t) => t.status === 'Active' || t.id === this.leaveTypeId())
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  protected readonly resource = rxResource({
    params: () => ({
      month: this.month(),
      departmentId: this.departmentId(),
      leaveTypeId: this.leaveTypeId(),
      includePending: this.status() !== 'approved',
    }),
    stream: ({ params }) => this.calendarApi.getMonth(params),
  });
  /** Keep the previous month visible while the next one loads. */
  protected readonly data = linkedSignal<
    LeaveCalendarMonth | undefined,
    LeaveCalendarMonth | undefined
  >({
    source: () => safeValue(this.resource),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.resource.error() ? errorMessage(this.resource.error()) : '',
  );

  protected readonly monthStart = computed(() => `${this.month()}-01`);
  protected readonly isCurrentMonth = computed(() => this.month() === this.today.slice(0, 7));
  protected readonly days = computed(() => filterByStatus(this.data()?.days ?? [], this.status()));
  protected readonly weeks = computed(() => layoutWeeks(this.days()));
  /** Days of the month with leave or a holiday (the compact list on small screens). */
  protected readonly agenda = computed(() =>
    this.days().filter((d) => d.inMonth && (d.entries.length > 0 || d.holiday)),
  );

  protected readonly selectedDay = computed(
    () => this.days().find((d) => d.date === this.selected()) ?? null,
  );
  protected readonly selectedEntries = computed(() => {
    const day = this.selectedDay();
    return day ? dayEntries(day) : [];
  });
  protected readonly awayCount = computed(
    () => new Set(this.selectedEntries().map((e) => e.employeeId)).size,
  );
  protected readonly waitingCount = computed(
    () => this.selectedEntries().filter((e) => e.status === 'Submitted').length,
  );
  protected readonly dayKind = computed(() => {
    const date = this.selected();
    return date === this.today ? 'Today' : date < this.today ? 'Past day' : 'Upcoming';
  });

  protected shiftMonth(delta: number): void {
    this.month.set(addMonths(this.monthStart(), delta).slice(0, 7));
  }

  protected goToToday(): void {
    this.month.set(this.today.slice(0, 7));
    this.selected.set(this.today);
  }

  protected toggleType(id: number): void {
    this.leaveTypeId.update((current) => (current === id ? null : id));
  }

  protected select(date: string): void {
    this.selected.set(date);
  }

  /** Arrow keys move between days, Home/End to the ends of the week; focus follows. */
  protected onDayKeydown(event: KeyboardEvent, day: LeaveCalendarDay, column: number): void {
    let target: string | null = null;
    if (event.key in KEY_STEPS) target = addDays(day.date, KEY_STEPS[event.key]);
    else if (event.key === 'Home') target = addDays(day.date, -column);
    else if (event.key === 'End') target = addDays(day.date, 6 - column);
    if (target === null) return;
    event.preventDefault();
    const days = this.days();
    if (!days.length || target < days[0].date || target > days[days.length - 1].date) return;
    this.selected.set(target);
    afterNextRender(
      () =>
        this.host.nativeElement
          .querySelector<HTMLButtonElement>(`button.day[data-date="${target}"]`)
          ?.focus(),
      { injector: this.injector },
    );
  }

  protected dayLabel(day: LeaveCalendarDay): string {
    const parts = [day.date];
    if (day.holiday) parts.push(day.holiday);
    const names = day.entries.map(
      (e) => `${e.employeeName} (${e.status === 'Submitted' ? 'waiting' : 'approved'})`,
    );
    parts.push(names.length ? `away: ${names.join(', ')}` : 'nobody away');
    return parts.join(', ');
  }

  protected periodText(entry: LeaveCalendarEntry): string {
    if (!entry.halfDay) return '';
    return entry.halfDayPeriod ? ` · ${entry.halfDayPeriod.toLowerCase()}` : ' · half day';
  }

  protected statusText(entry: LeaveCalendarEntry): string {
    return entry.status === 'Submitted' ? 'Waiting' : 'Approved';
  }
}
