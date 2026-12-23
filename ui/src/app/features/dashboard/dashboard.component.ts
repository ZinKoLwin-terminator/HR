import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import {
  CategoryScale,
  Filler,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { provideCharts } from 'ng2-charts';
import { CurrentUserService } from '../../core/services/current-user.service';
import { DashboardDataService } from '../../core/services/data/dashboard-data.service';
import { PermissionService } from '../../core/services/permission.service';
import { errorMessage } from '../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { RefreshButtonComponent } from '../../shared/components/refresh-button/refresh-button.component';
import { safeValue } from '../../shared/utilities/resource-value';
import { todayIso } from '../../shared/utilities/date.util';
import { downloadDashboardReport } from './dashboard-report';
import { attentionItems, holidaysOn } from './dashboard-utils';
import { ActivityFeedCardComponent } from './widgets/activity-feed-card.component';
import { AttendanceCardComponent } from './widgets/attendance-card.component';
import { AnnouncementsCardComponent } from './widgets/announcements-card.component';
import { AttentionCardComponent } from './widgets/attention-card.component';
import { DepartmentChartComponent } from './widgets/department-chart.component';
import { ModulesGridComponent } from './widgets/modules-grid.component';
import { HeadcountGrowthChartComponent } from './widgets/headcount-growth-chart.component';
import { PayrollSummaryCardComponent } from './widgets/payroll-summary-card.component';
import { PendingLeavesCardComponent } from './widgets/pending-leaves-card.component';
import { QuickAccessCardComponent } from './widgets/quick-access-card.component';
import { RecruitmentSummaryCardComponent } from './widgets/recruitment-summary-card.component';
import { UpcomingEventsCardComponent } from './widgets/upcoming-events-card.component';

/**
 * The home screen, ordered by what to do today: what needs the caller, then today's attendance and
 * payroll, then the trends. On a day off the attendance figures are the latest working day's and
 * every label says so.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    EmptyStateComponent,
    RefreshButtonComponent,
    ActivityFeedCardComponent,
    AnnouncementsCardComponent,
    AttendanceCardComponent,
    AttentionCardComponent,
    DepartmentChartComponent,
    HeadcountGrowthChartComponent,
    ModulesGridComponent,
    PayrollSummaryCardComponent,
    PendingLeavesCardComponent,
    QuickAccessCardComponent,
    RecruitmentSummaryCardComponent,
    UpcomingEventsCardComponent,
  ],
  // Chart.js parts are registered here so they load with this lazy route only.
  providers: [
    provideCharts({
      registerables: [
        Filler,
        LineController,
        LineElement,
        PointElement,
        CategoryScale,
        LinearScale,
        Tooltip,
      ],
    }),
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly dashboardApi = inject(DashboardDataService);
  protected readonly user = inject(CurrentUserService);
  protected readonly permissions = inject(PermissionService);

  protected readonly summary = rxResource({ stream: () => this.dashboardApi.getSummary() });
  protected readonly today = todayIso();

  protected readonly errorText = computed(() =>
    this.summary.error() ? errorMessage(this.summary.error()) : '',
  );

  protected readonly greeting = computed(() => {
    const hour = new Date().getHours();
    const part = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    return `Good ${part}, ${this.user.current().displayName.split(' ')[0]}`;
  });

  private readonly value = computed(() => safeValue(this.summary));

  /** "Public holiday · Full Moon Festival" when today is a holiday. */
  protected readonly dayTag = computed(() => {
    const s = this.value();
    if (!s) return null;
    const holiday = holidaysOn(s.upcomingEvents, this.today)[0];
    if (holiday) return `${holiday.subtitle} · ${holiday.title} · office closed`;
    return s.attendanceToday.date !== this.today ? 'Day off' : null;
  });

  /** Today, or the latest working day the attendance figures are for. */
  protected readonly isWorkingDay = computed(
    () => this.value()?.attendanceToday.date === this.today,
  );

  protected readonly attention = computed(() => {
    const s = this.value();
    return s ? attentionItems(s, (p) => this.permissions.can(p), this.today) : [];
  });

  /** A key figure links to its page only when the role may open it; otherwise it is plain text. */
  protected linkIf(path: string, permission: string): string | null {
    return this.permissions.can(permission) ? path : null;
  }

  protected downloadReport(): void {
    const s = this.value();
    if (s) {
      downloadDashboardReport(s);
    }
  }
}
