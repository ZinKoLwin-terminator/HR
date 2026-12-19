import { Routes } from '@angular/router';
import { unsavedChangesGuard } from '../../core/guards/unsaved-changes.guard';

export const PAYROLL_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'processing' },
  {
    path: 'overview',
    title: 'Payroll',
    data: { module: 'payroll' },
    loadComponent: () =>
      import('../module-overview/module-overview.component').then((m) => m.ModuleOverviewComponent),
  },
  {
    path: 'salary-structures',
    title: 'Salary Structures',
    data: { breadcrumb: 'Salary Structures' },
    loadComponent: () =>
      import('./salary-structures/salary-structures-page.component').then(
        (m) => m.SalaryStructuresPageComponent,
      ),
  },
  {
    path: 'salary-components',
    title: 'Salary Components',
    data: { breadcrumb: 'Salary Components' },
    loadComponent: () =>
      import('./salary-components/salary-components-page.component').then(
        (m) => m.SalaryComponentsPageComponent,
      ),
  },
  {
    path: 'employee-salaries',
    title: 'Employee Salaries',
    data: { breadcrumb: 'Employee Salaries' },
    loadComponent: () =>
      import('./employee-salaries/employee-salaries-page.component').then(
        (m) => m.EmployeeSalariesPageComponent,
      ),
  },
  {
    path: 'overtime-policies',
    title: 'Overtime Policies',
    data: { breadcrumb: 'Overtime Policies' },
    loadComponent: () =>
      import('./overtime-policies/overtime-policies-page.component').then(
        (m) => m.OvertimePoliciesPageComponent,
      ),
  },
  {
    path: 'pay-items',
    title: 'Pay Items',
    data: { breadcrumb: 'Pay Items' },
    loadComponent: () =>
      import('./pay-items/pay-items-page.component').then((m) => m.PayItemsPageComponent),
  },
  {
    path: 'attendance-bonus',
    title: 'Attendance Bonus',
    data: { breadcrumb: 'Attendance Bonus' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./attendance-bonus/attendance-bonus-policy-page.component').then(
        (m) => m.AttendanceBonusPolicyPageComponent,
      ),
  },
  {
    path: 'salary-proration',
    title: 'Salary Proration',
    data: { breadcrumb: 'Salary Proration' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./salary-proration/proration-policy-page.component').then(
        (m) => m.ProrationPolicyPageComponent,
      ),
  },
  {
    path: 'absence-deduction',
    title: 'Absence Deduction',
    data: { breadcrumb: 'Absence Deduction' },
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () =>
      import('./absence-deduction/absence-deduction-policy-page.component').then(
        (m) => m.AbsenceDeductionPolicyPageComponent,
      ),
  },
  {
    path: 'processing',
    data: { breadcrumb: 'Payroll Processing' },
    children: [
      {
        path: '',
        title: 'Payroll Processing',
        loadComponent: () =>
          import('./payroll-processing/payroll-processing-page.component').then(
            (m) => m.PayrollProcessingPageComponent,
          ),
      },
      {
        path: ':id',
        title: 'Payroll Review',
        data: { breadcrumb: 'Review' },
        loadComponent: () =>
          import('./payroll-review/payroll-review.component').then((m) => m.PayrollReviewComponent),
      },
    ],
  },
  {
    path: 'payslips',
    data: { breadcrumb: 'Payslips' },
    children: [
      {
        path: '',
        title: 'Payslips',
        loadComponent: () =>
          import('./payslips/payslips-list.component').then((m) => m.PayslipsListComponent),
      },
      {
        path: ':id',
        title: 'Payslip',
        data: { breadcrumb: 'Payslip' },
        loadComponent: () =>
          import('./payslips/payslip-view.component').then((m) => m.PayslipViewComponent),
      },
    ],
  },
  {
    path: 'history',
    title: 'Payroll History',
    data: { breadcrumb: 'Payroll History' },
    loadComponent: () =>
      import('./payroll-history/payroll-history.component').then((m) => m.PayrollHistoryComponent),
  },
];
