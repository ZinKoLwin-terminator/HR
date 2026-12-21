import { Injectable, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Dialog } from '@angular/cdk/dialog';
import { Overlay } from '@angular/cdk/overlay';
import { Router } from '@angular/router';
import { AppNotification } from '../core/models/activity.models';
import { AuthService } from '../core/services/auth.service';
import { NotificationDataService } from '../core/services/data/activity-data.service';
import { UiNotificationService } from '../core/services/ui-notification.service';
import { safeValue } from '../shared/utilities/resource-value';
import { CommandPaletteComponent } from './command-palette/command-palette.component';

/**
 * What the top bar's actions do, shared with the compact copy on the pinned module ribbon so both
 * show the same notifications and open the same search.
 */
@Injectable({ providedIn: 'root' })
export class ShellActionsService {
  private readonly notificationsApi = inject(NotificationDataService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);

  // Keyed by the signed-in user: this service outlives a sign-out, so without it the next person to
  // sign in in the same tab would see the previous person's notifications.
  private readonly notifications = rxResource({
    params: () => this.auth.session()?.id,
    stream: () => this.notificationsApi.getNotifications(),
    defaultValue: [] as AppNotification[],
  });
  /** The notifications, or none while loading or when the request failed (never throws). */
  readonly notificationList = computed<AppNotification[]>(
    () => safeValue(this.notifications) ?? [],
  );
  readonly unreadCount = computed(() => this.notificationList().filter((n) => !n.read).length);

  open(notification: AppNotification): void {
    if (!notification.read) {
      this.notificationsApi.markAsRead(notification.id).subscribe({
        next: () => this.notifications.reload(),
        error: (error: unknown) => this.toast.error(error),
      });
    }
    if (notification.link) {
      this.router.navigateByUrl(notification.link);
    }
  }

  markAllRead(): void {
    this.notificationsApi.markAllAsRead().subscribe({
      next: () => this.notifications.reload(),
      error: (error: unknown) => this.toast.error(error),
    });
  }

  signOut(): void {
    this.auth.signOut();
    this.toast.info('You have been signed out.');
  }

  openSearch(): void {
    if (
      this.dialog.openDialogs.some((d) => d.componentInstance instanceof CommandPaletteComponent)
    ) {
      return;
    }
    this.dialog.open(CommandPaletteComponent, {
      ariaLabel: 'Search',
      autoFocus: '.search__input',
      backdropClass: 'app-spotlight-backdrop',
      panelClass: 'app-command-palette',
      positionStrategy: this.overlay.position().global().centerHorizontally().top('18vh'),
    });
  }
}
