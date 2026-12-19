import { Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';

/**
 * Page buttons around the current page: always the first and last page, up to two pages either
 * side of the current one, and `null` where pages are skipped. Seven or fewer pages are all shown.
 */
export function pageWindow(current: number, count: number): (number | null)[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const from = Math.max(1, Math.min(current - 2, count - 6));
  const to = Math.min(count - 2, Math.max(current + 2, 5));
  const pages: (number | null)[] = [0];
  if (from > 1) pages.push(null);
  for (let i = from; i <= to; i++) pages.push(i);
  if (to < count - 2) pages.push(null);
  pages.push(count - 1);
  return pages;
}

/** Default page sizes of a list. */
export const LIST_PAGE_SIZES: readonly number[] = [10, 25, 50, 100];

/**
 * Numbered pager at the foot of a list card (the Organization list look): "Showing 1 – 10 of 42
 * {itemsLabel}", a rows per page choice and numbered page buttons. The parent keeps the page.
 */
@Component({
  selector: 'app-list-pager',
  imports: [MatButtonModule, MatIconModule],
  template: `
    <nav class="pager" [attr.aria-label]="'Pagination for ' + caption()">
      <p class="pager__range" aria-live="polite">
        Showing <strong>{{ rangeStart() }}</strong> – <strong>{{ rangeEnd() }}</strong> of
        <strong>{{ total() }}</strong> {{ itemsLabel() }}
      </p>
      <div class="pager__controls">
        <label class="pager__size">
          <span>Rows per page</span>
          <select [value]="'' + pageSize()" (change)="setPageSize($any($event.target).value)">
            @for (size of pageSizeOptions(); track size) {
              <option [value]="'' + size" [selected]="size === pageSize()">{{ size }}</option>
            }
          </select>
        </label>
        <span class="pager__pages">
          <button
            mat-icon-button
            type="button"
            aria-label="First page"
            [disabled]="pageIndex() === 0"
            (click)="goTo(0)"
          >
            <mat-icon>first_page</mat-icon>
          </button>
          <button
            mat-icon-button
            type="button"
            aria-label="Previous page"
            [disabled]="pageIndex() === 0"
            (click)="goTo(pageIndex() - 1)"
          >
            <mat-icon>chevron_left</mat-icon>
          </button>
          @for (page of pageNumbers(); track $index) {
            @if (page === null) {
              <span class="pager__gap" aria-hidden="true">…</span>
            } @else {
              <button
                type="button"
                class="pager__page"
                [class.pager__page--current]="page === pageIndex()"
                [attr.aria-current]="page === pageIndex() ? 'page' : null"
                [attr.aria-label]="'Page ' + (page + 1)"
                (click)="goTo(page)"
              >
                {{ page + 1 }}
              </button>
            }
          }
          <button
            mat-icon-button
            type="button"
            aria-label="Next page"
            [disabled]="pageIndex() >= pageCount() - 1"
            (click)="goTo(pageIndex() + 1)"
          >
            <mat-icon>chevron_right</mat-icon>
          </button>
          <button
            mat-icon-button
            type="button"
            aria-label="Last page"
            [disabled]="pageIndex() >= pageCount() - 1"
            (click)="goTo(pageCount() - 1)"
          >
            <mat-icon>last_page</mat-icon>
          </button>
        </span>
      </div>
    </nav>
  `,
  styles: `
    :host {
      display: block;
    }
    .pager {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      padding: 10px 16px;
      border-top: 1px solid color-mix(in srgb, var(--mat-sys-outline-variant) 50%, transparent);
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pager__range {
      margin: 0;
    }
    .pager__range strong {
      font-weight: 600;
      color: var(--app-color-primary);
    }
    .pager__controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 20px;
    }
    .pager__size {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .pager__size select {
      height: 30px;
      padding: 0 6px;
      border-radius: 8px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font: inherit;
      cursor: pointer;
    }
    .pager__size select:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .pager__pages {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .pager__pages .mat-mdc-icon-button {
      --mat-icon-button-state-layer-size: 30px;
      width: 30px;
      height: 30px;
      padding: 3px;
      color: var(--app-color-primary);
    }
    .pager__pages .mat-mdc-icon-button:disabled {
      color: var(--mat-sys-on-surface-variant);
      opacity: 0.4;
    }
    .pager__page {
      min-width: 30px;
      height: 30px;
      padding: 0 6px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .pager__page:hover {
      background: color-mix(in srgb, var(--app-color-primary) 8%, transparent);
    }
    .pager__page:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .pager__page--current,
    .pager__page--current:hover {
      background: var(--app-color-primary);
      color: var(--mat-sys-on-primary);
    }
    .pager__gap {
      min-width: 20px;
      text-align: center;
    }
    @media (max-width: 599.98px) {
      .pager {
        justify-content: center;
      }
    }
    @media print {
      :host {
        display: none;
      }
    }
  `,
})
export class ListPagerComponent {
  readonly total = input.required<number>();
  /** Zero-based. */
  readonly pageIndex = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly pageSizeOptions = input<readonly number[]>(LIST_PAGE_SIZES);
  /** Plural noun of the rows, e.g. "applications". */
  readonly itemsLabel = input('rows');
  /** Name of the list, for the navigation's accessible name. */
  readonly caption = input('the list');
  readonly pageChange = output<PageEvent>();

  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))),
  );
  protected readonly rangeStart = computed(() =>
    this.total() === 0 ? 0 : this.pageIndex() * this.pageSize() + 1,
  );
  protected readonly rangeEnd = computed(() =>
    Math.min(this.total(), (this.pageIndex() + 1) * this.pageSize()),
  );
  protected readonly pageNumbers = computed(() => pageWindow(this.pageIndex(), this.pageCount()));

  protected goTo(pageIndex: number, pageSize = this.pageSize()): void {
    const last = Math.max(0, Math.ceil(this.total() / Math.max(1, pageSize)) - 1);
    const next = Math.min(Math.max(0, pageIndex), last);
    if (next === this.pageIndex() && pageSize === this.pageSize()) return;
    this.pageChange.emit({
      pageIndex: next,
      pageSize,
      length: this.total(),
      previousPageIndex: this.pageIndex(),
    });
  }

  /** Changes the page size and keeps the first row of the current page in view. */
  protected setPageSize(value: string): void {
    const size = Number(value);
    if (!size) return;
    this.goTo(Math.floor((this.pageIndex() * this.pageSize()) / size), size);
  }
}

/** Rows of one page of a client-side list. */
export function pageSlice<T>(rows: readonly T[], pageIndex: number, pageSize: number): T[] {
  const last = Math.max(0, Math.ceil(rows.length / Math.max(1, pageSize)) - 1);
  const index = Math.min(Math.max(0, pageIndex), last);
  return rows.slice(index * pageSize, (index + 1) * pageSize);
}
