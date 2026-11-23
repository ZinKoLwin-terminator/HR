import { Component, computed, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { PermissionService } from '../../../core/services/permission.service';

interface QuickLink {
  label: string;
  icon: string;
  route: string;
  tone: 'success' | 'info' | 'warning' | 'neutral' | 'violet';
  /** Server permission key needed to show the chip (UX only). */
  permission: string;
}

const LINKS: readonly QuickLink[] = [
  {
    label: 'Add employee',
    icon: 'add',
    route: '/employees/new',
    tone: 'success',
    permission: 'employees:Create',
  },
  {
    label: 'Check in / out',
    icon: 'schedule',
    route: '/attendance/check-in',
    tone: 'info',
    permission: 'attendance:Create',
  },
  {
    label: 'Apply leave',
    icon: 'beach_access',
    route: '/leave/applications',
    tone: 'warning',
    permission: 'leave:Create',
  },
  {
    label: 'Run payroll',
    icon: 'payments',
    route: '/payroll/processing',
    tone: 'neutral',
    permission: 'payroll:View',
  },
  {
    label: 'Job openings',
    icon: 'work_outline',
    route: '/recruitment/job-openings',
    tone: 'violet',
    permission: 'recruitment:View',
  },
  {
    label: 'Import data',
    icon: 'upload',
    route: '/data-exchange/import',
    tone: 'neutral',
    permission: 'excel:Import',
  },
];

/** One row of shortcuts to the most common HR tasks. */
@Component({
  selector: 'app-quick-access-card',
  imports: [MatIconModule, RouterLink],
  template: `
    @if (links().length) {
      <nav class="chips" aria-label="Quick actions">
        @for (l of links(); track l.route) {
          <a class="chip" [routerLink]="l.route" [attr.data-tone]="l.tone">
            <span class="chip__icon" aria-hidden="true"
              ><mat-icon>{{ l.icon }}</mat-icon></span
            >
            {{ l.label }}
          </a>
        }
      </nav>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px 6px 6px;
      border-radius: 999px;
      border: 1px solid var(--mat-sys-outline-variant);
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      text-decoration: none;
      transition:
        background-color 120ms ease,
        border-color 120ms ease;
    }
    .chip:hover,
    .chip:focus-visible {
      outline: 0;
      border-color: color-mix(in srgb, var(--icon-fg) 50%, transparent);
      background: color-mix(in srgb, var(--icon-bg) 45%, var(--app-card-bg));
    }
    .chip__icon {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: var(--icon-bg);
      color: var(--icon-fg);
    }
    .chip__icon mat-icon {
      font-size: 15px;
      width: 15px;
      height: 15px;
    }
    [data-tone='success'] {
      --icon-bg: var(--app-success-container);
      --icon-fg: var(--app-on-success-container);
    }
    [data-tone='info'] {
      --icon-bg: light-dark(#dff1fb, #0c3347);
      --icon-fg: light-dark(#0b5f8a, #9fd8f5);
    }
    [data-tone='warning'] {
      --icon-bg: var(--app-warning-container);
      --icon-fg: var(--app-on-warning-container);
    }
    [data-tone='violet'] {
      --icon-bg: light-dark(#ece9fd, #2c2552);
      --icon-fg: light-dark(#5b3fd1, #c9bdff);
    }
    [data-tone='neutral'] {
      --icon-bg: var(--mat-sys-surface-container-highest);
      --icon-fg: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class QuickAccessCardComponent {
  private readonly permissions = inject(PermissionService);
  protected readonly links = computed(() =>
    LINKS.filter((l) => this.permissions.can(l.permission)),
  );
}
