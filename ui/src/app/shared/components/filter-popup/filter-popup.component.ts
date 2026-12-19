import { A11yModule } from '@angular/cdk/a11y';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  TemplateRef,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FilterStaging } from '../../utilities/list-query';

/** Labelled wrapper for one control inside {@link FilterPopupComponent}. */
@Component({
  selector: 'app-filter-field',
  template: `
    <span class="label" [id]="labelId">{{ label() }}</span>
    <ng-content />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .label {
      font: var(--mat-sys-label-medium);
      font-weight: 600;
      letter-spacing: 0.02em;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class FilterFieldComponent {
  private static nextId = 0;
  readonly label = input.required<string>();
  protected readonly labelId = `filter-field-label-${FilterFieldComponent.nextId++}`;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    // Name the projected control by this label (a select would otherwise be named by its value).
    afterNextRender(() => {
      host
        .querySelector('[role="combobox"], input, textarea, select')
        ?.setAttribute('aria-labelledby', this.labelId);
    });
  }
}

/** Duration of the drawer's slide-out animation (ms); keep in step with the CSS below. */
const CLOSE_MS = 180;

/**
 * Filter button that opens a drawer sliding in from the right edge of the
 * screen, holding projected filter controls. Wrap each control in
 * `<app-filter-field label="…">`.
 *
 * Pass the page's query as `staging` so edits made in the drawer are applied
 * (and searched) only when Done is pressed; dismissing the drawer discards them.
 */
@Component({
  selector: 'app-filter-popup',
  imports: [A11yModule, MatButtonModule, MatIconModule],
  template: `
    <button
      #toggle
      mat-stroked-button
      type="button"
      class="toggle"
      [class.toggle--active]="open() || activeCount() > 0"
      aria-label="Toggle filters"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      (click)="open() ? dismiss() : show()"
    >
      <mat-icon>tune</mat-icon>{{ buttonLabel() }}
      @if (activeCount() > 0) {
        <span class="toggle__count">{{ activeCount() }}</span>
      }
    </button>

    <ng-template #drawer>
      <div
        class="drawer"
        [class.drawer--closing]="closing()"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="title()"
        [style.width.px]="drawerWidth()"
        cdkTrapFocus
        cdkTrapFocusAutoCapture
      >
        <div class="drawer__header">
          <mat-icon class="drawer__icon" aria-hidden="true">tune</mat-icon>
          <span class="drawer__title">{{ title() }}</span>
          @if (activeCount() > 0) {
            <span class="drawer__badge">{{ activeCount() }}</span>
          }
          <button
            mat-icon-button
            type="button"
            class="drawer__close"
            aria-label="Close filters"
            (click)="dismiss()"
          >
            <mat-icon>close</mat-icon>
          </button>
        </div>
        <div class="drawer__body"><ng-content /></div>
        <div class="drawer__footer">
          <button
            mat-button
            type="button"
            [disabled]="activeCount() === 0"
            (click)="cleared.emit()"
          >
            Clear all
          </button>
          <button mat-flat-button type="button" (click)="apply()">
            {{ doneLabel() }}
          </button>
        </div>
      </div>
    </ng-template>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .toggle {
      position: relative;
      height: 36px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      color: var(--mat-sys-on-surface);
    }
    .toggle--active {
      color: var(--mat-sys-primary);
      border-color: var(--mat-sys-primary);
      background: color-mix(in srgb, var(--mat-sys-primary) 10%, transparent);
    }
    /* Count of applied filters: a small pill after the label (inside the button). */
    .toggle__count {
      display: inline-grid;
      place-items: center;
      min-width: 18px;
      height: 18px;
      margin-left: 6px;
      padding-inline: 5px;
      border-radius: 9px;
      box-sizing: border-box;
      background: var(--app-color-primary, var(--mat-sys-primary));
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      line-height: 1;
    }

    .drawer {
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      margin: 12px;
      height: calc(100% - 24px);
      max-width: calc(100vw - 24px);
      border: 1px solid var(--app-card-border);
      border-radius: 16px;
      overflow: hidden;
      background: var(--app-card-bg);
      box-shadow:
        0 20px 40px -12px color-mix(in srgb, #0f172a 30%, transparent),
        0 2px 8px color-mix(in srgb, #0f172a 10%, transparent);
      animation: drawer-in 220ms cubic-bezier(0.2, 0, 0, 1);
    }
    .drawer--closing {
      animation: drawer-out 180ms cubic-bezier(0.3, 0, 1, 1) forwards;
    }
    @keyframes drawer-in {
      from {
        transform: translateX(calc(100% + 12px));
      }
    }
    @keyframes drawer-out {
      to {
        transform: translateX(calc(100% + 12px));
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .drawer,
      .drawer--closing {
        animation: none;
      }
    }
    .drawer__header {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 56px;
      padding: 10px 10px 10px 16px;
      box-sizing: border-box;
      border-bottom: 1px solid var(--app-card-border);
      background: var(--app-card-bg);
    }
    .drawer__icon {
      display: grid;
      place-items: center;
      flex: none;
      width: 32px;
      height: 32px;
      border-radius: 10px;
      font-size: 18px;
      background: color-mix(
        in srgb,
        var(--app-color-primary, var(--mat-sys-primary)) 12%,
        transparent
      );
      color: var(--app-color-primary, var(--mat-sys-primary));
    }
    .drawer__title {
      font: var(--mat-sys-title-medium);
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .drawer__badge {
      min-width: 20px;
      height: 20px;
      padding-inline: 6px;
      border-radius: 10px;
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
      font: var(--mat-sys-label-small);
      line-height: 20px;
      text-align: center;
    }
    .drawer__close {
      margin-left: auto;
      color: var(--mat-sys-on-surface-variant);
    }
    .drawer__body {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 16px;
      min-height: 0;
      overflow-y: auto;
      padding: 20px;
    }
    .drawer__body ::ng-deep mat-form-field {
      width: 100%;
      --mat-form-field-container-height: 40px;
      --mat-form-field-container-vertical-padding: 8px;
    }
    /* No selection means "All": show the placeholder as normal text. */
    .drawer__body ::ng-deep .mat-mdc-select-placeholder {
      color: var(--mat-sys-on-surface);
    }
    .drawer__footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 16px;
      border-top: 1px solid var(--app-card-border);
      background: var(--app-card-bg);
    }
    .drawer__footer [mat-flat-button] {
      border-radius: 10px;
      min-width: 120px;
    }
  `,
})
export class FilterPopupComponent {
  /** Number of active filters (shown as a badge). */
  readonly activeCount = input(0);
  readonly title = input('Filters');
  /** Text of the toggle button (its accessible name stays "Toggle filters"). */
  readonly buttonLabel = input('Filter');
  /** Text of the button that closes the drawer (e.g. "Show 14 employees"). */
  readonly doneLabel = input('Done');
  /** Preferred drawer width in px (never narrower than 380). */
  readonly panelWidth = input(380);
  /** Kept for API compatibility with the former dropdown; the drawer always opens on the right. */
  readonly align = input<'start' | 'end'>('end');
  /** Holds filter edits back until Done; dismissing the drawer rolls them back. */
  readonly staging = input<FilterStaging | null>(null);
  /** Emitted when "Clear all" is pressed (with `staging`, it clears the edits only). */
  readonly cleared = output<void>();
  /** Emitted when Done is pressed. */
  readonly applied = output<void>();
  /** Emitted when the drawer is closed without Done (Esc, backdrop or the close button). */
  readonly dismissed = output<void>();

  protected readonly open = signal(false);
  protected readonly closing = signal(false);
  protected readonly drawerWidth = () => Math.max(this.panelWidth(), 380);

  private readonly overlay = inject(Overlay);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private readonly drawerTpl = viewChild.required<TemplateRef<unknown>>('drawer');
  private readonly toggleBtn = viewChild.required('toggle', { read: ElementRef<HTMLElement> });
  private overlayRef: OverlayRef | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      if (this.overlayRef && !this.closing()) this.staging()?.commit();
      this.dispose();
    });
  }

  protected show(): void {
    if (this.overlayRef) return;
    const ref = this.overlay.create({
      positionStrategy: this.overlay.position().global().top('0').right('0'),
      height: '100%',
      hasBackdrop: true,
      backdropClass: ['cdk-overlay-dark-backdrop', 'app-filter-backdrop'],
      scrollStrategy: this.overlay.scrollStrategies.block(),
    });
    ref.attach(new TemplatePortal(this.drawerTpl(), this.viewContainerRef));
    ref.backdropClick().subscribe(() => this.dismiss());
    ref.keydownEvents().subscribe((e) => {
      if (e.key === 'Escape') this.dismiss();
    });
    this.overlayRef = ref;
    this.closing.set(false);
    this.open.set(true);
    this.staging()?.begin();
  }

  /** Applies the edits (the page searches now) and closes. */
  protected apply(): void {
    if (!this.overlayRef || this.closing()) return;
    this.staging()?.commit();
    this.applied.emit();
    this.close();
  }

  /** Discards the edits and closes. */
  protected dismiss(): void {
    if (!this.overlayRef || this.closing()) return;
    this.staging()?.rollback();
    this.dismissed.emit();
    this.close();
  }

  private close(): void {
    if (!this.overlayRef || this.closing()) return;
    this.closing.set(true);
    this.overlayRef.detachBackdrop();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.closeTimer = setTimeout(
      () => {
        this.dispose();
        if (!this.destroyed) this.toggleBtn().nativeElement.focus();
      },
      reduced ? 0 : CLOSE_MS,
    );
  }

  private dispose(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    this.overlayRef?.dispose();
    this.overlayRef = null;
    this.closing.set(false);
    this.open.set(false);
  }
}
