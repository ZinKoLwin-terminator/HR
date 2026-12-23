import { formatDate } from '@angular/common';
import {
  Component,
  ElementRef,
  LOCALE_ID,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { AttendanceOverview } from '../../../core/models/attendance.models';
import { AttendanceOverviewDataService } from '../../../core/services/data/attendance-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { addDays, parseIsoDate, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  ATTENDANCE_KINDS,
  attendanceRate,
  checkedInOf,
  delayLabel,
  departmentRows,
  expectedOf,
  isWeekend,
  latestScheduledBefore,
  segmentsOf,
  trendColumns,
} from './attendance-overview.view';

/** Day-level attendance dashboard: KPIs, rate, departments, a 14-day trend and exception lists. */
@Component({
  selector: 'app-attendance-overview',
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    AvatarComponent,
  ],
  templateUrl: './attendance-overview.component.html',
  styleUrl: './attendance-overview.component.scss',
})
export class AttendanceOverviewComponent {
  private readonly overviewApi = inject(AttendanceOverviewDataService);
  private readonly locale = inject(LOCALE_ID);
  private readonly dateInput = viewChild<ElementRef<HTMLInputElement>>('dateInput');

  protected readonly kinds = ATTENDANCE_KINDS;
  protected readonly delayLabel = delayLabel;
  protected readonly today = todayIso();
  protected readonly date = signal(this.today);
  protected readonly isToday = computed(() => this.date() >= this.today);

  protected readonly resource = rxResource({
    params: () => ({ date: this.date() }),
    stream: ({ params }) => this.overviewApi.getOverview(params.date, null),
  });
  /** Keep the previous day's figures on screen while the next day loads. */
  protected readonly overview = linkedSignal<
    AttendanceOverview | undefined,
    AttendanceOverview | undefined
  >({
    source: () => safeValue(this.resource),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.resource.error() ? errorMessage(this.resource.error()) : '',
  );

  protected readonly dateLabel = computed(() => this.format(this.date(), 'EEE, d MMM y'));
  protected readonly shortDate = computed(() =>
    this.format(this.overview()?.summary.date ?? this.date(), 'EEE, d MMM'),
  );

  protected readonly checkedIn = computed(() => {
    const s = this.overview()?.summary;
    return s ? checkedInOf(s) : 0;
  });
  protected readonly expected = computed(() => {
    const s = this.overview()?.summary;
    return s ? expectedOf(s) : 0;
  });
  protected readonly rate = computed(() => {
    const s = this.overview()?.summary;
    return s ? attendanceRate(s) : null;
  });
  protected readonly rateSegments = computed(() => {
    const s = this.overview()?.summary;
    return s ? segmentsOf(s, s.scheduled) : [];
  });
  protected readonly rateBarLabel = computed(() => {
    const parts = this.rateSegments().map((seg) => `${seg.label} ${seg.count}`);
    return parts.length ? `Scheduled employees: ${parts.join(', ')}` : 'Nobody scheduled';
  });
  protected readonly departments = computed(() =>
    departmentRows(this.overview()?.byDepartment ?? []),
  );
  protected readonly columns = computed(() =>
    trendColumns(this.overview()?.trend ?? [], this.overview()?.summary.date ?? this.date(), (d) =>
      this.format(d, 'EEE, d MMM'),
    ),
  );

  /** The one chart column in the tab order: the selected day, else the latest. */
  protected readonly tabStop = computed(() => {
    const columns = this.columns();
    const selected = columns.findIndex((c) => c.selected);
    return selected >= 0 ? selected : columns.length - 1;
  });

  /** Non-working day: why nobody is listed, and the latest earlier day someone worked. */
  protected readonly noSchedule = computed(() => {
    const o = this.overview();
    if (!o || o.summary.scheduled > 0) return null;
    const date = o.summary.date;
    const target = latestScheduledBefore(o.trend, date);
    return {
      message: isWeekend(date)
        ? `${this.format(date, 'EEEE')} isn't a working day for most shifts. Nobody was scheduled.`
        : `Nobody was scheduled on ${this.format(date, 'EEE, d MMM')}. It may be a holiday.`,
      target,
      targetLabel: target ? this.format(target, 'EEE, d MMM') : '',
    };
  });

  protected pickDate(value: string): void {
    if (value) this.date.set(value < this.today ? value : this.today);
  }

  protected shiftDay(days: number): void {
    this.pickDate(addDays(this.date(), days));
  }

  /** Opens the browser's date picker; falls back to focusing the date field. */
  protected openPicker(): void {
    const input = this.dateInput()?.nativeElement;
    if (!input) return;
    try {
      input.showPicker();
    } catch {
      input.focus();
    }
  }

  /** Arrow keys move between chart columns; Home / End jump to the first and last day. */
  protected moveFocus(event: KeyboardEvent, index: number): void {
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -index, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const buttons = (event.currentTarget as HTMLElement)
      .closest('.trend__plot')
      ?.querySelectorAll<HTMLButtonElement>('.trend__col');
    if (!buttons?.length) return;
    const next = Math.min(buttons.length - 1, Math.max(0, index + step));
    buttons[next].focus();
  }

  private format(date: string, pattern: string): string {
    return formatDate(parseIsoDate(date), pattern, this.locale);
  }
}
