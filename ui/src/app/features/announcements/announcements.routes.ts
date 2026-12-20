import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';
import { permissionGuard } from '../../core/guards/permission.guard';

export const ANNOUNCEMENT_ROUTES: Routes = [
  {
    path: 'overview',
    title: 'Announcements',
    loadComponent: () =>
      import('./announcements-overview/announcements-overview.component').then(
        (m) => m.AnnouncementsOverviewComponent,
      ),
  },
  {
    path: '',
    title: 'Announcements',
    loadComponent: () =>
      import('./announcement-list/announcement-list.component').then(
        (m) => m.AnnouncementListComponent,
      ),
  },
  {
    path: 'new',
    title: 'New announcement',
    data: { breadcrumb: 'New', permission: 'announcements:Create' },
    canActivate: [permissionGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./announcement-form/announcement-form.component').then(
        (m) => m.AnnouncementFormComponent,
      ),
  },
  {
    path: ':id',
    title: 'Announcement',
    data: { breadcrumb: 'Announcement' },
    loadComponent: () =>
      import('./announcement-detail/announcement-detail.component').then(
        (m) => m.AnnouncementDetailComponent,
      ),
  },
  {
    path: ':id/edit',
    title: 'Edit announcement',
    data: { breadcrumb: 'Edit', permission: 'announcements:Edit' },
    canActivate: [permissionGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./announcement-form/announcement-form.component').then(
        (m) => m.AnnouncementFormComponent,
      ),
  },
];
