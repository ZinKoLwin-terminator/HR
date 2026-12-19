import { Component, DestroyRef, ElementRef, afterNextRender, inject, input } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';

/**
 * The table card of a list page (the Organization list look): `app-list-toolbar` on top, the
 * table in the middle and `app-list-pager` (or any `[listFooter]`) at the foot.
 *
 * A plain `<table class="list-table">` inside the card gets the same look as the shared data
 * table: a tinted header band, compact 40px rows and a hover accent on the first cell. Put it in a
 * `<div class="list-scroll">` so a wide table scrolls sideways inside the card.
 *
 * With `fill` (the default) the card is at least as tall as the room left on screen below it, so
 * the pager sits at the bottom of the window like on the Organization lists.
 */
@Component({
  selector: 'app-list-card',
  imports: [MatProgressBarModule],
  template: `
    @if (loading()) {
      <mat-progress-bar class="lc__progress" mode="indeterminate" aria-label="Loading" />
    }
    <ng-content select="app-list-toolbar" />
    <div class="lc__body"><ng-content /></div>
    <ng-content select="app-list-pager, [listFooter]" />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      position: relative;
      min-width: 0;
      border: 1px solid color-mix(in srgb, var(--mat-sys-outline-variant) 70%, transparent);
      border-radius: 16px;
      background: var(--app-card-bg);
      box-shadow:
        0 1px 2px light-dark(rgb(16 24 40 / 4%), rgb(0 0 0 / 30%)),
        0 8px 24px -12px light-dark(rgb(16 24 40 / 12%), rgb(0 0 0 / 45%));
      overflow: hidden;
    }
    .lc__progress {
      position: absolute;
      inset: 0 0 auto;
      height: 3px;
      z-index: 2;
    }
    .lc__body {
      display: flex;
      flex-direction: column;
      flex: 1 0 auto;
      min-width: 0;
    }
    /* Fills the card body so the sideways scrollbar sits at its foot, right above the pager. */
    .lc__body ::ng-deep .list-scroll {
      flex: 1 0 auto;
      overflow-x: auto;
    }
    .lc__body ::ng-deep .list-scroll:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }

    /* ---- table.list-table: the shared data table's look ---- */
    .lc__body ::ng-deep table.list-table {
      width: 100%;
      border-collapse: collapse;
      background: transparent;
    }
    .lc__body ::ng-deep table.list-table > thead > tr {
      height: 36px;
    }
    .lc__body ::ng-deep table.list-table > thead > tr > th {
      padding: 8px 14px;
      text-align: start;
      font-size: 11px;
      line-height: 16px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      white-space: nowrap;
      vertical-align: middle;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 72%, transparent);
      background: light-dark(
        color-mix(in srgb, var(--mat-sys-primary) 9%, #fff),
        color-mix(in srgb, var(--mat-sys-primary) 22%, #161e2b)
      );
      border: 0;
    }
    .lc__body ::ng-deep table.list-table > tbody > tr {
      height: 40px;
      transition: background-color 120ms ease;
    }
    .lc__body ::ng-deep table.list-table > tbody > tr > td {
      padding: 6px 14px;
      font-size: 13px;
      line-height: 20px;
      vertical-align: middle;
      color: color-mix(in srgb, var(--mat-sys-on-surface) 80%, transparent);
      border-bottom: 1px solid color-mix(in srgb, var(--mat-sys-outline-variant) 35%, transparent);
    }
    .lc__body ::ng-deep table.list-table > tbody > tr:last-child > td {
      border-bottom-color: transparent;
    }
    .lc__body ::ng-deep table.list-table > tbody > tr > td:first-child {
      box-shadow: inset 3px 0 0 transparent;
      transition: box-shadow 140ms ease;
    }
    .lc__body ::ng-deep table.list-table > tbody > tr:hover {
      background: light-dark(
        color-mix(in srgb, var(--mat-sys-primary) 4%, #fff),
        color-mix(in srgb, var(--mat-sys-primary) 10%, transparent)
      );
    }
    .lc__body ::ng-deep table.list-table > tbody > tr:hover > td:first-child {
      box-shadow: inset 3px 0 0 var(--mat-sys-primary);
    }
    .lc__body ::ng-deep table.list-table > tbody > tr[tabindex],
    .lc__body ::ng-deep table.list-table > tbody > tr.clickable {
      cursor: pointer;
    }
    .lc__body ::ng-deep table.list-table > tbody > tr:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .lc__body ::ng-deep table.list-table .align-end {
      text-align: end;
    }
    .lc__body ::ng-deep table.list-table .nowrap {
      white-space: nowrap;
    }
  `,
})
export class ListCardComponent {
  /** Shows a thin progress bar along the top edge. */
  readonly loading = input(false);
  /** Stretch to the bottom of the window (when the list is shorter than the screen). */
  readonly fill = input(true);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const win = this.host.ownerDocument.defaultView;
      if (!win || typeof ResizeObserver === 'undefined') return;
      let frame = 0;
      const schedule = () => (frame ||= win.requestAnimationFrame(() => ((frame = 0), this.fit())));
      // What sits above the card (the page header, which wraps) moves it; so does the window.
      const observer = new ResizeObserver(schedule);
      for (let el = this.host.previousElementSibling; el; el = el.previousElementSibling) {
        observer.observe(el);
      }
      win.addEventListener('resize', schedule, { passive: true });
      schedule();
      destroyRef.onDestroy(() => {
        observer.disconnect();
        win.removeEventListener('resize', schedule);
        if (frame) win.cancelAnimationFrame(frame);
      });
    });
  }

  private fit(): void {
    const card = this.host;
    const win = card.ownerDocument.defaultView;
    if (!win || !this.fill()) {
      card.style.minHeight = '';
      return;
    }
    const main = card.closest('main');
    const bottom = main ? parseFloat(win.getComputedStyle(main).paddingBottom) || 0 : 0;
    const top = card.getBoundingClientRect().top + win.scrollY;
    card.style.minHeight = `${Math.max(320, Math.floor(win.innerHeight - top - bottom))}px`;
  }
}
