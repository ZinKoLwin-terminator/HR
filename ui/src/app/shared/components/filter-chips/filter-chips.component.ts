import { Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { toIsoDate } from '../../utilities/date.util';

/** One applied filter, e.g. `{ key: 'companyId', name: 'Company', label: 'APEX Logistics' }`. */
export interface FilterChip {
  key: string;
  name: string;
  label: string;
}

/** True when a filter value counts as applied (not null, undefined or empty). */
export function hasFilterValue(value: unknown): boolean {
  return value !== null && value !== undefined && value !== '';
}

/** Display text for a filter value: dates as yyyy-mm-dd, booleans as Yes / No. */
export function chipText(value: unknown): string {
  if (value instanceof Date) return toIsoDate(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/**
 * Chips for the applied values of select-style filters, labelled by their options,
 * e.g. `configChips(query.request().filters, [{ key: 'periodId', label: 'Period', options }])`.
 */
export function configChips(
  applied: object | undefined,
  configs: readonly {
    key: string;
    label: string;
    options?: readonly { value: unknown; label: string }[];
  }[],
): FilterChip[] {
  const values = (applied ?? {}) as Record<string, unknown>;
  return configs.flatMap((c) => {
    const value = values[c.key];
    if (!hasFilterValue(value)) return [];
    const label = c.options?.find((o) => o.value === value)?.label ?? chipText(value);
    return [{ key: c.key, name: c.label, label }];
  });
}

/**
 * Removable chips describing the applied filters, shown under the page title
 * (`<app-filter-chips pageFilters …>` inside `<app-page-header>`). Renders
 * nothing when no filter is applied.
 */
@Component({
  selector: 'app-filter-chips',
  imports: [MatIconModule],
  template: `
    @if (chips().length > 0) {
      <div class="chips" role="group" aria-label="Active filters">
        @for (chip of chips(); track chip.key) {
          <span class="chip">
            <span class="chip__key">{{ chip.name }}:</span>
            <span class="chip__value">{{ chip.label }}</span>
            <button
              type="button"
              class="chip__remove"
              [attr.aria-label]="'Remove ' + chip.name + ' filter'"
              (click)="removed.emit(chip.key)"
            >
              <mat-icon>close</mat-icon>
            </button>
          </span>
        }
        <button
          type="button"
          class="chip chip--clear"
          aria-label="Clear all filters"
          (click)="cleared.emit()"
        >
          <mat-icon aria-hidden="true">filter_alt_off</mat-icon>Clear all
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      max-width: 100%;
      height: 26px;
      padding: 0 3px 0 10px;
      box-sizing: border-box;
      border: 1px solid
        color-mix(in srgb, var(--apex-gold, var(--mat-sys-primary)) 35%, transparent);
      border-radius: 999px;
      font-size: 12px;
      line-height: 1;
      color: var(--apex-active-ink, var(--mat-sys-on-secondary-container));
      background: var(--apex-tint, var(--mat-sys-secondary-container));
    }
    .chip__key {
      opacity: 0.75;
    }
    .chip__value {
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chip__remove {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      color: inherit;
      background: transparent;
      cursor: pointer;
    }
    .chip__remove:hover,
    .chip__remove:focus-visible {
      background: color-mix(in srgb, currentColor 14%, transparent);
    }
    .chip__remove mat-icon {
      width: 14px;
      height: 14px;
      font-size: 14px;
    }
    .chip--clear {
      gap: 4px;
      padding: 0 10px 0 8px;
      border-color: var(--apex-line, var(--mat-sys-outline-variant));
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      color: var(--apex-muted, var(--mat-sys-on-surface-variant));
      background: var(--apex-surface, var(--mat-sys-surface));
      cursor: pointer;
    }
    .chip--clear mat-icon {
      width: 14px;
      height: 14px;
      font-size: 14px;
    }
    .chip--clear:hover,
    .chip--clear:focus-visible {
      border-color: var(--mat-sys-error, #b3261e);
      color: var(--mat-sys-error, #b3261e);
    }
  `,
})
export class FilterChipsComponent {
  readonly chips = input<FilterChip[]>([]);
  /** The key of the chip whose remove button was pressed. */
  readonly removed = output<string>();
  /** The "Clear all" chip was pressed. */
  readonly cleared = output<void>();
}
