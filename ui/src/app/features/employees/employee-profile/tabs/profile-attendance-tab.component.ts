import { DatePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { AttendanceStatus } from '../../../../core/models/attendance.models';
import { AttendanceRecordDataService } from '../../../../core/services/data/attendance-data.services';
import { errorMessage } from '../../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { addDays, formatDuration, todayIso } from '../../../../shared/utilities/date.util';
import { safeValue } from '../../../../shared/utilities/resource-value';

const ATTENDED = new Set(['Present', 'Late', 'Half Day']);
const NON_WORKING = new Set(['Weekend', 'Holiday']);
const WINDOW_DAYS = 30;

/** Colour of a day in the 14-day strip and its legend. */
const STATUS_COLORS: Record<AttendanceStatus, string> = {
  Present: '#16a34a',
  Late: '#d97706',
  'Half Day': '#0d9488',
  Absent: '#dc2626',
  'On Leave': '#0ea5e9',
  Holiday: '#6366f1',
  Weekend: '#9ca3af',
};

/** Chip colour of a status in the table. */
const STATUS_CHIPS: Record<AttendanceStatus, string> = {
  Present: 'chip--success',
  Late: 'chip--warning',
  'Half Day': 'chip--success',
  Absent: 'chip--danger',
  'On Leave': 'chip--info',
  Holiday: 'chip--info',
  Weekend: '',
};

@Component({
  selector: 'app-profile-attendance-tab',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    EmptyStateComponent,
  ],
  template: `
    @if (records.isLoading() && !records.hasValue()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading attendance" />
    } @else if (records.error()) {
      <app-empty-state icon="error" title="Attendance could not be loaded" [message]="errorText()">
        <button mat-flat-button type="button" (click)="records.reload()">Try again</button>
      </app-empty-state>
    } @else {
      @let s = summary();
      <section class="kpis" aria-label="Attendance summary, last 30 days">
        <div class="kpi p-card">
          <span class="kpi__icon kpi__icon--success" aria-hidden="true"
            ><mat-icon>check</mat-icon></span
          >
          <div class="kpi__text">
            <span class="kpi__label">Attendance rate</span>
            <span class="kpi__value">{{ s.rate }}%</span>
            <span class="kpi__hint">{{ s.attended }} of {{ s.workingDays }} working days</span>
          </div>
        </div>
        <div class="kpi p-card">
          <span class="kpi__icon kpi__icon--warning" aria-hidden="true"
            ><mat-icon>priority_high</mat-icon></span
          >
          <div class="kpi__text">
            <span class="kpi__label">Late arrivals</span>
            <span class="kpi__value">{{ s.late }}</span>
            <span class="kpi__hint"
              >Last 30 days
              @if (s.lateMinutes) {
                · {{ s.lateMinutes }} min
              }
            </span>
          </div>
        </div>
        <div class="kpi p-card">
          <span class="kpi__icon kpi__icon--neutral" aria-hidden="true"
            ><mat-icon>person_off</mat-icon></span
          >
          <div class="kpi__text">
            <span class="kpi__label">Absences</span>
            <span class="kpi__value">{{ s.absent }}</span>
            <span class="kpi__hint"
              >Last 30 days
              @if (s.onLeave) {
                · {{ s.onLeave }} on leave
              }
            </span>
          </div>
        </div>
        <div class="kpi p-card">
          <span class="kpi__icon kpi__icon--info" aria-hidden="true"
            ><mat-icon>schedule</mat-icon></span
          >
          <div class="kpi__text">
            <span class="kpi__label">Avg. hours worked</span>
            <span class="kpi__value">{{ s.averageHours }} h</span>
            <span class="kpi__hint">Per working day</span>
          </div>
        </div>
      </section>

      <section class="p-card" aria-labelledby="att-heading">
        <div class="p-card__head">
          <div>
            <h2 id="att-heading">Recent attendance</h2>
            @if (range(); as r) {
              <p>
                {{ r.from | date: (r.sameMonth ? 'd' : 'd MMM') }} –
                {{ r.to | date: 'd MMM yyyy' }} · last {{ recent().length }} days
              </p>
            } @else {
              <p>Last 14 days</p>
            }
          </div>
          <a routerLink="/attendance/records" class="p-link">All attendance records →</a>
        </div>
        @if (recent().length) {
          <div class="strip-wrap">
            <ol class="strip" aria-label="Attendance by day, oldest first">
              @for (r of strip(); track r.id) {
                <li [title]="(r.date | date: 'EEE, d MMM') + ': ' + r.status">
                  <span class="strip__bar" [style.background]="color(r.status)"></span>
                  <span class="strip__day" aria-hidden="true">{{ r.date | date: 'd' }}</span>
                  <span class="cdk-visually-hidden"
                    >{{ r.date | date: 'EEE, d MMM' }}: {{ r.status }}</span
                  >
                </li>
              }
            </ol>
            <ul class="legend" aria-label="Legend">
              @for (status of legend(); track status) {
                <li>
                  <span class="legend__dot" [style.background]="color(status)"></span>{{ status }}
                </li>
              }
            </ul>
          </div>

          <div class="scroll">
            <table class="p-table">
              <caption class="cdk-visually-hidden">
                Recent attendance
              </caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Status</th>
                  <th scope="col">Check-in</th>
                  <th scope="col">Check-out</th>
                  <th scope="col">Worked</th>
                  <th scope="col" class="end">Late</th>
                </tr>
              </thead>
              <tbody>
                @for (r of recent(); track r.id) {
                  @let off = isOff(r.status);
                  <tr [class.off]="off">
                    <th scope="row" class="date">{{ r.date | date: 'EEE, d MMM' }}</th>
                    <td>
                      <span [class]="chip(r.status)">{{ r.status }}</span>
                    </td>
                    <td class="num" [class.late]="r.status === 'Late'">{{ r.checkIn ?? '—' }}</td>
                    <td class="num">{{ r.checkOut ?? '—' }}</td>
                    <td class="num">{{ r.workedMinutes ? format(r.workedMinutes) : '—' }}</td>
                    <td class="num end" [class.late-min]="r.lateMinutes > 0">
                      {{ r.lateMinutes ? r.lateMinutes + ' min' : '—' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <app-empty-state icon="event_busy" title="No attendance records" />
        }
      </section>
    }
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 12px;
    }
    .kpi {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
    }
    .kpi__icon {
      display: grid;
      place-items: center;
      flex: none;
      width: 32px;
      height: 32px;
      border-radius: 8px;

      mat-icon {
        font-size: 18px;
        width: 18px;
        height: 18px;
      }
      &--success {
        background: var(--app-success-container);
        color: var(--app-on-success-container);
      }
      &--warning {
        background: var(--app-warning-container);
        color: var(--app-on-warning-container);
      }
      &--neutral {
        background: var(--mat-sys-surface-container-high);
        color: var(--mat-sys-on-surface-variant);
      }
      &--info {
        background: light-dark(#e6e9fd, #23284d);
        color: light-dark(#4338ca, #c7cdfb);
      }
    }
    .kpi__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .kpi__label {
      font-size: 11px;
      line-height: 15px;
      color: var(--mat-sys-on-surface-variant);
    }
    .kpi__value {
      font-size: 17px;
      font-weight: 800;
      line-height: 22px;
      letter-spacing: -0.01em;
      color: var(--mat-sys-on-surface);
    }
    .kpi__hint {
      font-size: 10.5px;
      line-height: 14px;
      color: var(--mat-sys-on-surface-variant);
    }

    // 14-day strip
    .strip-wrap {
      padding: 14px 16px 10px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .strip {
      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .strip li {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      min-width: 0;
    }
    .strip__bar {
      width: 100%;
      height: 20px;
      border-radius: 4px;
    }
    .strip__day {
      font-size: 10px;
      color: var(--mat-sys-on-surface-variant);
    }
    .legend {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 14px;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .legend li {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .legend__dot {
      width: 8px;
      height: 8px;
      border-radius: 2px;
    }

    // Table
    .scroll {
      overflow-x: auto;
    }
    // Row headers read like normal cells (the shared style is for column headers).
    .p-table tbody th {
      padding: 10px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-size: 12.5px;
      letter-spacing: 0;
      text-transform: none;
      color: var(--mat-sys-on-surface);
    }
    .p-table tbody tr:last-child th {
      border-bottom: 0;
    }
    .date {
      font-weight: 700;
      text-align: left;
      white-space: nowrap;
    }
    .off .date,
    .off td {
      color: var(--mat-sys-on-surface-variant);
    }
    .off .date {
      font-weight: 500;
    }
    .late,
    .late-min {
      color: light-dark(#b45309, #fbbf24) !important;
      font-weight: 700;
    }

    @media (max-width: 1023.98px) {
      .kpis {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class ProfileAttendanceTabComponent {
  readonly employeeId = input.required<number>();
  private readonly attendanceApi = inject(AttendanceRecordDataService);

  protected readonly errorText = computed(() =>
    this.records.error() ? errorMessage(this.records.error()) : '',
  );
  protected readonly records = rxResource({
    params: () => ({ id: this.employeeId() }),
    stream: ({ params }) =>
      this.attendanceApi.query({
        pageIndex: 0,
        pageSize: 120,
        filters: { employeeId: params.id },
        sort: { active: 'date', direction: 'desc' },
      }),
  });

  /** The 14 latest days, newest first (table order). */
  protected readonly recent = computed(() => (safeValue(this.records)?.items ?? []).slice(0, 14));
  /** The same days oldest first (strip order). */
  protected readonly strip = computed(() => [...this.recent()].reverse());
  /** Statuses that appear in the strip, in a fixed order. */
  protected readonly legend = computed(() => {
    const seen = new Set(this.recent().map((r) => r.status));
    return (Object.keys(STATUS_COLORS) as AttendanceStatus[]).filter((s) => seen.has(s));
  });
  protected readonly range = computed(() => {
    const days = this.recent();
    if (!days.length) {
      return null;
    }
    const to = days[0].date;
    const from = days[days.length - 1].date;
    return { from, to, sameMonth: from.slice(0, 7) === to.slice(0, 7) };
  });

  protected readonly summary = computed(() => {
    const from = addDays(todayIso(), -(WINDOW_DAYS - 1));
    const rows = (safeValue(this.records)?.items ?? []).filter(
      (r) => r.date >= from && !NON_WORKING.has(r.status),
    );
    const attendedRows = rows.filter((r) => ATTENDED.has(r.status));
    const worked = attendedRows.reduce((sum, r) => sum + r.workedMinutes, 0);
    const withHours = attendedRows.filter((r) => r.workedMinutes > 0).length;
    return {
      workingDays: rows.length,
      attended: attendedRows.length,
      late: rows.filter((r) => r.status === 'Late').length,
      lateMinutes: rows.reduce((sum, r) => sum + (r.lateMinutes || 0), 0),
      absent: rows.filter((r) => r.status === 'Absent').length,
      onLeave: rows.filter((r) => r.status === 'On Leave').length,
      rate: rows.length ? Math.round((attendedRows.length / rows.length) * 1000) / 10 : 0,
      averageHours: withHours ? Math.round((worked / withHours / 60) * 10) / 10 : 0,
    };
  });

  protected format(minutes: number): string {
    return formatDuration(minutes);
  }

  protected color(status: AttendanceStatus): string {
    return STATUS_COLORS[status];
  }

  protected chip(status: AttendanceStatus): string {
    return `chip chip--dot ${STATUS_CHIPS[status]}`;
  }

  protected isOff(status: AttendanceStatus): boolean {
    return NON_WORKING.has(status);
  }
}
