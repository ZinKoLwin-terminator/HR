import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AttendanceTrendPoint,
  TodayAttendanceSummary,
} from '../../../core/models/dashboard.models';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { recentPresence } from '../dashboard-utils';

/**
 * The day's attendance as one stacked bar (on time / late / on leave / absent), the presence of
 * the last six working days, and who was absent without leave. On a day off it shows the latest
 * working day and says so.
 */
@Component({
  selector: 'app-attendance-card',
  imports: [DatePipe, RouterLink, AvatarComponent],
  template: `
    <section class="card" aria-labelledby="attendance-heading">
      <div class="card__header">
        <div>
          <h2 id="attendance-heading">Attendance</h2>
          <p>
            @if (isToday()) {
              Today, {{ day().date | date: 'EEE d MMM' }}
            } @else {
              {{ day().date | date: 'EEE d MMM' }}, last working day · today is a day off
            }
          </p>
        </div>
        <a routerLink="/attendance/records" class="link-button">Records ›</a>
      </div>

      <p class="hero">
        <span class="hero__value">{{ rate() }}%</span>
        <span class="hero__label"
          >present · {{ checkedIn() }} of {{ day().scheduled }} scheduled</span
        >
      </p>

      <div class="stack" role="img" [attr.aria-label]="stackLabel()">
        @for (s of segments(); track s.key) {
          @if (s.value) {
            <span class="stack__part" [attr.data-key]="s.key" [style.flex-grow]="s.value"></span>
          }
        }
      </div>
      <dl class="legend">
        @for (s of segments(); track s.key) {
          <div>
            <dt>
              <span class="dot" [attr.data-key]="s.key" aria-hidden="true"></span>{{ s.label }}
            </dt>
            <dd class="num">{{ s.value }}</dd>
          </div>
        }
      </dl>

      @if (days().length) {
        <h3 class="section-title">Present, last {{ days().length }} working days</h3>
        <ol class="bars">
          @for (d of days(); track d.date; let last = $last) {
            <li class="bars__day" [class.bars__day--latest]="last">
              <span class="bars__value num">{{ d.percent }}%</span>
              <span class="bars__track" aria-hidden="true">
                <span class="bars__fill" [style.height.%]="barHeight(d.percent)"></span>
              </span>
              <span class="bars__label">{{ d.date | date: 'EEE d' }}</span>
            </li>
          }
        </ol>
      }

      @if (day().absent > 0) {
        <h3 class="section-title">Absent without leave</h3>
        <ul class="people">
          @for (name of absentNames(); track name) {
            <li class="person">
              <app-avatar [name]="name" [size]="22" />
              <span>{{ name }}</span>
            </li>
          }
          @if (moreAbsent() > 0) {
            <li class="more">+{{ moreAbsent() }} more</li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .card {
      height: 100%;
      display: flex;
      flex-direction: column;
    }
    .hero {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 10px;
      margin: 0 0 12px;
    }
    .hero__value {
      font-size: 34px;
      line-height: 1;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--mat-sys-on-surface);
    }
    .hero__label {
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .stack {
      display: flex;
      gap: 2px;
      height: 12px;
      border-radius: 4px;
      overflow: hidden;
      background: var(--mat-sys-surface-container-high);
    }
    .stack__part {
      flex-basis: 0;
    }
    [data-key='onTime'] {
      background: var(--apex-active);
    }
    [data-key='late'] {
      background: light-dark(var(--app-color-accent), var(--app-color-accent-light));
    }
    [data-key='onLeave'] {
      background: light-dark(#a78bfa, #c4b5fd);
    }
    [data-key='absent'] {
      background: light-dark(#dfe3ea, #3b4350);
    }
    .legend {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 24px;
      margin: 12px 0 0;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .legend div {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .legend dt {
      display: flex;
      align-items: center;
      gap: 8px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .legend dd {
      margin: 0;
      font: var(--mat-sys-title-small);
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: 3px;
    }
    .section-title {
      margin: 14px 0 8px;
      font: var(--mat-sys-label-medium);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .bars {
      flex: 1;
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: minmax(0, 1fr);
      gap: 10px;
      list-style: none;
      margin: 0;
      padding: 0 0 14px;
      min-height: 96px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .bars__day {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      min-height: 0;
    }
    .bars__value {
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface);
    }
    .bars__track {
      flex: 1;
      width: 100%;
      max-width: 30px;
      display: flex;
      align-items: flex-end;
    }
    .bars__fill {
      width: 100%;
      border-radius: 3px 3px 0 0;
      background: light-dark(#9fd6cf, #1f6f68);
    }
    .bars__day--latest .bars__fill {
      background: var(--apex-active);
    }
    .bars__label {
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
    }
    .people {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .person {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px 3px 3px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container);
      font: var(--mat-sys-label-large);
    }
    .more {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class AttendanceCardComponent {
  readonly day = input.required<TodayAttendanceSummary>();
  readonly trend = input<AttendanceTrendPoint[]>([]);
  readonly today = input.required<string>();

  protected readonly isToday = computed(() => this.day().date === this.today());
  protected readonly checkedIn = computed(
    () => this.day().present + this.day().late + this.day().halfDay,
  );
  protected readonly rate = computed(() => Math.round(this.day().attendanceRate));

  protected readonly segments = computed(() => {
    const d = this.day();
    return [
      { key: 'onTime', label: 'On time', value: d.present + d.halfDay },
      { key: 'late', label: 'Late', value: d.late },
      { key: 'onLeave', label: 'On leave', value: d.onLeave },
      { key: 'absent', label: 'Absent', value: d.absent },
    ];
  });

  protected readonly stackLabel = computed(() =>
    this.segments()
      .map((s) => `${s.label} ${s.value}`)
      .join(', '),
  );

  protected readonly days = computed(() => recentPresence(this.trend(), 6));

  protected readonly absentNames = computed(() => (this.day().absentNames ?? []).slice(0, 4));
  protected readonly moreAbsent = computed(() => this.day().absent - this.absentNames().length);

  /** Bars start at zero (a cut axis would overstate the differences); the % label gives the detail. */
  protected barHeight(percent: number): number {
    return Math.max(4, Math.min(100, percent));
  }
}
