import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';

export const FINE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'staff' },
  {
    path: 'overview',
    title: 'Fines',
    data: { module: 'fines' },
    loadComponent: () =>
      import('../module-overview/module-overview.component').then((m) => m.ModuleOverviewComponent),
  },
  {
    path: 'staff',
    title: 'Staff Fines',
    data: { breadcrumb: 'Staff Fines' },
    loadComponent: () =>
      import('./staff-fines/staff-fines-page.component').then((m) => m.StaffFinesPageComponent),
  },
  {
    path: 'types',
    title: 'Fine Types',
    data: { breadcrumb: 'Fine Types' },
    loadComponent: () =>
      import('./fine-types/fine-types-page.component').then((m) => m.FineTypesPageComponent),
  },
  {
    path: 'attendance-policy',
    title: 'Attendance Policy',
    data: { breadcrumb: 'Attendance Policy' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./attendance-policy/attendance-policy-page.component').then(
        (m) => m.AttendancePolicyPageComponent,
      ),
  },
];
