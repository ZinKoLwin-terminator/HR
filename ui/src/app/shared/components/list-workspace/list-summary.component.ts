import { Component, input, output } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';

/** Colour of a summary count. */
export type ListSummaryTone = 'primary' | 'success' | 'neutral' | 'warning' | 'danger' | 'info';

/** One count in a {@link ListSummaryComponent}. */
export interface ListSummaryItem {
  label: string;
  /** The count; `null` or `undefined` shows a dash (still loading). */
  value: number | string | null | undefined;
  tone?: ListSummaryTone;
  /** Tooltip. */
  hint?: string;
  /**
   * Opt-in: the filter value this count stands for. The item then shows as a toggle button
   * that emits it through `filterChange`, a shortcut to the page's own filter.
   */
  filter?: string;
}

/**
 * Counts beside a list page's title (the Organization list look): one slim line of
 * "label count" pairs. Project it into the page header's `[pageTools]` slot.
 *
 * Items with a `filter` are toggle buttons: choosing one emits its value, choosing the active
 * one again emits `null` (the page clears that filter). The page keeps the state and passes it
 * back as `activeFilter`; its Filter drawer stays the main control.
 */
@Component({
  selector: 'app-list-summary',
  imports: [MatTooltipModule],
  template: `
    <section class="summary" [attr.aria-label]="label()">
      @for (item of items(); track item.label) {
        @if (item.filter !== undefined) {
          <button
            type="button"
            class="summary__item summary__item--filter"
            [class.is-on]="item.filter === activeFilter()"
            [attr.data-tone]="item.tone ?? 'neutral'"
            [attr.aria-pressed]="item.filter === activeFilter()"
            [matTooltip]="item.hint ?? ''"
            (click)="choose(item.filter)"
          >
            <span class="summary__label">{{ item.label }}</span>
            <strong class="summary__value">{{ item.value ?? '–' }}</strong>
          </button>
        } @else {
          <div
            class="summary__item"
            [attr.data-tone]="item.tone ?? 'neutral'"
            [matTooltip]="item.hint ?? ''"
          >
            <span class="summary__label">{{ item.label }}</span>
            <strong class="summary__value">{{ item.value ?? '–' }}</strong>
          </div>
        }
      }
    </section>
  `,
  styles: `
    :host {
      display: inline-flex;
      max-width: 100%;
    }
    .summary {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      min-height: 32px;
      padding: 0 4px;
      border: 1px solid var(--apex-line);
      border-radius: 8px;
      background: var(--apex-surface);
      box-sizing: border-box;
    }
    .summary__item {
      display: flex;
      align-items: baseline;
      gap: 6px;
      padding: 0 10px;
      white-space: nowrap;
      font-size: 12.1px;
      line-height: 30px;
    }
    .summary__item + .summary__item {
      border-left: 1px solid var(--apex-line);
    }
    .summary__item--filter {
      margin: 0;
      border-top: 0;
      border-right: 0;
      border-bottom: 0;
      border-radius: 0;
      background: transparent;
      font: inherit;
      font-size: 12.1px;
      line-height: 30px;
      color: inherit;
      cursor: pointer;
    }
    /* Marks the counts that filter apart from the plain ones, without hovering. */
    .summary__item--filter .summary__label {
      text-decoration: underline dotted var(--apex-muted);
      text-underline-offset: 3px;
    }
    .summary__item--filter:first-child {
      border-left: 0;
    }
    .summary__item--filter:hover {
      background: var(--apex-hover);
    }
    .summary__item--filter.is-on {
      background: var(--apex-tint);
      box-shadow: inset 0 -2px 0 var(--count-fg);
    }
    .summary__item--filter:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .summary__item[data-tone='primary'] {
      --count-fg: var(--apex-active-ink);
    }
    .summary__item[data-tone='success'] {
      --count-fg: var(--app-on-success-container);
    }
    .summary__item[data-tone='neutral'] {
      --count-fg: var(--apex-muted);
    }
    .summary__item[data-tone='warning'] {
      --count-fg: light-dark(#b45309, #fcd34d);
    }
    .summary__item[data-tone='danger'] {
      --count-fg: var(--mat-sys-error);
    }
    .summary__item[data-tone='info'] {
      --count-fg: light-dark(#1d4ed8, #93c5fd);
    }
    .summary__label {
      font-weight: 550;
      color: var(--apex-side-ink);
    }
    .summary__value {
      font-weight: 650;
      color: var(--count-fg);
      font-variant-numeric: tabular-nums;
    }
    @media (max-width: 719.98px) {
      :host,
      .summary {
        display: flex;
        width: 100%;
      }
      .summary__item {
        flex: 1 1 0;
        min-width: 0;
        padding-right: 8px;
      }
    }
  `,
})
export class ListSummaryComponent {
  readonly items = input.required<ListSummaryItem[]>();
  /** Accessible name of the group, e.g. "Leave applications summary". */
  readonly label = input('Summary');
  /** The `filter` of the item the page has applied; `null` when none is. */
  readonly activeFilter = input<string | null>(null);
  /** A filter item was chosen: its `filter`, or `null` when it was already the active one. */
  readonly filterChange = output<string | null>();

  protected choose(filter: string): void {
    this.filterChange.emit(filter === this.activeFilter() ? null : filter);
  }
}
