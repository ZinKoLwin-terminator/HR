import { Component, input } from '@angular/core';

/**
 * The toolbar at the top of a list card (the Organization list look):
 *
 * - default content, on the left: the search field and the date filters, which stay in the
 *   toolbar (never in the Filter drawer), plus any view switch;
 * - an `app-filter-popup`, on the right: every other filter;
 * - `[listTools]`, after it behind a divider: Export / Import / Print as icon buttons.
 *
 * ```html
 * <app-list-toolbar label="Filter leave applications">
 *   <app-search-field label="Search" (searchChange)="..." />
 *   <app-period-filter ... />
 *   <app-filter-popup [activeCount]="n">...</app-filter-popup>
 *   <ng-container listTools>
 *     <app-excel-actions [iconOnly]="true" ... />
 *     <button mat-icon-button matTooltip="Print" ...><mat-icon>print</mat-icon></button>
 *   </ng-container>
 * </app-list-toolbar>
 * ```
 *
 * In a list built on `app-data-table`, project it into the table's toolbar slot:
 * `<app-list-toolbar tableToolbar ...>`.
 */
@Component({
  selector: 'app-list-toolbar',
  host: { role: 'search', '[attr.aria-label]': 'label() || null' },
  template: `
    <div class="lt__main"><ng-content /></div>
    <div class="lt__end">
      <ng-content select="app-filter-popup" />
      <div class="lt__tools no-print"><ng-content select="[listTools]" /></div>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      min-width: 0;
      padding: 8px 12px;
      border-bottom: 1px solid color-mix(in srgb, var(--mat-sys-outline-variant) 45%, transparent);
      --mat-button-outlined-container-height: 32px;
      --mat-button-outlined-horizontal-padding: 12px;
      --mat-button-outlined-label-text-size: 12.5px;
      --mat-button-outlined-icon-spacing: 6px;
    }
    /* Inside app-data-table's [tableToolbar] slot, which has its own padding and divider. */
    :host-context(.table-toolbar) {
      flex: 1 1 auto;
      padding: 0;
      border-bottom: 0;
    }
    .lt__main {
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .lt__main ::ng-deep app-search-field {
      flex: 0 1 300px;
    }
    .lt__end {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-left: auto;
    }
    .lt__end:not(:has(*)) {
      display: none;
    }
    .lt__tools {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding-left: 8px;
      border-left: 1px solid var(--apex-line);
    }
    .lt__tools:not(:has(*)) {
      display: none;
    }
    .lt__tools ::ng-deep .mat-mdc-icon-button {
      --mat-icon-button-state-layer-size: 36px;
      width: 36px;
      height: 36px;
      padding: 6px;
      border-radius: 9px;
      color: var(--mat-sys-on-surface-variant);
    }
    .lt__tools ::ng-deep .mat-mdc-icon-button .mat-icon {
      width: 20px;
      height: 20px;
      font-size: 20px;
    }
    .lt__tools ::ng-deep .mat-mdc-icon-button:hover:not(:disabled) {
      color: var(--app-color-primary);
    }
    @media (max-width: 719.98px) {
      .lt__main ::ng-deep app-search-field {
        flex: 1 1 100%;
      }
    }
  `,
})
export class ListToolbarComponent {
  /** Accessible name of the toolbar (it is a search landmark), e.g. "Filter leave applications". */
  readonly label = input('');
}
