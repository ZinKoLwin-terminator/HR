import { Component, Injector, inject } from '@angular/core';
import { MatBadgeModule } from '@angular/material/badge';
import { MatButtonModule } from '@angular/material/button';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { MODULE_GUIDE_MENU } from '../../core/constants/module-guide-menu';
import { AppNotification } from '../../core/models/activity.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { LayoutService } from '../../core/services/layout.service';
import { ModuleNavService } from '../../core/services/module-nav.service';
import { ThemeService } from '../../core/services/theme.service';
import { ThemePickerComponent } from '../../shared/components/theme-picker/theme-picker.component';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { BreadcrumbsComponent } from '../breadcrumbs/breadcrumbs.component';
import { ShellActionsService } from '../shell-actions.service';

@Component({
  selector: 'app-header',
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
    BreadcrumbsComponent,
  ],
  templateUrl: './header.component.html',
  styleUrl: './header.component.scss',
  host: { '(document:keydown)': 'onDocumentKeydown($event)' },
})
export class HeaderComponent {
  protected readonly guideModules = MODULE_GUIDE_MENU;
  protected readonly layout = inject(LayoutService);
  protected readonly nav = inject(ModuleNavService);
  protected readonly theme = inject(ThemeService);
  protected readonly user = inject(CurrentUserService);
  private readonly actions = inject(ShellActionsService);
  private readonly injector = inject(Injector);

  protected readonly notificationList = this.actions.notificationList;
  protected readonly unreadCount = this.actions.unreadCount;

  protected open(notification: AppNotification): void {
    this.actions.open(notification);
  }

  protected markAllRead(): void {
    this.actions.markAllRead();
  }

  /** The dialog is loaded on first use, so its form code stays out of the initial bundle. */
  protected async changePassword(): Promise<void> {
    const { openChangePasswordDialog } =
      await import('../../features/auth/change-password/open-change-password-dialog');
    openChangePasswordDialog(this.injector);
  }

  protected signOut(): void {
    this.actions.signOut();
  }

  protected openSearch(): void {
    this.actions.openSearch();
  }

  /** Ctrl K (Cmd K on a Mac) opens search; Ctrl B shows / hides the module menu. */
  protected onDocumentKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.openSearch();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
      if (!this.nav.hasContext()) return;
      event.preventDefault();
      this.layout.toggleSidebar();
    }
  }
}
