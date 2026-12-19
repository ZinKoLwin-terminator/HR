import { Component, input } from '@angular/core';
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
}

/**
 * Counts beside a list page's title (the Organization list look): one slim line of
 * "label count" pairs. Project it into the page header's `[pageTools]` slot.
 */
@Component({
  selector: 'app-list-summary',
  imports: [MatTooltipModule],
  template: `
    <section class="summary" [attr.aria-label]="label()">
      @for (item of items(); track item.label) {
        <div
          class="summary__item"
          [attr.data-tone]="item.tone ?? 'neutral'"
          [matTooltip]="item.hint ?? ''"
        >
          <span class="summary__label">{{ item.label }}</span>
          <strong class="summary__value">{{ item.value ?? '–' }}</strong>
        </div>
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
}
