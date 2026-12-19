import { DialogRef } from '@angular/cdk/dialog';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { QUICK_ACTIONS } from '../../core/constants/modules';
import { ModuleNavService } from '../../core/services/module-nav.service';
import { PermissionService } from '../../core/services/permission.service';
import { RecentPagesService } from '../../core/services/recent-pages.service';

type Kind = 'Module' | 'Page' | 'Action' | 'Recent';

interface Result {
  readonly kind: Kind;
  readonly label: string;
  readonly sub: string;
  readonly icon: string;
  readonly route: string;
}

interface Section {
  readonly title: string;
  readonly results: readonly Result[];
}

/** Label split around the first match, for highlighting. */
interface Parts {
  readonly before: string;
  readonly match: string;
  readonly after: string;
}

const LIMITS: Record<Kind, number> = { Module: 4, Page: 8, Action: 4, Recent: 4 };
const TITLES: Record<Kind, string> = {
  Module: 'Modules',
  Page: 'Pages',
  Action: 'Actions',
  Recent: 'Recent',
};

/** Ctrl K: type to find any module, page or quick action the user may open, then go there. */
@Component({
  selector: 'app-command-palette',
  imports: [MatIconModule],
  templateUrl: './command-palette.component.html',
  styleUrl: './command-palette.component.scss',
})
export class CommandPaletteComponent {
  private readonly dialogRef = inject(DialogRef);
  private readonly router = inject(Router);
  private readonly nav = inject(ModuleNavService);
  private readonly permissions = inject(PermissionService);
  private readonly recent = inject(RecentPagesService);
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  protected readonly query = signal('');
  protected readonly activeIndex = signal(0);

  private readonly all = computed<Result[]>(() => {
    const modules = this.nav.modules();
    const results: Result[] = modules.map((m) => ({
      kind: 'Module',
      label: m.label,
      sub: m.summary,
      icon: m.icon,
      route: m.entry,
    }));
    for (const m of modules) {
      if (m.hasOverview && m.overview) {
        results.push({
          kind: 'Page',
          label: `${m.label} overview`,
          sub: m.label,
          icon: m.icon,
          route: m.overview,
        });
      }
      for (const p of m.pages) {
        if (p.route && (m.pages.length > 1 || p.label !== m.label)) {
          results.push({
            kind: 'Page',
            label: p.label,
            sub: m.label,
            icon: m.icon,
            route: p.route,
          });
        }
      }
    }
    for (const a of QUICK_ACTIONS) {
      if (this.permissions.can(a.permission)) {
        results.push({
          kind: 'Action',
          label: a.label,
          sub: 'Quick action',
          icon: a.icon,
          route: a.route,
        });
      }
    }
    for (const r of this.recent.pages()) {
      const module = this.nav.moduleLabel(r.url);
      results.push({
        kind: 'Recent',
        label: r.title,
        sub: module ?? 'Page',
        icon: 'history',
        route: r.url,
      });
    }
    return results;
  });

  protected readonly sections = computed<Section[]>(() => {
    const q = this.query().trim().toLowerCase();
    const order: Kind[] = q
      ? ['Module', 'Page', 'Action', 'Recent']
      : ['Recent', 'Action', 'Module'];
    return order
      .map((kind) => {
        const matches = this.all()
          .filter((r) => r.kind === kind)
          .filter(
            (r) =>
              !q ||
              r.label.toLowerCase().includes(q) ||
              (kind === 'Page' && `${r.sub} ${r.label}`.toLowerCase().includes(q)),
          )
          // Labels that start with the query first, then the rest in rail order.
          .sort(
            (a, b) =>
              Number(!a.label.toLowerCase().startsWith(q)) -
              Number(!b.label.toLowerCase().startsWith(q)),
          )
          .slice(0, LIMITS[kind]);
        return { title: TITLES[kind], results: matches };
      })
      .filter((s) => s.results.length > 0);
  });

  protected readonly flat = computed(() => this.sections().flatMap((s) => s.results));
  /** The list shows suggestions (recent, actions, modules) before typing, matches after. */
  protected readonly hasResults = computed(
    () => this.query().trim().length > 0 || this.flat().length > 0,
  );

  protected optionId(result: Result): string {
    return `palette-option-${this.flat().indexOf(result)}`;
  }

  protected isActive(result: Result): boolean {
    return this.flat().indexOf(result) === this.activeIndex();
  }

  protected parts(label: string): Parts {
    const q = this.query().trim();
    const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return at < 0
      ? { before: label, match: '', after: '' }
      : {
          before: label.slice(0, at),
          match: label.slice(at, at + q.length),
          after: label.slice(at + q.length),
        };
  }

  protected onInput(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.flat().length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!count) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.activeIndex.update((i) => (i + step + count) % count);
      this.scrollActiveIntoView();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const result = this.flat()[this.activeIndex()];
      if (result) this.go(result);
    }
  }

  protected hover(result: Result): void {
    this.activeIndex.set(this.flat().indexOf(result));
  }

  protected go(result: Result): void {
    this.dialogRef.close();
    void this.router.navigateByUrl(result.route);
  }

  protected close(): void {
    this.dialogRef.close();
  }

  private scrollActiveIntoView(): void {
    queueMicrotask(() =>
      this.list()
        ?.nativeElement.querySelector('.option.active')
        ?.scrollIntoView({ block: 'nearest' }),
    );
  }
}
