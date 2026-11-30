import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/guards/permission.guard';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';

export const SETTINGS_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'general' },
  {
    path: 'general',
    title: 'General Settings',
    data: { breadcrumb: 'General Settings' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./general/general-settings.component').then((m) => m.GeneralSettingsComponent),
  },
  {
    path: 'late-fines',
    title: 'Late Fines',
    data: { breadcrumb: 'Late Fines', permission: 'late-fines:View' },
    canActivate: [permissionGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./late-fines/late-fines-page.component').then((m) => m.LateFinesPageComponent),
  },
  {
    path: 'users',
    title: 'Users',
    data: { breadcrumb: 'Users' },
    loadComponent: () => import('./users/users-page.component').then((m) => m.UsersPageComponent),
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
