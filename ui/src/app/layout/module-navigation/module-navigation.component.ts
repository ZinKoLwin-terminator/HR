import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { LayoutService } from '../../core/services/layout.service';
import { ModuleNavService } from '../../core/services/module-nav.service';
import { RibbonActionsComponent } from '../ribbon-actions/ribbon-actions.component';

/**
 * The gold module ribbon under the top bar: one entry per module the user may open (permission
 * filtered by ModuleNavService). Icons only by default, with a tooltip naming each module; the
 * chevron at the end shows the names under the icons (remembered). Overflow scrolls sideways with
 * arrow buttons, and Left / Right / Home / End move between modules. Once the top bar has scrolled
 * away (and the names are hidden), its search, theme, notifications and account appear at the end.
 */
@Component({
  selector: 'app-module-navigation',
  imports: [RouterLink, MatIconModule, MatTooltipModule, RibbonActionsComponent],
  host: { class: 'module-navigation', '(keydown)': 'onKeydown($event)' },
  template: `
    <nav class="ribbon" [class.show-labels]="layout.moduleLabels()" aria-label="Main navigation">
      @if (overflow()) {
        <button
          type="button"
          class="ribbon__scroll"
          aria-label="Scroll modules left"
          [disabled]="atStart()"
          (click)="scrollBy(-1)"
        >
          <mat-icon aria-hidden="true">chevron_left</mat-icon>
        </button>
      }
      <div class="ribbon__viewport" #viewport (scroll)="sync()">
        <ul class="ribbon__list" #list>
          @for (m of nav.modules(); track m.id) {
            <li>
              <a
                class="ribbon__tab"
                [class.active]="nav.active()?.id === m.id"
                [routerLink]="m.entry"
                [attr.aria-current]="nav.active()?.id === m.id ? 'page' : null"
                [attr.aria-label]="m.label"
                [attr.data-module]="m.id"
                [matTooltip]="m.label"
                [matTooltipDisabled]="layout.moduleLabels()"
                matTooltipPosition="below"
                [matTooltipShowDelay]="80"
                (click)="layout.closeMobile()"
              >
                <mat-icon class="ribbon__icon" aria-hidden="true">{{ m.icon }}</mat-icon>
                <span class="ribbon__label" aria-hidden="true">{{ m.label }}</span>
              </a>
            </li>
          }
        </ul>
      </div>
      @if (overflow()) {
        <button
          type="button"
          class="ribbon__scroll"
          aria-label="Scroll modules right"
          [disabled]="atEnd()"
          (click)="scrollBy(1)"
        >
          <mat-icon aria-hidden="true">chevron_right</mat-icon>
        </button>
      }
      <div class="ribbon__expand">
        @if (layout.ribbonPinned() && !layout.moduleLabels()) {
          <app-ribbon-actions />
          <span class="ribbon__sep" aria-hidden="true"></span>
        }
        <button
          type="button"
          class="ribbon__toggle"
          (click)="layout.toggleModuleLabels()"
          [attr.aria-expanded]="layout.moduleLabels()"
          [attr.aria-label]="
            layout.moduleLabels() ? 'Collapse module names' : 'Expand module names'
          "
          [matTooltip]="layout.moduleLabels() ? 'Collapse module names' : 'Expand module names'"
          matTooltipPosition="below"
        >
          <mat-icon aria-hidden="true">expand_more</mat-icon>
        </button>
      </div>
    </nav>
  `,
  styleUrl: './module-navigation.component.scss',
})
export class ModuleNavigationComponent {
  protected readonly nav = inject(ModuleNavService);
  protected readonly layout = inject(LayoutService);

  private readonly viewport = viewChild.required<ElementRef<HTMLElement>>('viewport');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');

  protected readonly overflow = signal(false);
  protected readonly atStart = signal(true);
  protected readonly atEnd = signal(false);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(() => this.sync());
      observer.observe(this.viewport().nativeElement);
      observer.observe(this.list().nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
      this.sync();
      this.revealActive();
    });
    // Keep the current module in view after navigation or when the names are shown.
    effect(() => {
      this.nav.active();
      this.layout.moduleLabels();
      queueMicrotask(() => this.revealActive());
    });
  }

  protected sync(): void {
    const view = this.viewport().nativeElement;
    const content = this.list().nativeElement;
    this.overflow.set(content.scrollWidth > view.clientWidth + (this.overflow() ? 72 : 1));
    this.atStart.set(view.scrollLeft <= 1);
    this.atEnd.set(view.scrollLeft + view.clientWidth >= view.scrollWidth - 2);
  }

  protected scrollBy(direction: 1 | -1): void {
    const view = this.viewport().nativeElement;
    view.scrollBy({ left: direction * Math.max(160, view.clientWidth * 0.65), behavior: 'smooth' });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const links = Array.from(this.list().nativeElement.querySelectorAll<HTMLElement>('a'));
    const index = links.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? links.length - 1
          : (index + (event.key === 'ArrowRight' ? 1 : -1) + links.length) % links.length;
    links[next].focus();
    links[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private revealActive(): void {
    const view = this.viewport()?.nativeElement;
    const active = view?.querySelector<HTMLElement>('.ribbon__tab.active');
    if (!view || !active) return;
    const r = active.getBoundingClientRect();
    const v = view.getBoundingClientRect();
    if (r.left < v.left + 4) view.scrollBy({ left: r.left - v.left - 10 });
    else if (r.right > v.right - 4) view.scrollBy({ left: r.right - v.right + 10 });
  }
}
