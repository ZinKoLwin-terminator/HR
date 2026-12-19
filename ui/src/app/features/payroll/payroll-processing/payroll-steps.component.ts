import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PAYROLL_RUN_STATUSES, PayrollRun } from '../../../core/models/payroll.models';
import { dayMonth } from '../employee-salaries/employee-salary-utils';

const LABELS = ['Draft', 'Pending approval', 'Approved', 'Paid'];

/** Draft → Pending approval → Approved → Paid, compact (period card) or with who/when (review). */
@Component({
  selector: 'app-payroll-steps',
  imports: [MatIconModule],
  template: `
    <ol class="steps" [class.steps--detailed]="detailed()" aria-label="Payroll status">
      @for (step of steps(); track step.label; let i = $index) {
        <li
          class="step"
          [class.is-done]="step.state === 'done'"
          [class.is-current]="step.state === 'current'"
          [attr.aria-current]="step.state === 'current' ? 'step' : null"
        >
          <span class="step__dot" aria-hidden="true">
            @if (step.state === 'done') {
              <mat-icon>check</mat-icon>
            } @else {
              {{ i + 1 }}
            }
          </span>
          <span class="step__text">
            <span class="step__label">{{ step.label }}</span>
            @if (detailed()) {
              <span class="step__sub">{{ step.sub }}</span>
            }
          </span>
          <span class="cdk-visually-hidden">{{
            step.state === 'done' ? '(done)' : step.state === 'current' ? '(current)' : ''
          }}</span>
        </li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
      --navy: var(--app-sidebar-bg-solid, var(--app-color-primary));
      --done: light-dark(var(--app-color-primary-lighter), var(--app-color-accent));
    }
    .steps {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .step {
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
    }
    .step + .step::before {
      content: '';
      width: 18px;
      height: 1px;
      margin-right: 2px;
      background: var(--mat-sys-outline-variant);
    }
    .step__dot {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 22px;
      height: 22px;
      border: 1.5px solid var(--mat-sys-outline);
      border-radius: 50%;
      background: var(--app-card-bg);
      font-size: 11.5px;
      font-weight: 800;

      mat-icon {
        width: 14px;
        height: 14px;
        font-size: 14px;
      }
    }
    .step__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .step.is-current {
      color: var(--mat-sys-on-surface);
      font-weight: 700;
    }
    .step.is-current .step__dot {
      border-color: var(--navy);
      background: var(--navy);
      color: #fff;
    }
    .step.is-done .step__dot {
      border-color: var(--done);
      background: var(--done);
      color: #fff;
    }

    .steps--detailed {
      flex-wrap: nowrap;
      gap: 12px;

      .step {
        flex: 1 1 0;
        min-width: 0;
        gap: 10px;
      }
      .step:last-child {
        flex: 0 1 auto;
      }
      .step + .step::before {
        display: none;
      }
      .step:not(:last-child)::after {
        content: '';
        flex: 1 1 24px;
        min-width: 16px;
        height: 2px;
        border-radius: 2px;
        background: var(--mat-sys-outline-variant);
      }
      .step.is-done:not(:last-child)::after {
        background: var(--done);
      }
      .step__dot {
        width: 30px;
        height: 30px;
        font-size: 13px;
      }
      .step__label {
        font-size: 14px;
        font-weight: 700;
        color: var(--mat-sys-on-surface);
        white-space: nowrap;
      }
      .step:not(.is-current):not(.is-done) .step__label {
        color: var(--mat-sys-on-surface-variant);
      }
      .step__sub {
        overflow: hidden;
        font-size: 12px;
        font-weight: 400;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--mat-sys-on-surface-variant);
      }
    }

    @media (max-width: 959px) {
      .steps--detailed {
        flex-wrap: wrap;
        .step {
          flex: 1 1 40%;
        }
        .step::after {
          display: none;
        }
      }
    }
  `,
})
export class PayrollStepsComponent {
  readonly run = input.required<PayrollRun>();
  /** Shows who did each step and when. */
  readonly detailed = input(false);

  protected readonly steps = computed(() => {
    const r = this.run();
    const index = PAYROLL_RUN_STATUSES.indexOf(r.status);
    const by = (who: string | null | undefined) => (who ? ` · ${who}` : '');
    const subs = [
      index > 0 ? 'Done' : 'Not processed yet',
      r.processedOn ? `Processed ${dayMonth(r.processedOn, false)}${by(r.processedBy)}` : 'Waiting',
      r.approvedOn ? `Approved ${dayMonth(r.approvedOn, false)}${by(r.approvedBy)}` : 'Waiting',
      r.paidOn ? `Paid ${dayMonth(r.paidOn, false)}` : `Due ${dayMonth(r.payDate, false)}`,
    ];
    return LABELS.map((label, i) => ({
      label,
      sub: subs[i],
      // A paid period is finished: every step is done.
      state:
        i < index || r.status === 'Paid' ? 'done' : i === index ? 'current' : ('todo' as const),
    }));
  });
}

/** The status pill: grey draft, amber pending, blue approved, green paid. */
@Component({
  selector: 'app-payroll-status',
  template: `<span [class]="'pill pill--' + tone()">{{ label() }}</span>`,
  styles: `
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      white-space: nowrap;

      &::before {
        content: '';
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: currentColor;
      }
    }
    .pill--draft {
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .pill--pending {
      background: light-dark(#fef3c7, rgb(180 83 9 / 25%));
      color: light-dark(#92400e, #fcd34d);
    }
    .pill--approved {
      background: light-dark(#dbeafe, rgb(29 78 216 / 25%));
      color: light-dark(#1d4ed8, #93c5fd);
    }
    .pill--paid {
      background: var(--app-success-container, #dcfce7);
      color: var(--app-on-success-container, #166534);
    }
  `,
})
export class PayrollStatusComponent {
  readonly status = input.required<PayrollRun['status']>();
  protected readonly label = computed(() =>
    this.status() === 'Pending Approval' ? 'Pending approval' : this.status(),
  );
  protected readonly tone = computed(
    () =>
      ({ Draft: 'draft', 'Pending Approval': 'pending', Approved: 'approved', Paid: 'paid' })[
        this.status()
      ],
  );
}
