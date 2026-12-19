import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { A11yModule } from '@angular/cdk/a11y';
import { Component, computed, inject, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { QUICK_ACTIONS } from '../../core/constants/modules';
import { ModuleNavService } from '../../core/services/module-nav.service';
import { PermissionService } from '../../core/services/permission.service';
import { RecentPagesService } from '../../core/services/recent-pages.service';

/**
 * The header's "All modules" button: names the current module and opens one panel with every
 * module and its pages, the quick actions and the pages opened lately.
 */
@Component({
  selector: 'app-module-switcher',
  imports: [OverlayModule, A11yModule, MatIconModule, RouterLink],
  template: `
    <button
      type="button"
      class="switcher"
      cdkOverlayOrigin
      #origin="cdkOverlayOrigin"
      [class.open]="open()"
      [attr.aria-label]="'All modules, current: ' + (nav.active()?.label ?? 'none')"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      aria-controls="all-modules-panel"
      (click)="toggle()"
    >
      <span class="switcher__icon" aria-hidden="true"
        ><mat-icon>{{ nav.active()?.icon ?? 'apps' }}</mat-icon></span
      >
      <span class="switcher__name">{{ nav.active()?.label ?? 'All modules' }}</span>
      <mat-icon class="switcher__chevron" aria-hidden="true">{{
        open() ? 'expand_less' : 'expand_more'
      }}</mat-icon>
    </button>

    <ng-template
      cdkConnectedOverlay
      [cdkConnectedOverlayOrigin]="origin"
      [cdkConnectedOverlayOpen]="open()"
      [cdkConnectedOverlayPositions]="positions"
      [cdkConnectedOverlayHasBackdrop]="true"
      cdkConnectedOverlayBackdropClass="app-modules-backdrop"
      (backdropClick)="close()"
      (detach)="close()"
      (overlayKeydown)="onKey($event)"
    >
      <div
        id="all-modules-panel"
        class="panel"
        role="dialog"
        aria-label="All modules"
        cdkTrapFocus
        [cdkTrapFocusAutoCapture]="true"
      >
        <aside class="panel__side">
          @if (actions().length) {
            <h2 class="panel__heading">Quick actions</h2>
            <ul class="side-list">
              @for (a of actions(); track a.route) {
                <li>
                  <a
                    class="action"
                    [routerLink]="a.route"
                    [attr.data-tone]="a.tone"
                    (click)="close()"
                  >
                    <span class="action__icon" aria-hidden="true"
                      ><mat-icon>{{ a.icon }}</mat-icon></span
                    >{{ a.label }}
                  </a>
                </li>
              }
            </ul>
          }
          @if (recent.pages().length) {
            <h2 class="panel__heading">Recent</h2>
            <ul class="side-list">
              @for (r of recent.pages(); track r.url) {
                <li>
                  <a class="recent" [routerLink]="r.url" (click)="close()">
                    <span class="recent__title">{{ r.title }}</span>
                    @if (nav.moduleLabel(r.url); as module) {
                      <span class="recent__module">{{ module }}</span>
                    }
                  </a>
                </li>
              }
            </ul>
          }
        </aside>

        <div class="panel__main">
          <ul class="modules">
            @for (m of nav.modules(); track m.id) {
              <li
                class="module"
                [attr.data-module]="m.id"
                [class.module--current]="nav.active()?.id === m.id"
              >
                <a class="module__head" [routerLink]="m.entry" (click)="close()">
                  <span class="module__icon" aria-hidden="true"
                    ><mat-icon>{{ m.icon }}</mat-icon></span
                  >
                  <span class="module__text">
                    <span class="module__name"
                      >{{ m.label }}
                      @if (nav.active()?.id === m.id) {
                        <span class="module__badge">Current</span>
                      }
                    </span>
                    <span class="module__summary">{{ m.summary }}</span>
                  </span>
                  @if (!(m.pages.length > 1 || m.hasOverview)) {
                    <span class="module__single">One page</span>
                  }
                  <mat-icon class="module__go" aria-hidden="true">arrow_forward</mat-icon>
                </a>
                @if (m.pages.length > 1 || m.hasOverview) {
                  <ul class="pages" [attr.aria-label]="m.label + ' pages'">
                    @for (p of m.pages; track p.route) {
                      <li>
                        <a class="page" [routerLink]="p.route" (click)="close()">
                          <span class="page__label">{{ p.label }}</span>
                          <mat-icon class="page__arrow" aria-hidden="true">chevron_right</mat-icon>
                        </a>
                      </li>
                    }
                  </ul>
                }
              </li>
            }
          </ul>
          <footer class="panel__foot">
            <span
              >Tip: press <kbd>Ctrl</kbd> <kbd>K</kbd> anywhere to jump straight to a page.</span
            >
            <button type="button" class="close" (click)="close()">Close</button>
          </footer>
        </div>
      </div>
    </ng-template>
  `,
  styleUrl: './module-switcher.component.scss',
})
export class ModuleSwitcherComponent {
  protected readonly nav = inject(ModuleNavService);
  protected readonly recent = inject(RecentPagesService);
  private readonly permissions = inject(PermissionService);

  protected readonly open = signal(false);
  protected readonly actions = computed(() =>
    QUICK_ACTIONS.filter((a) => this.permissions.can(a.permission)),
  );

  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 8 },
  ];

  protected toggle(): void {
    this.open.update((v) => !v);
  }

  protected close(): void {
    this.open.set(false);
  }

  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
  }
}
