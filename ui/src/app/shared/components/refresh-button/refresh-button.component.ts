import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';

/**
 * An icon button that reloads the data a page shows, without reloading the app: search, filters,
 * sort and page stay as they are. While `loading` is true the icon turns and clicks are ignored.
 *
 * The button stays focusable while loading (`disabledInteractive`), so a keyboard user who pressed
 * it keeps their place.
 *
 * ```html
 * <app-list-toolbar ...>
 *   <ng-container listTools>
 *     <app-refresh-button
 *       label="Refresh leave requests"
 *       [loading]="applications.isLoading()"
 *       (refresh)="refresh()"
 *     />
 *     <app-excel-actions [iconOnly]="true" ... />
 *   </ng-container>
 * </app-list-toolbar>
 * ```
 */
@Component({
  selector: 'app-refresh-button',
  imports: [MatButtonModule, MatIconModule, MatTooltipModule],
  host: { class: 'no-print' },
  template: `
    <button
      mat-icon-button
      type="button"
      class="refresh"
      matTooltip="Refresh"
      [attr.aria-label]="label()"
      [disabled]="loading()"
      [disabledInteractive]="true"
      [class.refresh--loading]="loading()"
      (click)="onClick()"
    >
      <mat-icon aria-hidden="true">refresh</mat-icon>
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .refresh--loading .mat-icon {
      animation: app-refresh-spin 0.9s linear infinite;
    }
    @keyframes app-refresh-spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .refresh--loading .mat-icon {
        animation: none;
      }
    }
  `,
})
export class RefreshButtonComponent {
  /** Accessible name, e.g. "Refresh leave requests". */
  readonly label = input('Refresh');
  /** True while the page's data is loading: the icon turns and clicks are ignored. */
  readonly loading = input(false);
  /** Emitted when the user asks for fresh data. */
  readonly refresh = output<void>();

  protected onClick(): void {
    if (!this.loading()) {
      this.refresh.emit();
    }
  }
}
