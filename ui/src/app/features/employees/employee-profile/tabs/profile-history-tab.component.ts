import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { HistoryEventType } from '../../../../core/models/employee-extras.models';
import { EmploymentHistoryDataService } from '../../../../core/services/data/employee-extras-data.services';
import { errorMessage } from '../../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { AppDatePipe } from '../../../../shared/pipes/app-date.pipe';
import { safeValue } from '../../../../shared/utilities/resource-value';

const ICONS: Record<HistoryEventType, string> = {
  Joined: 'arrow_forward',
  Confirmation: 'check',
  Promotion: 'trending_up',
  Transfer: 'swap_horiz',
  'Salary Revision': 'attach_money',
  'Contract Change': 'description',
  'Status Change': 'sync_alt',
  Exit: 'logout',
};

type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

/** Colour of an event's icon and chip. */
const TONES: Record<HistoryEventType, Tone> = {
  Joined: 'neutral',
  Confirmation: 'success',
  Promotion: 'info',
  Transfer: 'info',
  'Salary Revision': 'success',
  'Contract Change': 'warning',
  'Status Change': 'warning',
  Exit: 'danger',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

@Component({
  selector: 'app-profile-history-tab',
  imports: [AppDatePipe, MatButtonModule, MatIconModule, MatProgressBarModule, EmptyStateComponent],
  template: `
    <section class="p-card" aria-labelledby="hist-heading">
      <div class="p-card__head">
        <div>
          <h2 id="hist-heading">Employment history</h2>
          <p>Changes made in the app are added automatically.</p>
        </div>
        <span class="order">Newest first</span>
      </div>
      <div class="p-card__body">
        @if (history.isLoading() && !entries().length) {
          <mat-progress-bar mode="indeterminate" aria-label="Loading history" />
        } @else if (history.error()) {
          <app-empty-state icon="error" title="History could not be loaded" [message]="errorText()">
            <button mat-flat-button type="button" (click)="history.reload()">Try again</button>
          </app-empty-state>
        } @else if (entries().length) {
          <ol class="timeline">
            @for (entry of entries(); track entry.id) {
              @let tone = toneOf(entry.type);
              <li>
                <time class="timeline__date" [attr.datetime]="entry.date">
                  <span class="timeline__day">{{ dayMonth(entry.date) }}</span>
                  <span class="timeline__year">{{ entry.date.slice(0, 4) }}</span>
                </time>
                <span class="timeline__icon" [attr.data-tone]="tone" aria-hidden="true"
                  ><mat-icon>{{ icon(entry.type) }}</mat-icon></span
                >
                <div class="timeline__body">
                  <div class="timeline__head">
                    <span class="timeline__title">{{ entry.title }}</span>
                    <span class="chip" [class]="'chip--' + tone">{{ entry.type }}</span>
                  </div>
                  <p>{{ entry.details }}</p>
                  <span class="timeline__by">
                    <span class="sr-only">{{ entry.date | appDate }} · </span>Recorded by
                    {{ entry.recordedBy }}
                  </span>
                </div>
              </li>
            }
          </ol>
        } @else {
          <app-empty-state icon="history" title="No history yet" />
        }
      </div>
    </section>
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    .order {
      font-size: 12px;
      font-weight: 600;
      color: var(--app-color-primary);
      white-space: nowrap;
    }
    .timeline {
      list-style: none;
      margin: 0;
      padding: 4px 0 0;
      max-width: 760px;
    }
    .timeline li {
      position: relative;
      display: grid;
      grid-template-columns: 64px 36px minmax(0, 1fr);
      gap: 14px;
      padding-bottom: 22px;
    }
    .timeline li:last-child {
      padding-bottom: 4px;
    }
    // Line joining the icons.
    .timeline li:not(:last-child)::before {
      content: '';
      position: absolute;
      left: calc(64px + 14px + 17px);
      top: 40px;
      bottom: 4px;
      width: 2px;
      border-radius: 1px;
      background: var(--mat-sys-outline-variant);
    }
    .timeline__date {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      padding-top: 2px;
      text-align: right;
    }
    .timeline__day {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
      white-space: nowrap;
    }
    .timeline__year {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .timeline__icon {
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .timeline__icon mat-icon {
      font-size: 19px;
      width: 19px;
      height: 19px;
    }
    .timeline__icon[data-tone='success'] {
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .timeline__icon[data-tone='warning'] {
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    .timeline__icon[data-tone='danger'] {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .timeline__icon[data-tone='info'] {
      background: light-dark(#e6e9fd, #23284d);
      color: light-dark(#4338ca, #c7cdfb);
    }
    .timeline__body {
      min-width: 0;
      padding-top: 1px;
    }
    .timeline__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .timeline__title {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .timeline__body p {
      margin: 3px 0 4px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface);
    }
    .timeline__by {
      font-size: 11.5px;
      color: var(--app-color-primary);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    @media (max-width: 599.98px) {
      .timeline li {
        grid-template-columns: 48px 32px minmax(0, 1fr);
        gap: 10px;
      }
      .timeline li:not(:last-child)::before {
        left: calc(48px + 10px + 15px);
      }
    }
  `,
})
export class ProfileHistoryTabComponent {
  readonly employeeId = input.required<number>();
  private readonly historyApi = inject(EmploymentHistoryDataService);

  protected readonly errorText = computed(() =>
    this.history.error() ? errorMessage(this.history.error()) : '',
  );
  protected readonly history = rxResource({
    params: () => ({ id: this.employeeId() }),
    stream: ({ params }) =>
      this.historyApi.query({
        pageIndex: 0,
        pageSize: 200,
        filters: { employeeId: params.id },
        sort: { active: 'date', direction: 'desc' },
      }),
  });
  protected readonly entries = computed(() => safeValue(this.history)?.items ?? []);

  protected icon(type: HistoryEventType): string {
    return ICONS[type];
  }

  protected toneOf(type: HistoryEventType): Tone {
    return TONES[type];
  }

  /** "12 Apr" from yyyy-MM-dd (the year is shown on its own line). */
  protected dayMonth(iso: string): string {
    const [, month, day] = iso.split('-').map(Number);
    return `${day} ${MONTHS[month - 1] ?? ''}`;
  }
}
