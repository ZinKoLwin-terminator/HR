export interface NavItem {
  label: string;
  icon: string;
  /** Absolute route. Groups omit it. */
  route?: string;
  children?: NavItem[];
  /** Section name for grouping in the sidebar. */
  section?: string;
  /** Sub-heading shown above a run of consecutive children that share it. */
  group?: string;
  /**
   * Server permission key (`module:Action`) needed to see the entry. On a group it is the default
   * for its children; a child may name its own. Entries without one are always shown. UX only: the
   * server enforces the same keys.
   */
  permission?: string;
  /** Further keys needed as well as `permission` (all of them), where the server checks several. */
  alsoRequires?: readonly string[];
}

/** The entries (and groups with at least one entry) the user may see. */
export function visibleNavigation(
  items: NavItem[],
  can: (permission: string) => boolean,
): NavItem[] {
  return items.flatMap((item) => {
    if (!item.children) {
      return (!item.permission || can(item.permission)) && (item.alsoRequires ?? []).every(can)
        ? [item]
        : [];
    }
    const children = item.children.filter((child) => {
      const key = child.permission ?? item.permission;
      return (!key || can(key)) && (child.alsoRequires ?? []).every(can);
    });
    return children.length > 0 ? [{ ...item, children }] : [];
  });
}

/** Route of the first entry the user may see, in sidebar order (see {@link visibleNavigation}). */
export function firstVisibleRoute(
  items: NavItem[],
  can: (permission: string) => boolean,
): string | null {
  for (const item of visibleNavigation(items, can)) {
    const route = item.route ?? item.children?.find((child) => child.route)?.route;
    if (route) return route;
  }
  return null;
}

/** Single source of truth for the sidebar. Routes must exist in the route config. */
export const NAVIGATION: NavItem[] = [
  {
    label: 'Dashboard',
    icon: 'space_dashboard',
    route: '/dashboard',
    section: 'MAIN',
    permission: 'dashboard:View',
  },
  {
    label: 'Organization',
    permission: 'organization:View',
    icon: 'corporate_fare',
    section: 'OPERATIONS',
    children: [
      { label: 'Companies', icon: 'domain', route: '/organization/companies', group: 'Setup' },
      { label: 'Branches', icon: 'store', route: '/organization/branches', group: 'Setup' },
      { label: 'Departments', icon: 'lan', route: '/organization/departments', group: 'Setup' },
      { label: 'Sections', icon: 'workspaces', route: '/organization/sections', group: 'Setup' },
      { label: 'Positions', icon: 'work', route: '/organization/positions', group: 'Setup' },
      { label: 'Job Grades', icon: 'stairs', route: '/organization/job-grades', group: 'Setup' },
      {
        label: 'Reporting Structure',
        icon: 'account_tree',
        route: '/organization/reporting-structure',
        group: 'Report',
      },
    ],
  },
  {
    label: 'Employees',
    permission: 'employees:View',
    icon: 'groups',
    section: 'PEOPLE',
    children: [
      {
        label: 'Add Employee',
        icon: 'person_add',
        route: '/employees/new',
        group: 'Operations',
        permission: 'employees:Create',
      },
      {
        label: 'Employee Documents',
        icon: 'folder_shared',
        route: '/employees/documents',
        permission: 'employees:ViewSensitive',
        group: 'Operations',
      },
      {
        label: 'Do-not-rehire list',
        icon: 'person_off',
        route: '/employees/do-not-rehire',
        permission: 'employees:ViewBlacklist',
        group: 'Operations',
      },
      { label: 'Employee List', icon: 'badge', route: '/employees/list', group: 'Report' },
    ],
  },
  {
    label: 'Attendance',
    permission: 'attendance:View',
    icon: 'schedule',
    section: 'PEOPLE',
    children: [
      {
        label: 'Shift Management',
        icon: 'view_timeline',
        route: '/attendance/shifts',
        group: 'Setup',
      },
      {
        label: 'Rotation Patterns',
        icon: 'sync',
        route: '/attendance/rotation-patterns',
        group: 'Setup',
      },
      {
        label: 'Holiday Calendar',
        icon: 'event',
        route: '/attendance/holidays',
        group: 'Setup',
      },
      {
        label: 'Shift Assignment',
        icon: 'assignment_ind',
        route: '/attendance/shift-assignment',
        group: 'Setup',
      },
      {
        label: 'Work Schedules',
        icon: 'calendar_view_week',
        route: '/attendance/schedules',
        group: 'Setup',
      },
      {
        label: 'Check In / Out',
        icon: 'touch_app',
        route: '/attendance/check-in',
        permission: 'attendance:Create',
        group: 'Operations',
      },
      { label: 'Overtime', icon: 'more_time', route: '/attendance/overtime', group: 'Operations' },
      {
        label: 'Adjustments',
        icon: 'edit_calendar',
        route: '/attendance/adjustments',
        group: 'Operations',
      },
      {
        label: 'Dashboard',
        icon: 'monitoring',
        route: '/attendance/dashboard',
        group: 'Report',
      },
      {
        label: 'Attendance Records',
        icon: 'fact_check',
        route: '/attendance/records',
        group: 'Report',
      },
      {
        label: 'Late & Early',
        icon: 'running_with_errors',
        route: '/attendance/exceptions',
        group: 'Report',
      },
      {
        label: 'Location Log',
        icon: 'location_on',
        route: '/attendance/punch-locations',
        // The API shows the log to the HR tier only: attendance:Approve with employees:Edit.
        permission: 'attendance:Approve',
        alsoRequires: ['employees:Edit'],
        group: 'Report',
      },
    ],
  },
  {
    label: 'Leave Management',
    permission: 'leave:View',
    icon: 'beach_access',
    section: 'PEOPLE',
    children: [
      { label: 'Leave Types', icon: 'category', route: '/leave/types', group: 'Setup' },
      { label: 'Leave Policies', icon: 'policy', route: '/leave/policies', group: 'Setup' },
      {
        label: 'Sandwich Leave',
        icon: 'event_busy',
        route: '/leave/sandwich',
        permission: 'leave:Edit',
        group: 'Setup',
      },
      {
        label: 'Leave Applications',
        icon: 'note_add',
        route: '/leave/applications',
        group: 'Operations',
      },
      {
        label: 'Leave Approvals',
        icon: 'task_alt',
        route: '/leave/approvals',
        permission: 'leave:Approve',
        group: 'Operations',
      },
      {
        label: 'Leave Balances',
        icon: 'account_balance_wallet',
        route: '/leave/balances',
        group: 'Report',
      },
      {
        label: 'Leave Calendar',
        icon: 'calendar_month',
        route: '/leave/calendar',
        group: 'Report',
      },
    ],
  },
  // The employee and reviewer entries name their own `kpi:*` keys; the group's key is only the
  // default of the HR setup and planning entries. A role with `kpi:View` alone sees My KPIs only.
  {
    label: 'Performance',
    permission: 'kpi-setup:View',
    icon: 'trending_up',
    section: 'PEOPLE',
    children: [
      {
        label: 'Dashboard',
        icon: 'monitoring',
        route: '/performance/dashboard',
        permission: 'kpi:View',
        group: 'Operations',
      },
      {
        label: 'My KPIs',
        icon: 'insights',
        route: '/performance/my-kpis',
        permission: 'kpi:View',
        group: 'Operations',
      },
      {
        label: 'Reviews',
        icon: 'rate_review',
        route: '/performance/reviews',
        permission: 'kpi:Approve',
        group: 'Operations',
      },
      {
        label: 'Reports',
        icon: 'query_stats',
        route: '/performance/reports',
        permission: 'kpi:View',
        group: 'Operations',
      },
      {
        label: 'Assignments',
        icon: 'assignment_turned_in',
        route: '/performance/assignments',
        group: 'Operations',
      },
      { label: 'Templates', icon: 'fact_check', route: '/performance/templates', group: 'Setup' },
      { label: 'Categories', icon: 'category', route: '/performance/categories', group: 'Setup' },
      {
        label: 'Evaluation Periods',
        icon: 'date_range',
        route: '/performance/periods',
        group: 'Setup',
      },
      {
        label: 'Rating Bands',
        icon: 'military_tech',
        route: '/performance/rating-bands',
        group: 'Setup',
      },
    ],
  },
  // Grievances: the employee's own entries need `grievance:View`; the case-team entries (later
  // slices) name their own `grievance-*` keys.
  {
    label: 'Grievances',
    permission: 'grievance:View',
    icon: 'gavel',
    section: 'PEOPLE',
    children: [
      {
        label: 'Overview',
        icon: 'space_dashboard',
        route: '/grievances/overview',
        group: 'My grievances',
      },
      {
        label: 'My Grievances',
        icon: 'report',
        route: '/grievances/my',
        group: 'My grievances',
      },
      // Case team: each entry names its own key, so an investigator-only or reviewer-only role
      // still sees the group (a group shows when any child is visible).
      {
        label: 'Dashboard',
        icon: 'monitoring',
        route: '/grievances/dashboard',
        permission: 'grievance-management:View',
        group: 'Case team',
      },
      {
        label: 'Case Management',
        icon: 'folder_shared',
        route: '/grievances/cases',
        permission: 'grievance-management:View',
        group: 'Case team',
      },
      {
        label: 'Investigations',
        icon: 'manage_search',
        route: '/grievances/investigations',
        permission: 'grievance-investigation:View',
        group: 'Case team',
      },
      {
        label: 'Reviews',
        icon: 'fact_check',
        route: '/grievances/reviews',
        permission: 'grievance-review:View',
        group: 'Case team',
      },
      {
        label: 'Review Summary',
        icon: 'insights',
        route: '/grievances/review-summary',
        permission: 'grievance-review:View',
        group: 'Case team',
      },
      {
        label: 'Reports',
        icon: 'query_stats',
        route: '/grievances/reports',
        permission: 'grievance-management:View',
        group: 'Report',
      },
      {
        label: 'Categories',
        icon: 'category',
        route: '/grievances/categories',
        permission: 'grievance-management:View',
        group: 'Setup',
      },
    ],
  },
  {
    label: 'Payroll',
    permission: 'payroll:View',
    icon: 'payments',
    section: 'OPERATIONS',
    children: [
      {
        label: 'Salary Components',
        icon: 'list_alt',
        route: '/payroll/salary-components',
        group: 'Setup',
      },
      {
        label: 'Salary Structures',
        icon: 'account_balance',
        route: '/payroll/salary-structures',
        group: 'Setup',
      },
      {
        label: 'Employee Salaries',
        icon: 'request_quote',
        route: '/payroll/employee-salaries',
        group: 'Setup',
      },
      {
        label: 'Overtime Policies',
        icon: 'more_time',
        route: '/payroll/overtime-policies',
        group: 'Setup',
      },
      {
        label: 'Pay Items',
        icon: 'playlist_add',
        route: '/payroll/pay-items',
        group: 'Operations',
      },
      {
        label: 'Attendance Bonus',
        icon: 'emoji_events',
        route: '/payroll/attendance-bonus',
        group: 'Operations',
      },
      {
        label: 'Absence Deduction',
        icon: 'event_busy',
        route: '/payroll/absence-deduction',
        group: 'Operations',
      },
      {
        label: 'Salary Proration',
        icon: 'date_range',
        route: '/payroll/salary-proration',
        group: 'Operations',
      },
      {
        label: 'Payroll Processing',
        icon: 'calculate',
        route: '/payroll/processing',
        group: 'Operations',
      },
      { label: 'Payslips', icon: 'receipt_long', route: '/payroll/payslips', group: 'Report' },
      { label: 'Payroll History', icon: 'history', route: '/payroll/history', group: 'Report' },
    ],
  },
  {
    label: 'Announcements',
    permission: 'announcements:View',
    icon: 'campaign',
    route: '/announcements',
    section: 'OPERATIONS',
  },
  {
    label: 'Fines',
    permission: 'fines:View',
    icon: 'gavel',
    section: 'OPERATIONS',
    children: [
      { label: 'Fine Types', icon: 'category', route: '/fines/types', group: 'Setup' },
      {
        label: 'Fine Policy',
        icon: 'timer_off',
        route: '/fines/attendance-policy',
        group: 'Setup',
      },
      { label: 'Staff Fines', icon: 'receipt_long', route: '/fines/staff', group: 'Operations' },
    ],
  },
  {
    label: 'Recruitment',
    permission: 'recruitment:View',
    icon: 'person_search',
    section: 'OPERATIONS',
    children: [
      { label: 'Job Openings', icon: 'work_outline', route: '/recruitment/job-openings' },
      { label: 'Candidates', icon: 'contacts', route: '/recruitment/candidates' },
      { label: 'Interviews', icon: 'event_available', route: '/recruitment/interviews' },
      { label: 'Pipeline', icon: 'view_kanban', route: '/recruitment/pipeline' },
    ],
  },
  {
    label: 'Data Exchange',
    permission: 'excel:View',
    icon: 'swap_vert',
    section: 'SYSTEM',
    children: [
      {
        label: 'Import Data',
        icon: 'upload_file',
        route: '/data-exchange/import',
        permission: 'excel:Import',
      },
      { label: 'Import History', icon: 'history', route: '/data-exchange/history' },
    ],
  },
  {
    label: 'Settings',
    permission: 'settings:View',
    icon: 'settings',
    section: 'SYSTEM',
    children: [
      { label: 'General Settings', icon: 'tune', route: '/settings/general' },
      { label: 'Users', icon: 'manage_accounts', route: '/settings/users' },
      {
        label: 'Password Requests',
        icon: 'lock_reset',
        route: '/settings/password-reset-requests',
      },
      { label: 'Roles', icon: 'admin_panel_settings', route: '/settings/roles' },
      { label: 'Permissions', icon: 'key', route: '/settings/permissions' },
    ],
  },
  // Employee self-service: no permission key, every signed-in user sees it. It is listed last so a
  // user with no module access still lands somewhere useful, while everyone else lands on their module.
  {
    label: 'My Payslips',
    icon: 'receipt_long',
    route: '/my/payslips',
    section: 'MAIN',
  },
  { label: 'My Fines', icon: 'gavel', route: '/my/fines', section: 'MAIN' },
  { label: 'My Announcements', icon: 'campaign', route: '/my/announcements', section: 'MAIN' },
];
