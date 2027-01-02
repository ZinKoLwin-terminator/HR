import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';

export const SETTINGS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'general' },
  {
    path: 'overview',
    title: 'Settings',
    data: { module: 'settings' },
    loadComponent: () =>
      import('../module-overview/module-overview.component').then((m) => m.ModuleOverviewComponent),
  },
  {
    path: 'general',
    title: 'General Settings',
    data: { breadcrumb: 'General Settings' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./general/general-settings.component').then((m) => m.GeneralSettingsComponent),
  },
  {
    path: 'users',
    title: 'Users',
    data: { breadcrumb: 'Users' },
    loadComponent: () => import('./users/users-page.component').then((m) => m.UsersPageComponent),
  },
  {
    path: 'password-reset-requests',
    title: 'Password Reset Requests',
    data: { breadcrumb: 'Password Reset Requests' },
    loadComponent: () =>
      import('./password-reset-requests/password-reset-requests-page.component').then(
        (m) => m.PasswordResetRequestsPageComponent,
      ),
  },
  {
    path: 'roles',
    title: 'Roles',
    data: { breadcrumb: 'Roles' },
    loadComponent: () => import('./roles/roles-page.component').then((m) => m.RolesPageComponent),
  },
  {
    path: 'permissions',
    title: 'Permissions',
    data: { breadcrumb: 'Permissions' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./permissions/permissions-page.component').then((m) => m.PermissionsPageComponent),
  },
];
