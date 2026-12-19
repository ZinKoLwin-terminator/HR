import { Component, inject } from '@angular/core';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { CurrentUserService } from '../../core/services/current-user.service';
import { ThemeService } from '../../core/services/theme.service';
import { ThemePickerComponent } from '../../shared/components/theme-picker/theme-picker.component';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { ShellActionsService } from '../shell-actions.service';

/**
 * The top bar's search, theme, notifications and account, in compact form at the right end of the
 * module ribbon. Shown while the top bar has scrolled away and the module names are hidden.
 */
@Component({
  selector: 'app-ribbon-actions',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatBadgeModule,
    MatTooltipModule,
    MatDividerModule,
    RouterLink,
    RelativeTimePipe,
    ThemePickerComponent,
  ],
  host: { class: 'ribbon-actions' },
  template: `
    <button
      type="button"
      class="ra-btn"
      (click)="actions.openSearch()"
      matTooltip="Search menus (Ctrl K)"
      matTooltipPosition="below"
      aria-label="Search menus (Ctrl K)"
    >
      <mat-icon aria-hidden="true">search</mat-icon>
    </button>

    <button
      type="button"
      class="ra-btn ra-theme"
      (click)="theme.toggle()"
      [matTooltip]="themeLabel()"
      matTooltipPosition="below"
      [attr.aria-label]="themeLabel()"
    >
      <mat-icon aria-hidden="true">{{
        theme.scheme() === 'dark' ? 'light_mode' : 'dark_mode'
      }}</mat-icon>
    </button>

    <button
      type="button"
      class="ra-btn"
      [matMenuTriggerFor]="notificationMenu"
      matTooltip="Notifications"
      matTooltipPosition="below"
      [attr.aria-label]="'Notifications, ' + actions.unreadCount() + ' unread'"
    >
      <mat-icon
        [matBadge]="actions.unreadCount()"
        [matBadgeHidden]="actions.unreadCount() === 0"
        matBadgeSize="small"
        matBadgeColor="warn"
        aria-hidden="false"
        >notifications</mat-icon
      >
    </button>
    <mat-menu #notificationMenu="matMenu" xPosition="before" class="notification-menu">
      <div class="menu-heading" role="presentation">
        <span>Notifications</span>
        @if (actions.unreadCount() > 0) {
          <button
            type="button"
            class="link-button"
            (click)="$event.stopPropagation(); actions.markAllRead()"
          >
            Mark all as read
          </button>
        }
      </div>
      @for (n of actions.notificationList(); track n.id) {
        <button
          mat-menu-item
          type="button"
          class="notification"
          [class.unread]="!n.read"
          (click)="actions.open(n)"
        >
          <mat-icon>{{ n.icon }}</mat-icon>
          <span class="notification__text">
            <span class="notification__title">{{ n.title }}</span>
            <span class="notification__message">{{ n.message }}</span>
            <span class="notification__time">{{ n.timestamp | relativeTime }}</span>
          </span>
        </button>
      } @empty {
        <p class="menu-empty">You're all caught up.</p>
      }
    </mat-menu>

    <button
      type="button"
      class="ra-avatar"
      [matMenuTriggerFor]="userMenu"
      [matTooltip]="user.current().displayName"
      matTooltipPosition="below"
      aria-label="User menu"
    >
      {{ user.initials() }}
    </button>
    <mat-menu #userMenu="matMenu" xPosition="before">
      <div class="menu-heading user-heading" role="presentation">
        <span>{{ user.current().displayName }}</span>
        <small>{{ user.current().email }}</small>
      </div>
      <mat-divider />
      <a mat-menu-item routerLink="/settings/general"
        ><mat-icon>tune</mat-icon><span>Settings</span></a
      >
      <button mat-menu-item type="button" (click)="theme.toggle()">
        <mat-icon>contrast</mat-icon><span>Toggle theme</span>
      </button>
      <div class="menu-heading accent-row" role="presentation">
        <span>Accent color</span>
        <app-theme-picker />
      </div>
      <mat-divider />
      <button mat-menu-item type="button" (click)="actions.signOut()">
        <mat-icon>logout</mat-icon><span>Sign out</span>
      </button>
    </mat-menu>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 2px;
      animation: ra-in 160ms ease;
    }
    .ra-btn,
    .ra-avatar {
      display: grid;
      place-items: center;
      flex: none;
      padding: 0;
      border: 0;
      cursor: pointer;
      &:focus-visible {
        outline: 2px solid #342401;
        outline-offset: -2px;
      }
    }
    .ra-btn {
      width: 35px;
      height: 35px;
      border-radius: 7px;
      background: transparent;
      color: #322407;
      mat-icon {
        font-size: 21px;
        width: 21px;
        height: 21px;
      }
      &:hover,
      &[aria-expanded='true'] {
        background: #ffffff50;
        color: #302101;
      }
    }
    .ra-avatar {
      width: 33px;
      height: 33px;
      margin-left: 4px;
      border-radius: 50%;
      background: #fffaf0;
      color: #382508;
      font: inherit;
      font-weight: 750;
      font-size: 13px;
      box-shadow: 0 0 0 2px #ffffff60;
      &:hover,
      &[aria-expanded='true'] {
        box-shadow: 0 0 0 2px #fffaf0;
      }
    }
    @keyframes ra-in {
      from {
        opacity: 0;
        transform: translateX(8px);
      }
    }
    @media (max-width: 640px) {
      .ra-theme {
        display: none;
      }
      .ra-btn {
        width: 32px;
        height: 32px;
      }
      .ra-avatar {
        width: 30px;
        height: 30px;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host {
        animation: none;
      }
    }
  `,
})
export class RibbonActionsComponent {
  protected readonly actions = inject(ShellActionsService);
  protected readonly theme = inject(ThemeService);
  protected readonly user = inject(CurrentUserService);

  protected themeLabel(): string {
    return this.theme.scheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  }
}
