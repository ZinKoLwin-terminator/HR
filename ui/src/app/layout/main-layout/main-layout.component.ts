import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { LayoutService } from '../../core/services/layout.service';
import { ModuleNavService } from '../../core/services/module-nav.service';
import { ContextSidebarComponent } from '../context-sidebar/context-sidebar.component';
import { FooterComponent } from '../footer/footer.component';
import { HeaderComponent } from '../header/header.component';
import { ModuleNavigationComponent } from '../module-navigation/module-navigation.component';

/**
 * The application shell (the reference design's AppLayout):
 *
 * - a sticky header: the top bar (logo, breadcrumbs, search, guide, theme, notifications, profile)
 *   over the gold module ribbon;
 * - the selected module's pages in a floating contextual sidebar (a drawer below 1024px), hidden on
 *   Overview pages and for modules with a single page;
 * - the routed page, and the footer on the dashboard and Overview pages. The window scrolls; nothing scrolls sideways at page level.
 */
@Component({
  selector: 'app-main-layout',
  imports: [
    RouterOutlet,
    HeaderComponent,
    ModuleNavigationComponent,
    ContextSidebarComponent,
    FooterComponent,
  ],
  template: `
    <a class="skip-link" href="#main-content" (click)="focusMain($event)">Skip to main content</a>
    <div class="app" [class.has-context]="sideVisible()">
      <!-- The top bar scrolls away; the gold module ribbon stays pinned at the top of the screen. -->
      <app-header class="shell-top" />
      <app-module-navigation class="shell-ribbon" #ribbon />

      @if (nav.hasContext()) {
        @if (!layout.contextCollapsed() || layout.isCompact()) {
          <app-context-sidebar />
        }
        @if (layout.isCompact() && layout.drawerOpen()) {
          <div class="drawer-backdrop" aria-hidden="true" (click)="layout.closeMobile()"></div>
        }
      }

      <div class="shell-body">
        <main id="main-content" class="shell-main" tabindex="-1">
          <router-outlet />
        </main>
        @if (showFooter()) {
          <app-footer />
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .app {
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
      background: var(--apex-bg);
      color: var(--apex-ink);
    }
    .shell-top {
      position: relative;
      z-index: 31;
    }
    .shell-ribbon {
      position: sticky;
      top: 0;
      z-index: 30;
      background: var(--apex-surface);
      box-shadow: 0 3px 14px light-dark(#3a24000e, #0005);
    }
    .shell-body {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      /* Own stacking context: page content (e.g. mat-table sticky headers, which get an inline
         z-index of ~100) can never paint over the pinned ribbon or the floating sidebar. */
      isolation: isolate;
      transition: padding-left 200ms ease;
    }
    .app.has-context .shell-body {
      padding-left: var(--apex-context-width);
    }
    .shell-main {
      flex: 1;
      width: 100%;
      min-width: 0;
      max-width: 2000px;
      margin: 0 auto;
      padding: 14px 16px 16px;
      box-sizing: border-box;
      outline: none;
    }
    @media (max-width: 1180px) {
      .shell-main {
        padding: 14px 14px 16px;
      }
    }
    @media (max-width: 920px) {
      .shell-main {
        padding: 12px 12px 16px;
      }
    }
    @media (max-width: 640px) {
      .shell-main {
        padding: 12px 10px 16px;
      }
    }
    .drawer-backdrop {
      position: fixed;
      inset: 0;
      z-index: 55;
      background: light-dark(#29272a59, #000000a6);
      animation: fade-in 180ms ease;
    }
    @keyframes fade-in {
      from {
        opacity: 0;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .shell-body,
      .drawer-backdrop {
        transition: none;
        animation: none;
      }
    }
    .skip-link {
      position: absolute;
      left: 12px;
      top: -48px;
      z-index: 1000;
      padding: 8px 16px;
      border-radius: 8px;
      background: var(--apex-gold);
      color: var(--apex-on-gold);
      text-decoration: none;
      transition: top 120ms ease;
    }
    .skip-link:focus {
      top: 12px;
    }
  `,
})
export class MainLayoutComponent {
  protected readonly layout = inject(LayoutService);
  protected readonly nav = inject(ModuleNavService);
  /** Created here so the saved general settings are loaded once the user is signed in. */
  private readonly appSettings = inject(AppSettingsService);
  private readonly document = inject(DOCUMENT);

  private readonly ribbon = viewChild.required('ribbon', { read: ElementRef<HTMLElement> });

  /**
   * The footer shows on the dashboard and on module Overview pages only; elsewhere its copyright
   * line sits at the bottom of the contextual sidebar.
   */
  protected readonly showFooter = computed(
    () => this.nav.onOverview() || this.nav.url().split(/[?#]/)[0] === '/dashboard',
  );

  /** The floating sidebar takes room beside the content on wide screens only. */
  protected readonly sideVisible = computed(
    () => this.nav.hasContext() && !this.layout.isCompact() && !this.layout.contextCollapsed(),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    // The floating sidebar starts just below the ribbon: under the top bar at the top of the page,
    // at the top of the screen once the top bar has scrolled away. The ribbon's height also
    // changes when module names are shown.
    afterNextRender(() => {
      const ribbon = this.ribbon().nativeElement as HTMLElement;
      const root = this.document.documentElement;
      const win = this.document.defaultView!;
      let frame = 0;
      const sync = () => {
        frame = 0;
        const rect = ribbon.getBoundingClientRect();
        const bottom = Math.max(0, Math.round(rect.bottom));
        this.layout.ribbonPinned.set(win.scrollY > 0 && rect.top <= 0.5);
        root.style.setProperty('--apex-context-top', `${bottom}px`);
        // The ribbon's own height: what still covers the page once the top bar has scrolled away
        // (scroll-margin for in-page jumps).
        root.style.setProperty('--apex-ribbon-height', `${Math.round(rect.height)}px`);
      };
      const schedule = () => (frame ||= win.requestAnimationFrame(sync));
      const observer = new ResizeObserver(schedule);
      observer.observe(ribbon);
      win.addEventListener('scroll', schedule, { passive: true });
      win.addEventListener('resize', schedule, { passive: true });
      sync();
      destroyRef.onDestroy(() => {
        observer.disconnect();
        win.removeEventListener('scroll', schedule);
        win.removeEventListener('resize', schedule);
        if (frame) win.cancelAnimationFrame(frame);
      });
    });
    // Close the drawer after any navigation on small screens.
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.layout.closeMobile());
  }

  protected focusMain(event: Event): void {
    event.preventDefault();
    this.document.getElementById('main-content')?.focus();
  }
}
