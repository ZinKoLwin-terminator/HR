import { DatePipe } from '@angular/common';
import { Component, computed, input, signal } from '@angular/core';
import { UpcomingEvent, UpcomingEventType } from '../../../core/models/dashboard.models';
import { relativeDay } from '../dashboard-utils';

type Filter = 'All' | 'Holidays' | 'People';
const FILTERS: readonly Filter[] = ['All', 'Holidays', 'People'];

const TONES: Record<UpcomingEventType, string> = {
  Holiday: 'holiday',
  Birthday: 'birthday',
  'Work Anniversary': 'anniversary',
  Leave: 'leave',
  Probation: 'probation',
};

/** Holidays and people's dates (birthdays, anniversaries, probation ends, leave) in the next 30 days. */
@Component({
  selector: 'app-upcoming-events-card',
  imports: [DatePipe],
  template: `
    <section class="card" aria-labelledby="events-heading">
      <div class="card__header">
        <div>
          <h2 id="events-heading">Coming up</h2>
          <p>Next 30 days</p>
        </div>
      </div>
      <div class="tabs" role="group" aria-label="Show">
        @for (f of filters; track f) {
          <button
            type="button"
            class="tabs__tab"
            [class.tabs__tab--on]="filter() === f"
            [attr.aria-pressed]="filter() === f"
            (click)="filter.set(f)"
          >
            {{ f }}
          </button>
        }
      </div>
      <ul class="list">
        @for (e of shown(); track e.date + e.title + e.type) {
          <li class="event">
            <span class="badge" [attr.data-tone]="tone(e.type)" aria-hidden="true">
              <span class="badge__month">{{ e.date | date: 'MMM' }}</span>
              <span class="badge__day">{{ e.date | date: 'dd' }}</span>
            </span>
            <div class="event__text">
              <span class="event__title">{{ e.title }}</span>
              <span class="event__meta"
                ><span class="cdk-visually-hidden">{{ e.date | date: 'fullDate' }} · </span
                >{{ e.subtitle }}</span
              >
            </div>
            <span class="event__when">{{ when(e.date) }}</span>
          </li>
        } @empty {
          <li class="muted empty">Nothing in the next 30 days.</li>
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
    .tabs {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
      padding: 4px;
      margin-bottom: 8px;
      border-radius: 10px;
      background: var(--mat-sys-surface-container-high);
    }
    .tabs__tab {
      padding: 6px 8px;
      border: 0;
      border-radius: 7px;
      background: none;
      font: var(--mat-sys-label-large);
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;
    }
    .tabs__tab--on {
      background: var(--app-card-bg);
      color: var(--app-color-primary);
      box-shadow: 0 1px 2px rgb(0 0 0 / 10%);
    }
    .tabs__tab:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .event {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 9px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .event:last-child {
      border-bottom: 0;
    }
    .badge {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 42px;
      height: 42px;
      border-radius: 10px;
      line-height: 1;
      background: var(--tone-bg);
      color: var(--tone-fg);
    }
    .badge__month {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .badge__day {
      margin-top: 2px;
      font-size: 18px;
      font-weight: 700;
    }
    .event__text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .event__title {
      font: var(--mat-sys-title-small);
      font-weight: 600;
    }
    .event__meta {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .event__when {
      flex: none;
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .empty {
      padding: 16px 0;
    }
    [data-tone='holiday'] {
      --tone-bg: var(--app-warning-container);
      --tone-fg: var(--app-on-warning-container);
    }
    [data-tone='birthday'] {
      --tone-bg: light-dark(#fde7ef, #4a1a2c);
      --tone-fg: light-dark(#b0245a, #ffb1cb);
    }
    [data-tone='anniversary'] {
      --tone-bg: var(--app-success-container);
      --tone-fg: var(--app-on-success-container);
    }
    [data-tone='leave'] {
      --tone-bg: light-dark(#ece9fd, #2c2552);
      --tone-fg: light-dark(#5b3fd1, #c9bdff);
    }
    [data-tone='probation'] {
      --tone-bg: light-dark(#dff1fb, #0c3347);
      --tone-fg: light-dark(#0b5f8a, #9fd8f5);
    }
  `,
})
export class UpcomingEventsCardComponent {
  readonly events = input.required<UpcomingEvent[]>();
  readonly today = input.required<string>();
  /** How many to show (the card shares its row height with its neighbours). */
  readonly limit = input(5);

  protected readonly filters = FILTERS;
  protected readonly filter = signal<Filter>('All');

  protected readonly shown = computed(() => {
    const f = this.filter();
    return this.events()
      .filter((e) => f === 'All' || (f === 'Holidays') === (e.type === 'Holiday'))
      .slice(0, this.limit());
  });

  protected tone(type: UpcomingEventType): string {
    return TONES[type];
  }

  protected when(date: string): string {
    return relativeDay(date, this.today());
  }
}
