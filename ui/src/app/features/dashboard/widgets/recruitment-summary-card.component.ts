import { DatePipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RecruitmentSummary } from '../../../core/models/dashboard.models';

/** The data says "Selected"; the funnel calls that step "Offer". */
const STAGE_LABELS: Record<string, string> = { Selected: 'Offer' };

/** Hiring: the pipeline funnel, the busiest open positions and this week's interviews. */
@Component({
  selector: 'app-recruitment-summary-card',
  imports: [DatePipe, RouterLink],
  template: `
    <section class="card" aria-labelledby="hiring-heading">
      <div class="card__header">
        <div>
          <h2 id="hiring-heading">Hiring</h2>
          <p>
            {{ recruitment().openPositions }} open position{{
              recruitment().openPositions === 1 ? '' : 's'
            }}
          </p>
        </div>
        <a routerLink="/recruitment/pipeline" class="link-button">Pipeline ›</a>
      </div>
      <ul class="funnel" aria-label="Applications by stage">
        @for (f of recruitment().funnel; track f.label; let i = $index) {
          <li>
            <span class="funnel__label">{{ stage(f.label) }}</span>
            <span class="funnel__track" aria-hidden="true"
              ><span
                class="funnel__fill"
                [attr.data-step]="i"
                [style.width.%]="width(f.count)"
              ></span
            ></span>
            <span class="funnel__count num">{{ f.count }}</span>
          </li>
        }
      </ul>

      @if (openings().length) {
        <h3 class="section-title">Open positions</h3>
        <ul class="rows">
          @for (o of openings(); track o.id) {
            <li>
              <span
                ><strong>{{ o.title }}</strong>
                @if (o.department) {
                  <span class="muted"> · {{ o.department }}</span>
                }
              </span>
              <span class="muted"
                >{{ o.applicants }} applicant{{ o.applicants === 1 ? '' : 's' }}</span
              >
            </li>
          }
        </ul>
      }

      <h3 class="section-title">Interviews this week</h3>
      <ul class="rows">
        @for (i of interviews(); track i.id) {
          <li>
            <span
              ><strong>{{ i.candidateName }}</strong
              ><span class="muted"> · {{ i.jobTitle }}</span></span
            >
            <span class="muted num">{{ i.date | date: 'EEE' }} {{ i.startTime }}</span>
          </li>
        } @empty {
          <li class="muted">None scheduled.</li>
        }
      </ul>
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
    .funnel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .funnel li {
      display: grid;
      grid-template-columns: 84px minmax(0, 1fr) 28px;
      align-items: center;
      gap: 12px;
      font: var(--mat-sys-body-medium);
    }
    .funnel__track {
      height: 24px;
      border-radius: 4px;
      background: var(--mat-sys-surface-container);
    }
    .funnel__fill {
      display: block;
      height: 100%;
      min-width: 4px;
      border-radius: 4px;
      background: var(--app-color-primary);
    }
    .funnel__fill[data-step='1'] {
      background: light-dark(#2f6fa8, #3f86c6);
    }
    .funnel__fill[data-step='2'] {
      background: light-dark(#5b8fc0, #5e9ad0);
    }
    .funnel__fill[data-step='3'] {
      background: light-dark(#8fb1d4, #7fb0dc);
    }
    .funnel__count {
      text-align: right;
      font-weight: 600;
    }
    .section-title {
      margin: 16px 0 6px;
      padding-top: 14px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font: var(--mat-sys-label-medium);
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .rows {
      display: flex;
      flex-direction: column;
      gap: 4px;
      list-style: none;
      margin: 0;
      padding: 0;
      font: var(--mat-sys-body-medium);
    }
    .rows li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
    }
    .rows strong {
      font-weight: 600;
    }
  `,
})
export class RecruitmentSummaryCardComponent {
  readonly recruitment = input.required<RecruitmentSummary>();

  protected readonly openings = computed(() => this.recruitment().topOpenings ?? []);
  protected readonly interviews = computed(() => this.recruitment().interviewsThisWeek ?? []);
  private readonly max = computed(() =>
    Math.max(1, ...this.recruitment().funnel.map((f) => f.count)),
  );

  protected stage(label: string): string {
    return STAGE_LABELS[label] ?? label;
  }

  protected width(count: number): number {
    return (count / this.max()) * 100;
  }
}
