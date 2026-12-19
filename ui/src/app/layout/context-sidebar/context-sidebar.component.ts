import { Component, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { AppSettingsService } from '../../core/services/app-settings.service';
import { LayoutService } from '../../core/services/layout.service';
import { ModuleNavService } from '../../core/services/module-nav.service';

const CATEGORY_ICONS: Readonly<Record<string, string>> = {
  Setup: 'settings',
  Operations: 'layers',
  Report: 'bar_chart',
  Reports: 'bar_chart',
  Administration: 'admin_panel_settings',
  Data: 'swap_horiz',
};

/**
 * The selected module's pages beside the content (reference: `.context-sidebar`): the module name,
 * a link back to its Overview, then each category (Setup, Operations, Reports…) as a collapsible
 * group. Collapsing is remembered per module for the visit; the group holding the current page
 * always opens. On wide screens it floats at the left; below 1024px it is a drawer.
 */
@Component({
  selector: 'app-context-sidebar',
  imports: [RouterLink, RouterLinkActive, MatIconModule, MatTooltipModule],
  host: {
    class: 'context-sidebar',
    '[class.is-drawer]': 'layout.isCompact()',
    '[class.is-open]': 'layout.isCompact() && layout.drawerOpen()',
    '[attr.inert]': 'layout.isCompact() && !layout.drawerOpen() ? "" : null',
    '(keydown.escape)': 'layout.closeMobile()',
  },
  template: `
    @if (nav.active(); as m) {
      <nav class="side" [attr.aria-label]="m.label + ' pages'">
        <div class="side__heading">
          <span class="side__heading-icon" aria-hidden="true"
            ><mat-icon>{{ m.icon }}</mat-icon></span
          >
          <span class="side__heading-text">{{ m.label }}</span>
          <button
            type="button"
            class="side__close"
            (click)="layout.toggleSidebar()"
            [attr.aria-label]="layout.isCompact() ? 'Close module menu' : 'Hide module menu'"
            [matTooltip]="layout.isCompact() ? 'Close' : 'Hide menu (Ctrl B)'"
          >
            <mat-icon aria-hidden="true">{{
              layout.isCompact() ? 'close' : 'left_panel_close'
            }}</mat-icon>
          </button>
        </div>
        <div class="side__viewport">
          @if (m.hasOverview) {
            <a
              class="side__link side__link--overview"
              [routerLink]="m.overview"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: true }"
              (click)="layout.closeMobile()"
            >
              <span class="side__icon" aria-hidden="true"><mat-icon>dashboard</mat-icon></span>
              <span class="side__label">Module Overview</span>
            </a>
          }
          @for (g of nav.groups(); track g.name + $index; let i = $index) {
            @if (!g.name) {
              <div class="side__links">
                @for (p of g.pages; track p.route) {
                  <a
                    class="side__link"
                    [routerLink]="p.route"
                    routerLinkActive="active"
                    ariaCurrentWhenActive="page"
                    [title]="p.label"
                    (click)="layout.closeMobile()"
                  >
                    <span class="side__icon" aria-hidden="true"
                      ><mat-icon>{{ p.icon }}</mat-icon></span
                    >
                    <span class="side__label">{{ p.label }}</span>
                  </a>
                }
              </div>
            } @else {
              <section class="side__group">
                <button
                  type="button"
                  class="side__category"
                  [class.current]="holdsCurrent(g.pages)"
                  [attr.aria-expanded]="isOpen(m.id, g.name)"
                  [attr.aria-controls]="'side-group-' + i"
                  (click)="toggle(m.id, g.name)"
                >
                  <mat-icon class="side__category-icon" aria-hidden="true">{{
                    categoryIcon(g.name)
                  }}</mat-icon>
                  <span class="side__category-name">{{ categoryLabel(g.name) }}</span>
                  <mat-icon class="side__chevron" aria-hidden="true">chevron_right</mat-icon>
                </button>
                <div class="side__links" [id]="'side-group-' + i" [hidden]="!isOpen(m.id, g.name)">
                  @for (p of g.pages; track p.route) {
                    <a
                      class="side__link"
                      [routerLink]="p.route"
                      routerLinkActive="active"
                      ariaCurrentWhenActive="page"
                      [title]="p.label"
                      (click)="layout.closeMobile()"
                    >
                      <span class="side__icon" aria-hidden="true"
                        ><mat-icon>{{ p.icon }}</mat-icon></span
                      >
                      <span class="side__label">{{ p.label }}</span>
                    </a>
                  }
                </div>
              </section>
            }
          }
        </div>
        <p class="side__foot">
          © {{ year }} {{ settings.organizationName() }} · {{ config.appName }} · v{{
            config.version
          }}
        </p>
      </nav>
    }
  `,
  styleUrl: './context-sidebar.component.scss',
})
export class ContextSidebarComponent {
  protected readonly nav = inject(ModuleNavService);
  protected readonly layout = inject(LayoutService);
  protected readonly settings = inject(AppSettingsService);
  protected readonly config = inject(APP_CONFIG);
  protected readonly year = new Date().getFullYear();

  /** Closed categories, by module id. */
  private readonly closed = signal<ReadonlyMap<string, ReadonlySet<string>>>(new Map());

  private readonly path = computed(() => this.nav.url().split(/[?#]/)[0]);

  protected holdsCurrent(pages: readonly { route?: string }[]): boolean {
    const path = this.path();
    return pages.some((p) => !!p.route && (path === p.route || path.startsWith(p.route + '/')));
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // An opened drawer takes the focus (its current page, else its first link).
    effect(() => {
      if (!this.layout.isCompact() || !this.layout.drawerOpen()) return;
      setTimeout(() => {
        const el = this.host.nativeElement;
        (
          el.querySelector<HTMLElement>('a.active') ?? el.querySelector<HTMLElement>('a, button')
        )?.focus();
      }, 50);
    });
    // Navigating opens the group that holds the new page (it can still be collapsed afterwards).
    effect(() => {
      this.path();
      const m = this.nav.active();
      if (!m) return;
      untracked(() => {
        const current = this.nav.groups().find((g) => this.holdsCurrent(g.pages));
        const set = this.closed().get(m.id);
        if (current && set?.has(current.name)) {
          const next = new Map(this.closed());
          const copy = new Set(set);
          copy.delete(current.name);
          next.set(m.id, copy);
          this.closed.set(next);
        }
      });
    });
  }

  protected isOpen(moduleId: string, group: string): boolean {
    return !this.closed().get(moduleId)?.has(group);
  }

  protected toggle(moduleId: string, group: string): void {
    const open = this.isOpen(moduleId, group);
    const next = new Map(this.closed());
    const set = new Set(next.get(moduleId) ?? []);
    if (open) set.add(group);
    else set.delete(group);
    next.set(moduleId, set);
    this.closed.set(next);
  }

  protected categoryLabel(name: string): string {
    return name === 'Report' ? 'Reports' : name;
  }

  protected categoryIcon(name: string): string {
    return CATEGORY_ICONS[name] ?? 'folder';
  }
}
