import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { VisibleModule, moduleForUrl, visibleModules } from '../constants/modules';
import { NavItem } from '../constants/navigation';
import { PermissionService } from './permission.service';

/** A run of a module's pages under one category (Setup, Operations, Report…). */
export interface PageGroup {
  /** Empty for pages that name no category. */
  readonly name: string;
  readonly pages: readonly NavItem[];
}

/** Groups pages by their `group`, keeping the navigation order. */
export function groupPages(pages: readonly NavItem[]): PageGroup[] {
  const groups: { name: string; pages: NavItem[] }[] = [];
  for (const page of pages) {
    if (!page.route) continue;
    const name = page.group ?? '';
    const last = groups.at(-1);
    if (last && last.name === name) last.pages.push(page);
    else groups.push({ name, pages: [page] });
  }
  return groups;
}

/**
 * The ribbon's modules for the signed-in user, the module the current page belongs to, and
 * whether the contextual sidebar has anything to show.
 */
@Injectable({ providedIn: 'root' })
export class ModuleNavService {
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);

  readonly url = signal(this.router.url);

  readonly modules = computed<VisibleModule[]>(() =>
    visibleModules((key) => this.permissions.can(key)),
  );

  readonly active = computed(() => moduleForUrl(this.modules(), this.url()));

  private readonly path = computed(() => this.url().split(/[?#]/)[0]);

  /** True on a module's Overview page, which uses the full width (no contextual sidebar). */
  readonly onOverview = computed(() => {
    const m = this.active();
    return !!m?.hasOverview && this.path() === m.overview;
  });

  /** The current module's pages, grouped, for the contextual sidebar. */
  readonly groups = computed(() => groupPages(this.active()?.pages ?? []));

  /** The sidebar shows for a module with more than one page, except on its Overview page. */
  readonly hasContext = computed(() => {
    const m = this.active();
    if (!m || this.onOverview()) return false;
    return m.pages.filter((p) => p.route).length > 1;
  });

  constructor() {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe((e) => this.url.set(e.urlAfterRedirects));
  }

  /** Label of the module a URL belongs to (search results, recent pages). */
  moduleLabel(url: string): string | null {
    return moduleForUrl(this.modules(), url)?.label ?? null;
  }
}
