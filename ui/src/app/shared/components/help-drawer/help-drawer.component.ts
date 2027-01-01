import { A11yModule } from '@angular/cdk/a11y';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  TemplateRef,
  viewChild,
  ViewContainerRef,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

/** One entry of the help drawer: a field (or topic) and what it means. */
export interface HelpItem {
  label: string;
  text: string;
  /** Burmese text; shown instead of `text` when the reader picks မြန်မာ. */
  textMy?: string;
  /** Shows a Required / Optional tag next to the label; leave out for plain topics. */
  required?: boolean;
}

/** Help entries for the fields that explain themselves (`FieldConfig.help`), in form order. */
export function helpItemsOf(
  fields: readonly {
    label: string;
    required?: boolean;
    requiredWhen?: unknown;
    help?: string;
    helpMy?: string;
  }[],
): HelpItem[] {
  return fields
    .filter((f) => !!f.help)
    .map((f) => ({
      label: f.label,
      text: f.help!,
      textMy: f.helpMy,
      required: !!f.required || !!f.requiredWhen,
    }));
}

/** Duration of the drawer's slide-out animation (ms); keep in step with the CSS below. */
const CLOSE_MS = 180;

/**
 * A "Help" button that opens a drawer sliding in from the right edge, explaining a form: an
 * optional introduction, then one entry per field. Used in the header of the create/edit dialog
 * (fields describe themselves through `FieldConfig.help`).
 */
@Component({
  selector: 'app-help-drawer',
  imports: [A11yModule, MatButtonModule, MatIconModule],
  template: `
    <button
      #toggle
      mat-stroked-button
      type="button"
      class="toggle"
      [class.toggle--active]="open()"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      (click)="open() ? close() : show()"
    >
      <mat-icon>help_outline</mat-icon>Help
    </button>

    <ng-template #drawer>
      <div
        class="drawer"
        [class.drawer--closing]="closing()"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="title()"
        cdkTrapFocus
        cdkTrapFocusAutoCapture
      >
        <div class="drawer__header">
          <mat-icon class="drawer__icon" aria-hidden="true">help_outline</mat-icon>
          <span class="drawer__title">{{ title() }}</span>
          @if (hasBurmese()) {
            <div class="lang" role="group" aria-label="Language">
              <button
                type="button"
                class="lang__option"
                [class.is-selected]="lang() === 'en'"
                [attr.aria-pressed]="lang() === 'en'"
                (click)="lang.set('en')"
              >
                English
              </button>
              <button
                type="button"
                class="lang__option"
                lang="my"
                [class.is-selected]="lang() === 'my'"
                [attr.aria-pressed]="lang() === 'my'"
                (click)="lang.set('my')"
              >
                မြန်မာ
              </button>
            </div>
          }
          <button
            mat-icon-button
            type="button"
            class="drawer__close"
            aria-label="Close help"
            (click)="close()"
          >
            <mat-icon>close</mat-icon>
          </button>
        </div>
        <div class="drawer__body">
          @if (shownIntro()) {
            <p class="intro" [attr.lang]="lang() === 'my' ? 'my' : null">{{ shownIntro() }}</p>
          }
          <dl class="items">
            @for (item of items(); track item.label) {
              <div class="item">
                <dt>
                  {{ item.label }}
                  @if (item.required !== undefined) {
                    <span class="tag" [class.tag--required]="item.required">{{
                      tag(item.required)
                    }}</span>
                  }
                </dt>
                <dd [attr.lang]="lang() === 'my' ? 'my' : null">{{ textOf(item) }}</dd>
              </div>
            }
          </dl>
        </div>
        <div class="drawer__footer">
          <button mat-flat-button type="button" (click)="close()">
            {{ lang() === 'my' ? 'နားလည်ပြီ' : 'Got it' }}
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

    .drawer {
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      width: 420px;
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
    .drawer__close {
      color: var(--mat-sys-on-surface-variant);
    }
    .drawer__title {
      flex: 1;
      min-width: 0;
    }
    .drawer__body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 20px;
    }
    .lang {
      display: inline-flex;
      flex: none;
      margin: 0;
      padding: 3px;
      border-radius: 10px;
      background: var(--mat-sys-surface-container-high);
    }
    .lang__option {
      height: 28px;
      padding: 0 14px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-large);
      cursor: pointer;
    }
    .lang__option.is-selected {
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font-weight: 600;
      box-shadow: 0 1px 3px color-mix(in srgb, #0f172a 18%, transparent);
    }
    .lang__option:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .intro {
      margin: 0 0 18px;
      font: var(--mat-sys-body-medium);
      line-height: 22px;
      color: var(--mat-sys-on-surface-variant);
    }
    .items {
      display: flex;
      flex-direction: column;
      gap: 18px;
      margin: 0;
    }
    .item dt {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 4px;
      font: var(--mat-sys-title-small);
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .item dd {
      margin: 0;
      font: var(--mat-sys-body-medium);
      line-height: 21px;
      color: var(--mat-sys-on-surface-variant);
    }
    .tag {
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-small);
    }
    .tag--required {
      background: color-mix(in srgb, var(--mat-sys-error) 12%, transparent);
      color: var(--mat-sys-error);
    }
    .drawer__footer {
      display: flex;
      justify-content: flex-end;
      padding: 12px 16px;
      border-top: 1px solid var(--app-card-border);
    }
    .drawer__footer [mat-flat-button] {
      border-radius: 10px;
      min-width: 120px;
    }
  `,
})
export class HelpDrawerComponent {
  readonly title = input('Help');
  /** Opening paragraph: what the form is for and how it works as a whole. */
  readonly intro = input('');
  /** Burmese version of `intro`. */
  readonly introMy = input('');
  readonly items = input<HelpItem[]>([]);

  /** Language shown; the switch appears only when some Burmese text is given. */
  protected readonly lang = signal<'en' | 'my'>('en');
  protected readonly hasBurmese = computed(
    () => !!this.introMy() || this.items().some((i) => !!i.textMy),
  );
  protected readonly shownIntro = computed(() =>
    this.lang() === 'my' && this.introMy() ? this.introMy() : this.intro(),
  );

  protected textOf(item: HelpItem): string {
    return this.lang() === 'my' && item.textMy ? item.textMy : item.text;
  }

  protected tag(required: boolean): string {
    if (this.lang() === 'my') return required ? 'မဖြစ်မနေ' : 'ရွေးချယ်နိုင်';
    return required ? 'Required' : 'Optional';
  }

  protected readonly open = signal(false);
  protected readonly closing = signal(false);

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
    ref.backdropClick().subscribe(() => this.close());
    ref.keydownEvents().subscribe((e) => {
      if (e.key === 'Escape') this.close();
    });
    this.overlayRef = ref;
    this.closing.set(false);
    this.open.set(true);
  }

  protected close(): void {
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
