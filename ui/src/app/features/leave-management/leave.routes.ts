import { Routes } from '@angular/router';
import { permissionGuard } from '../../core/guards/permission.guard';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';

export const LEAVE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'applications' },
  {
    path: 'overview',
    title: 'Leave',
    data: { module: 'leave' },
    loadComponent: () =>
      import('../module-overview/module-overview.component').then((m) => m.ModuleOverviewComponent),
  },
  {
    path: 'types',
    title: 'Leave Types',
    data: { breadcrumb: 'Leave Types' },
    loadComponent: () =>
      import('./leave-types/leave-types-page.component').then((m) => m.LeaveTypesPageComponent),
  },
  {
    path: 'policies',
    title: 'Leave Policies',
    data: { breadcrumb: 'Leave Policies' },
    loadComponent: () =>
      import('./leave-policies/leave-policies-page.component').then(
        (m) => m.LeavePoliciesPageComponent,
      ),
  },
  {
    path: 'sandwich',
    title: 'Sandwich Leave',
    data: { breadcrumb: 'Sandwich Leave', permission: 'leave:Edit' },
    canActivate: [permissionGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./sandwich-leave/sandwich-leave-page.component').then(
        (m) => m.SandwichLeavePageComponent,
      ),
  },
  {
    path: 'balances',
    title: 'Leave Balances',
    data: { breadcrumb: 'Leave Balances' },
    loadComponent: () =>
      import('./leave-balances/leave-balances.component').then((m) => m.LeaveBalancesComponent),
  },
  {
    path: 'applications',
    title: 'Leave Applications',
    data: { breadcrumb: 'Leave Applications' },
    loadComponent: () =>
      import('./leave-applications/leave-applications-page.component').then(
        (m) => m.LeaveApplicationsPageComponent,
      ),
  },
  {
    path: 'approvals',
    title: 'Leave Approvals',
    data: { breadcrumb: 'Leave Approvals', permission: 'leave:Approve' },
    canActivate: [permissionGuard],
    loadComponent: () =>
      import('./leave-approvals/leave-approvals-page.component').then(
        (m) => m.LeaveApprovalsPageComponent,
      ),
  },
  {
    path: 'calendar',
    title: 'Leave Calendar',
    data: { breadcrumb: 'Leave Calendar' },
    loadComponent: () =>
      import('./leave-calendar/leave-calendar.component').then((m) => m.LeaveCalendarComponent),
  },
];
