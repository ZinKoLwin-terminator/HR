import { Component, booleanAttribute, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter, map } from 'rxjs';
import { NavItem } from '../../core/constants/navigation';
import { ModuleNavService } from '../../core/services/module-nav.service';

interface Tab {
  readonly label: string;
  readonly route: string;
  readonly icon?: string;
  readonly exact: boolean;
}

interface TabGroup {
  /** Null for pages outside any group (Overview, ungrouped pages). */
  readonly name: string | null;
  readonly tabs: Tab[];
  /** The group holds the current page. */
  readonly active: boolean;
  /** Label of the current page, when it is in this group. */
  readonly current: string | null;
}

/**
 * The current module's pages, under the header: Overview first, then the pages in the order and
 * groups of the navigation. In every module each group (Setup, Operations, Report…) is a dropdown,
 * and the group holding the current page names that page on its button; ungrouped pages stay tabs. Hidden for a
 * module with a single page.
 */
@Component({
  selector: 'app-module-tabs',
  imports: [RouterLink, RouterLinkActive, MatMenuModule, MatIconModule],
  host: { '[class.inline]': 'inline()', '[class.has-tabs]': '!!nav.active() && tabCount() > 1' },
  template: `
    @if (nav.active(); as m) {
      @if (tabCount() > 1) {
        <nav class="tabs" [attr.aria-label]="m.label + ' pages'">
          @for (g of groups(); track g.name ?? '_' + $index) {
            @if (!g.name) {
              @if (g.name) {
                <span class="tabs__heading" aria-hidden="true">{{ g.name }}</span>
              }
              @for (t of g.tabs; track t.route) {
                <a
                  class="tabs__link"
                  [routerLink]="t.route"
                  routerLinkActive="active"
                  ariaCurrentWhenActive="page"
                  [routerLinkActiveOptions]="{ exact: t.exact }"
                  >{{ t.label }}</a
                >
              }
            } @else {
              <button
                type="button"
                class="tabs__group"
                [class.active]="g.active"
                #trigger="matMenuTrigger"
                [matMenuTriggerFor]="menu"
                (pointerenter)="$event.pointerType === 'mouse' && hoverOpen(trigger)"
                (pointerleave)="$event.pointerType === 'mouse' && hoverClose(trigger)"
                (click)="keepHoverOpen(trigger)"
                (menuClosed)="menuClosed(trigger)"
                [attr.aria-label]="g.name + ' pages' + (g.current ? ', current: ' + g.current : '')"
              >
                <span class="tabs__group-name">{{ g.name }}</span>
                @if (g.current) {
                  <span class="tabs__current">{{ g.current }}</span>
                }
                <mat-icon class="tabs__chevron">expand_more</mat-icon>
              </button>
              <mat-menu #menu="matMenu" class="module-tabs-menu">
                <div
                  (pointerenter)="cancelClose()"
                  (pointerleave)="$event.pointerType === 'mouse' && hoverClose(trigger)"
                >
                  @for (t of g.tabs; track t.route) {
                    <a
                      mat-menu-item
                      [routerLink]="t.route"
                      [attr.aria-current]="t.route === currentRoute() ? 'page' : null"
                    >
                      @if (t.icon) {
                        <mat-icon>{{ t.icon }}</mat-icon>
                      }
                      <span>{{ t.label }}</span>
                      @if (t.route === currentRoute()) {
                        <mat-icon class="module-tabs-menu__check">check</mat-icon>
                      }
                    </a>
                  }
                </div>
              </mat-menu>
            }
          }
        </nav>
      }
    }
  `,
  styles: `
    /* A row of quiet tabs; the current page is a tinted pill. Inline, it sits in the header row
       beside the module name; otherwise (compact screens) it is a strip under the header. */
    :host {
      display: block;
      min-width: 0;
    }
    :host(.has-tabs:not(.inline)) {
      padding: 0 10px 10px;
    }
    :host(.inline) {
      display: flex;
      align-items: center;
      padding: 0;
    }
    :host(.inline)::before {
      content: '';
      flex: none;
      width: 1px;
      height: 22px;
      margin: 0 14px 0 10px;
      background: var(--mat-sys-outline-variant);
    }
    .tabs {
      display: flex;
      align-items: stretch;
      gap: 2px;
      width: fit-content;
      max-width: 100%;
      box-sizing: border-box;
      height: 38px;
      padding: 3px 0;
      overflow-x: auto;
      border-radius: 11px;
      background: transparent;
      scrollbar-width: none;
    }
    .tabs::-webkit-scrollbar {
      display: none;
    }
    .tabs__heading {
      display: flex;
      align-items: center;
      flex: none;
      margin: 0 2px 0 10px;
      padding: 0 4px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
      opacity: 0.8;
    }
    .tabs__heading:first-child {
      margin-left: 6px;
    }
    .tabs__link,
    .tabs__group {
      position: relative;
      display: flex;
      align-items: center;
      flex: none;
      margin: 0;
      padding: 0 12px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
      font-size: 13.5px;
      font-weight: 500;
      letter-spacing: 0.01em;
      text-decoration: none;
      white-space: nowrap;
      transition:
        color var(--app-transition),
        background var(--app-transition),
        box-shadow var(--app-transition);
    }
    .tabs__group {
      gap: 4px;
      padding-right: 8px;
      cursor: pointer;
    }
    .tabs__link:hover,
    .tabs__group:hover {
      color: var(--mat-sys-on-surface);
      background: color-mix(in srgb, var(--mat-sys-on-surface) 5%, transparent);
    }
    .tabs__link:focus-visible,
    .tabs__group:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    /* The current page (or its group) is tinted in the primary colour; an open dropdown is greyed. */
    .tabs__group[aria-expanded='true'] {
      color: var(--mat-sys-on-surface);
      background: color-mix(in srgb, var(--mat-sys-on-surface) 6%, transparent);
    }
    .tabs__link.active,
    .tabs__group.active {
      color: var(--app-color-primary);
      background: color-mix(in srgb, var(--mat-sys-primary) 9%, transparent);
    }
    .tabs__link.active {
      font-weight: 600;
      color: var(--app-color-primary);
    }
    /* The group holding the current page: "Setup / Companies", the page in the primary colour. */
    .tabs__group.active .tabs__group-name {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .tabs__group.active .tabs__group-name::after {
      content: '/';
      margin: 0 6px;
      opacity: 0.5;
    }
    .tabs__current {
      font-weight: 600;
      color: var(--app-color-primary);
    }
    .tabs__chevron {
      width: 16px;
      height: 16px;
      font-size: 16px;
      opacity: 0.7;
    }
    @media (max-width: 599.98px) {
      :host(.has-tabs:not(.inline)) {
        padding: 0 8px 8px;
      }
      .tabs__link,
      .tabs__group {
        padding: 0 10px;
        font-size: 13px;
      }
    }
  `,
})
export class ModuleTabsComponent {
  /** Shown inside the header row rather than as a bar under it. */
  readonly inline = input(false, { transform: booleanAttribute });

  protected readonly nav = inject(ModuleNavService);
  private readonly router = inject(Router);

  /** The group menu opened by hovering, and the pending close when the pointer has left it. */
  private hovered: MatMenuTrigger | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  /** Opens a group's menu when the mouse rests on it, closing any other hovered menu. */
  protected hoverOpen(trigger: MatMenuTrigger): void {
    this.cancelClose();
    if (this.hovered && this.hovered !== trigger) this.hovered.closeMenu();
    this.hovered = trigger;
    if (trigger.menuOpen) return;
    // No backdrop, so the pointer can leave; a click or tap still gets one to close it from outside.
    if (trigger.menu) trigger.menu.hasBackdrop = false;
    // Open without moving focus into the panel, so the first item is not shown highlighted.
    const open = (trigger as unknown as { _openMenu?: (autoFocus: boolean) => void })._openMenu;
    if (typeof open === 'function') open.call(trigger, false);
    else trigger.openMenu();
  }

  /** A click on a button whose menu the hover already opened keeps it open, instead of toggling it shut. */
  protected keepHoverOpen(trigger: MatMenuTrigger): void {
    if (this.hovered !== trigger) return;
    queueMicrotask(() => {
      if (!trigger.menuOpen) trigger.openMenu();
    });
  }

  protected menuClosed(trigger: MatMenuTrigger): void {
    if (trigger.menu) trigger.menu.hasBackdrop = undefined;
    if (this.hovered === trigger) this.hovered = null;
  }

  /** Closes the menu shortly after the mouse leaves, so it can cross the gap into the panel. */
  protected hoverClose(trigger: MatMenuTrigger): void {
    this.cancelClose();
    this.closeTimer = setTimeout(() => {
      trigger.closeMenu();
    }, 180);
  }

  protected cancelClose(): void {
    clearTimeout(this.closeTimer);
  }

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  private readonly tabs = computed<(Tab & { group: string | null })[]>(() => {
    const m = this.nav.active();
    if (!m) return [];
    const tabs: (Tab & { group: string | null })[] = [];
    if (m.hasOverview && m.overview) {
      tabs.push({
        label: 'Overview',
        route: m.overview,
        icon: 'dashboard',
        exact: true,
        group: null,
      });
    }
    for (const page of m.pages as NavItem[]) {
      if (!page.route) continue;
      tabs.push({
        label: page.label,
        route: page.route,
        icon: page.icon,
        // A page with sub-pages (e.g. /employees/new under /employees) is matched exactly.
        exact: m.pages.some((p) => p !== page && p.route?.startsWith(page.route + '/')),
        group: page.group ?? null,
      });
    }
    return tabs;
  });

  protected readonly tabCount = computed(() => this.tabs().length);

  /** The tab for the current URL: the longest route the URL starts with. */
  protected readonly currentRoute = computed(() => {
    const path = this.url().split(/[?#]/)[0];
    let best: string | null = null;
    for (const t of this.tabs()) {
      const hit = t.exact ? path === t.route : path === t.route || path.startsWith(t.route + '/');
      if (hit && (!best || t.route.length > best.length)) best = t.route;
    }
    return best;
  });

  /** Consecutive pages that share a group, in navigation order. */
  protected readonly groups = computed<TabGroup[]>(() => {
    const current = this.currentRoute();
    const groups: { name: string | null; tabs: Tab[]; active: boolean; current: string | null }[] =
      [];
    for (const { group, ...tab } of this.tabs()) {
      let g = groups[groups.length - 1];
      if (!g || g.name !== group) {
        g = { name: group, tabs: [], active: false, current: null };
        groups.push(g);
      }
      g.tabs.push(tab);
      if (tab.route === current) {
        g.active = true;
        g.current = tab.label;
      }
    }
    return groups;
  });
}
