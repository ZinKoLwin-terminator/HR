import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { EvaluationPeriod } from '../../../core/models/kpi.models';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import {
  PERIOD_STEPS,
  PeriodCommand,
  ScorecardFunnel,
  barGeometry,
  dateRange,
  dueOffsetText,
  longDate,
  nextCommand,
  periodDays,
  todayOffset,
} from './evaluation-period-view';

export interface EvaluationPeriodDetailsData {
  period: EvaluationPeriod;
  companyName: string;
  /** Null when the scorecards could not be read. */
  funnel: ScorecardFunnel | null;
  today: string;
  /** `kpi-setup:Edit` and a Draft or Active period. */
  canEdit: boolean;
  /** `kpi-setup:Edit`: offers the next step of the lifecycle. */
  canCommand: boolean;
}

/** What the dialog closes with: open the form, or run the next lifecycle step. */
export type EvaluationPeriodDetailsResult = 'edit' | PeriodCommand;

/** One period: where it is in its lifecycle, its dates against today and its scorecards. */
@Component({
  selector: 'app-evaluation-period-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, StatusBadgeComponent],
  template: `
    @let p = data.period;
    <header class="head">
      <span class="head__icon" aria-hidden="true"><mat-icon>calendar_month</mat-icon></span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ p.name }}</h2>
        <p>
          <app-status-badge [status]="p.status" />
          <span
            >{{ data.companyName }} · {{ p.periodType }} · {{ range(p.startDate, p.endDate) }}</span
          >
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <ol class="steps" aria-label="Lifecycle">
        @for (step of steps; track step.status; let i = $index) {
          <li
            class="step"
            [class.step--done]="i < currentStep"
            [class.step--current]="i === currentStep"
            [attr.aria-current]="i === currentStep ? 'step' : null"
          >
            <span class="step__mark" aria-hidden="true">
              @if (i < currentStep || (i === currentStep && p.status === 'Closed')) {
                <mat-icon>check</mat-icon>
              } @else if (i === currentStep) {
                {{ i + 1 }}
              }
            </span>
            <span class="step__text">
              <strong>{{ step.status }}</strong>
              <span>{{ step.text }}</span>
            </span>
          </li>
        }
      </ol>

      <div class="grid">
        <section aria-labelledby="period-dates-title">
          <h3 class="section-title" id="period-dates-title">Dates</h3>
          <div class="dates" aria-hidden="true">
            <div class="dates__track">
              <span
                class="dates__fill"
                [style.left.%]="dates().period.left"
                [style.width.%]="dates().period.width"
              ></span>
              @if (dates().due; as due) {
                <span
                  class="dates__due"
                  [style.left.%]="due.left"
                  [style.width.%]="due.width"
                ></span>
              }
              @if (dates().today !== null) {
                <span class="dates__today" [style.left.%]="dates().today"></span>
              }
            </div>
          </div>
          <dl class="dates__labels">
            <div>
              <dt>Start</dt>
              <dd>{{ long(p.startDate) }}</dd>
            </div>
            <div [class.dates__label--end]="!p.submissionDueDate">
              <dt>End</dt>
              <dd>{{ long(p.endDate) }}</dd>
            </div>
            @if (p.submissionDueDate) {
              <div class="dates__label--end">
                <dt>Submission due</dt>
                <dd>{{ long(p.submissionDueDate) }}</dd>
              </div>
            }
          </dl>
          <dl class="facts">
            <div>
              <dt>Company</dt>
              <dd>{{ data.companyName }}</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{{ p.periodType }} · {{ days }} days</dd>
            </div>
            <div>
              <dt>Submission window</dt>
              <dd>{{ window }}</dd>
            </div>
            <div>
              <dt>HR final review</dt>
              <dd>{{ p.requiresHrReview ? 'Required' : 'Not required' }}</dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="period-scorecards-title">
          <h3 class="section-title" id="period-scorecards-title">Scorecards</h3>
          @if (data.funnel; as f) {
            <dl class="funnel">
              @for (stage of stages(f); track stage.label) {
                <div class="funnel__row">
                  <dt>{{ stage.label }}</dt>
                  <dd>
                    <span class="funnel__bar" aria-hidden="true">
                      <span
                        [class]="'funnel__fill funnel__fill--' + stage.tone"
                        [style.width.%]="f.assigned ? (stage.value / f.assigned) * 100 : 0"
                      ></span>
                    </span>
                    <span class="funnel__value">{{ stage.value }}</span>
                  </dd>
                </div>
              }
            </dl>
            <p class="note">
              @if (f.assigned === 0) {
                No KPIs are assigned in this period yet.
              } @else if (p.status === 'Closed' && f.averageScore !== null) {
                Average score of the finalized scorecards: {{ f.averageScore.toFixed(1) }}.
              } @else if (p.submissionDueDate) {
                A late submission is still accepted after the due date.
              }
            </p>
          } @else {
            <p class="note">The scorecards could not be loaded.</p>
          }
        </section>
      </div>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      <span class="foot__note">{{ footNote }}</span>
      <span class="spacer"></span>
      <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      @if (data.canEdit) {
        <button mat-stroked-button type="button" [mat-dialog-close]="'edit'">
          <mat-icon>edit</mat-icon>Edit
        </button>
      }
      @if (data.canCommand && command; as c) {
        <button mat-flat-button type="button" [mat-dialog-close]="c.command">
          <mat-icon>{{ c.icon }}</mat-icon
          >{{ c.label }}
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 18px 16px 14px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .head__icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 12px;
      color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 9%, var(--mat-sys-surface));
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 4px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 19px;
      font-weight: 700;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 20px;
      padding: 20px 22px !important;
      max-height: 74vh;
    }
    .steps {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .step {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .step--current {
      border-color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 5%, var(--mat-sys-surface));
    }
    .step__mark {
      display: grid;
      flex: none;
      place-items: center;
      width: 22px;
      height: 22px;
      border: 2px solid var(--mat-sys-outline-variant);
      border-radius: 50%;
      font-size: 11px;
      font-weight: 700;
      box-sizing: border-box;
    }
    .step__mark mat-icon {
      font-size: 15px;
      width: 15px;
      height: 15px;
    }
    .step--done .step__mark {
      border-color: transparent;
      color: #fff;
      background: light-dark(#0f9d76, #34d399);
    }
    .step--current .step__mark {
      border-color: transparent;
      color: var(--mat-sys-on-primary);
      background: var(--app-color-primary);
    }
    .step__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .step__text strong {
      font-size: 13.5px;
    }
    .step__text span {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .step:not(.step--done):not(.step--current) .step__text strong {
      color: var(--mat-sys-on-surface-variant);
    }
    .grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 0.85fr);
      gap: 24px;
    }
    .section-title {
      margin: 0 0 12px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .dates__track {
      position: relative;
      height: 8px;
      margin: 8px 0;
      border-radius: 4px;
      background: var(--mat-sys-surface-container-high);
    }
    .dates__fill {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 4px;
      background: var(--app-color-primary);
    }
    .dates__due {
      position: absolute;
      top: 3px;
      height: 2px;
      background: repeating-linear-gradient(
        90deg,
        var(--mat-sys-on-surface-variant) 0 5px,
        transparent 5px 9px
      );
    }
    .dates__today {
      position: absolute;
      top: -6px;
      bottom: -6px;
      width: 2px;
      margin-left: -1px;
      background: var(--mat-sys-error);
    }
    .dates__labels {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin: 10px 0 14px;
    }
    .dates__labels dt {
      font-size: 11px;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .dates__labels dd {
      margin: 0;
      font-size: 14px;
      font-weight: 700;
    }
    .dates__label--end {
      text-align: right;
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      overflow: hidden;
    }
    .facts > div {
      padding: 10px 14px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .facts > div:nth-child(odd) {
      border-right: 1px solid var(--mat-sys-outline-variant);
    }
    .facts > div:nth-last-child(-n + 2) {
      border-bottom: 0;
    }
    .facts dt {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .facts dd {
      margin: 2px 0 0;
      font-size: 14px;
      font-weight: 600;
    }
    .funnel {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin: 0;
    }
    .funnel__row {
      display: grid;
      grid-template-columns: 128px minmax(0, 1fr);
      align-items: center;
      gap: 10px;
    }
    .funnel__row dt {
      font-size: 13px;
    }
    .funnel__row dd {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0;
    }
    .funnel__bar {
      flex: 1;
      height: 8px;
      border-radius: 4px;
      overflow: hidden;
      background: var(--mat-sys-surface-container-high);
    }
    .funnel__fill {
      display: block;
      height: 100%;
      border-radius: 4px;
    }
    .funnel__fill--navy {
      background: var(--app-color-primary);
    }
    .funnel__fill--blue {
      background: light-dark(#3b6fb6, #7aa7e6);
    }
    .funnel__fill--teal {
      background: light-dark(#0f766e, #2dd4bf);
    }
    .funnel__fill--green {
      background: light-dark(#0f9d76, #34d399);
    }
    .funnel__value {
      min-width: 28px;
      font-size: 14px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      text-align: right;
    }
    .note {
      margin: 12px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .spacer {
      flex: 1;
    }
    @media (max-width: 719.98px) {
      .steps,
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class EvaluationPeriodDetailsDialogComponent {
  protected readonly data = inject<EvaluationPeriodDetailsData>(MAT_DIALOG_DATA);

  protected readonly steps = PERIOD_STEPS;
  protected readonly currentStep = PERIOD_STEPS.findIndex(
    (s) => s.status === this.data.period.status,
  );
  protected readonly command = nextCommand(this.data.period.status);
  protected readonly days = periodDays(this.data.period.startDate, this.data.period.endDate);
  protected readonly window = this.data.period.submissionDueDate
    ? dueOffsetText(this.data.period.endDate, this.data.period.submissionDueDate)
    : 'No due date';
  protected readonly range = dateRange;
  protected readonly long = longDate;

  /** The period, the time after it up to the due date, and today, on one bar. */
  protected readonly dates = computed(() => {
    const p = this.data.period;
    const due = p.submissionDueDate && p.submissionDueDate > p.endDate ? p.submissionDueDate : null;
    const w = { start: p.startDate, end: due ?? p.endDate };
    const after = due ? barGeometry(p.endDate, due, w) : null;
    return {
      period: barGeometry(p.startDate, p.endDate, w)!,
      due: after ? { left: after.left, width: after.width } : null,
      today: todayOffset(this.data.today, w),
    };
  });

  protected stages(f: ScorecardFunnel) {
    return [
      { label: 'Assigned', value: f.assigned, tone: 'navy' },
      { label: 'Submitted', value: f.submitted, tone: 'blue' },
      { label: 'Manager approved', value: f.approved, tone: 'teal' },
      { label: 'Finalized', value: f.finalized, tone: 'green' },
    ];
  }

  protected readonly footNote = ((): string => {
    const p = this.data.period;
    switch (p.status) {
      case 'Draft':
        return 'Activate it when employees should start recording results';
      case 'Active':
        return this.data.today > p.endDate
          ? `Ended ${longDate(p.endDate)}: complete it to stop new submissions`
          : `Runs until ${longDate(p.endDate)}; complete it once it is over`;
      case 'Completed':
        return 'Close it once every review is finished';
      case 'Closed':
        return 'Closed: scores are final';
    }
  })();
}
