import { Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { UnpaidLeavePreview } from '../../../core/models/leave.models';
import { shortDate } from './leave-application-utils';

/** Which days the sandwich rule makes unpaid because of a request; nothing when there are none. */
@Component({
  selector: 'app-unpaid-days-notice',
  imports: [MatIconModule],
  template: `
    <div aria-live="polite">
      @if (unpaid().length) {
        <div class="notice">
          <mat-icon aria-hidden="true">money_off</mat-icon>
          <div>
            <strong>{{ title() }}</strong>
            <ul>
              @for (d of unpaid(); track d.date) {
                <li>
                  {{ date(d.date) }}
                  @if (d.applicationNo) {
                    · in {{ d.applicationNo }}
                  }
                </li>
              }
            </ul>
            <span>This leave is on both sides of a holiday or weekend (sandwich rule).</span>
          </div>
        </div>
      }
      @if (closed().length) {
        <p class="closed">
          {{ closed() }} would be unpaid too, but stays paid: the payroll of that month is finished.
        </p>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .notice {
      display: flex;
      gap: 10px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: light-dark(#fef3c7, #3f2d0a);
      color: light-dark(#92400e, #fcd34d);
      font-size: 13px;
    }
    mat-icon {
      flex: none;
    }
    ul {
      margin: 4px 0;
      padding-left: 18px;
    }
    .closed {
      margin: 6px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class UnpaidDaysNoticeComponent {
  readonly days = input.required<readonly UnpaidLeavePreview[]>();
  /** Undecided requests count too, so the days are only possible ones. */
  readonly possible = input(false);

  protected readonly unpaid = computed(() => this.days().filter((d) => !d.monthClosed));
  protected readonly closed = computed(() =>
    this.days()
      .filter((d) => d.monthClosed)
      .map((d) => shortDate(d.date))
      .join(', '),
  );
  protected readonly title = computed(() => {
    const n = this.unpaid().length;
    const days = `${n} day${n === 1 ? '' : 's'}`;
    return this.possible()
      ? `${days} may become unpaid if this is approved`
      : `${days} will become unpaid when you approve`;
  });
  protected readonly date = shortDate;
}
