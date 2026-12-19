import { BreakpointObserver } from '@angular/cdk/layout';
import { Injectable, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

const LABELS_KEY = 'apex.ribbon.labels';
const COLLAPSED_KEY = 'apex.context.collapsed';

/**
 * Responsive shell state.
 *
 * - The module ribbon shows icons only, or icons with names (`moduleLabels`, remembered).
 * - Wide screens show the current module's pages in a floating contextual sidebar, which can be
 *   hidden (`contextCollapsed`, remembered).
 * - Below 1024px the contextual sidebar becomes a drawer (`drawerOpen`, in memory only).
 */
@Injectable({ providedIn: 'root' })
export class LayoutService {
  private readonly breakpoints = inject(BreakpointObserver);

  /** Tablet portrait and below: the contextual sidebar is an overlay drawer. */
  readonly isCompact = toSignal(
    this.breakpoints.observe('(max-width: 1023.98px)').pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  /** Phones: the header keeps only the essentials. */
  readonly isHandset = toSignal(
    this.breakpoints.observe('(max-width: 639.98px)').pipe(map((state) => state.matches)),
    { initialValue: false },
  );

  readonly drawerOpen = signal(false);
  readonly moduleLabels = signal(readFlag(LABELS_KEY));
  readonly contextCollapsed = signal(readFlag(COLLAPSED_KEY));
  /** The top bar has scrolled away and the module ribbon is pinned at the top of the screen. */
  readonly ribbonPinned = signal(false);

  /** Ctrl B and the header's menu button: the drawer on small screens, the sidebar otherwise. */
  toggleSidebar(): void {
    if (this.isCompact()) {
      this.drawerOpen.update((open) => !open);
      return;
    }
    this.contextCollapsed.update((collapsed) => !collapsed);
    writeFlag(COLLAPSED_KEY, this.contextCollapsed());
  }

  toggleModuleLabels(): void {
    this.moduleLabels.update((shown) => !shown);
    writeFlag(LABELS_KEY, this.moduleLabels());
  }

  closeMobile(): void {
    this.drawerOpen.set(false);
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for this visit only.
  }
}
