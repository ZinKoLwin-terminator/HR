import { NAVIGATION, NavItem, visibleNavigation } from './navigation';

/**
 * A module of the icon rail. Its pages are not listed here: they are the children of the
 * `NAVIGATION` entries named in `sources`, so routes and permission keys keep one source of truth.
 */
export interface AppModule {
  readonly id: string;
  /** Short label under the rail icon. */
  readonly label: string;
  readonly icon: string;
  /** One line about the module (module cards, the All modules panel, search). */
  readonly summary: string;
  /** URL prefixes that belong to the module (the longest match wins). */
  readonly bases: readonly string[];
  /** Labels of the `NAVIGATION` entries whose pages (or the entry itself) make up the module. */
  readonly sources: readonly string[];
  /** Group given to the pages of a source whose entries name none (e.g. Data Exchange). */
  readonly sourceGroups?: Readonly<Record<string, string>>;
  /** Route of the module's Overview page, when it has one. */
  readonly overview?: string;
  /** Permission the Overview page needs (the module's route guard). */
  readonly overviewPermission?: string;
  /** Shown at the bottom of the rail. */
  readonly pinned?: boolean;
}

/** A module with the pages the signed-in user may open. */
export interface VisibleModule extends AppModule {
  readonly pages: readonly NavItem[];
  /** True when the Overview page exists and the user may open it. */
  readonly hasOverview: boolean;
  /** Where the rail link goes: the Overview, otherwise the first page. */
  readonly entry: string;
}

/** Route of the generic overview page of a module that has no overview of its own. */
export const moduleOverviewRoute = (id: string) => `/modules/${id}`;

/** The module ribbon, left to right (the order of the reference design). */
export const APP_MODULES: readonly AppModule[] = [
  {
    id: 'home',
    label: 'Dashboard',
    icon: 'space_dashboard',
    summary: 'Today at a glance',
    bases: ['/dashboard'],
    sources: ['Dashboard'],
  },
  {
    id: 'organization',
    label: 'Organization',
    icon: 'corporate_fare',
    summary: 'Manage organizational structures, teams, and reporting relationships.',
    bases: ['/organization'],
    sources: ['Organization'],
    overview: '/organization/overview',
    overviewPermission: 'organization:View',
  },
  {
    id: 'people',
    label: 'Employees',
    icon: 'groups',
    summary: 'Manage employee profiles, documents, and employment records.',
    bases: ['/employees'],
    sources: ['Employees'],
    overview: '/employees/overview',
    overviewPermission: 'employees:View',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    icon: 'schedule',
    summary: 'Configure work schedules, track time entries, and review attendance records.',
    bases: ['/attendance'],
    sources: ['Attendance'],
    overview: '/attendance/overview',
    overviewPermission: 'attendance:View',
  },
  {
    id: 'leave',
    label: 'Leave Management',
    icon: 'event_available',
    summary: 'Manage leave policies, employee requests, and leave balances.',
    bases: ['/leave'],
    sources: ['Leave Management'],
    overview: '/leave/overview',
    overviewPermission: 'leave:View',
  },
  {
    id: 'payroll',
    label: 'Payroll',
    icon: 'account_balance_wallet',
    summary: 'Configure compensation, process salaries, and review payroll records.',
    bases: ['/payroll'],
    sources: ['Payroll'],
    overview: '/payroll/overview',
    overviewPermission: 'payroll:View',
  },
  {
    id: 'recruitment',
    label: 'Recruitment',
    icon: 'person_search',
    summary: 'Manage job openings, candidates, and the hiring process.',
    bases: ['/recruitment'],
    sources: ['Recruitment'],
    overview: '/recruitment/overview',
    overviewPermission: 'recruitment:View',
  },
  {
    id: 'performance',
    label: 'Performance',
    icon: 'trending_up',
    summary: 'Set performance goals, manage evaluations, and review results.',
    bases: ['/performance'],
    sources: ['Performance'],
    overview: moduleOverviewRoute('performance'),
  },
  {
    id: 'announcements',
    label: 'Announcements',
    icon: 'campaign',
    summary: 'Company news for every employee.',
    bases: ['/announcements'],
    sources: ['Announcements'],
    overview: '/announcements/overview',
    overviewPermission: 'announcements:View',
  },
  {
    id: 'fines',
    label: 'Fines',
    icon: 'gavel',
    summary: 'Configure fine policies and maintain staff fine records.',
    bases: ['/fines'],
    sources: ['Fines'],
    overview: '/fines/overview',
    overviewPermission: 'fines:View',
  },
  {
    id: 'grievances',
    label: 'Grievances',
    icon: 'forum',
    summary: 'Manage grievances, case reviews, and related reporting.',
    bases: ['/grievances'],
    sources: ['Grievances'],
    overview: moduleOverviewRoute('grievances'),
  },
  {
    id: 'data-exchange',
    label: 'Data Exchange',
    icon: 'swap_horiz',
    summary: 'Import HR records and review previous data imports.',
    bases: ['/data-exchange'],
    sources: ['Data Exchange'],
    overview: moduleOverviewRoute('data-exchange'),
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'settings',
    summary: 'Manage system preferences, users, roles, and permissions.',
    bases: ['/settings'],
    sources: ['Settings'],
    overview: '/settings/overview',
    overviewPermission: 'settings:View',
  },
  {
    id: 'my',
    label: 'My Workspace',
    icon: 'person',
    summary: 'Access your payslips, fines, and company announcements.',
    bases: ['/my'],
    sources: ['My Payslips', 'My Fines', 'My Announcements'],
    overview: moduleOverviewRoute('my'),
  },
];

/** One line per page, shown on the Overview cards (keyed by route). */
export const PAGE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  '/employees/new': 'Hire someone and start their record.',
  '/employees/documents': 'Contracts, IDs and other files, by employee.',
  '/employees/do-not-rehire': 'People who must not be hired again.',
  '/employees/list': 'Every employee, with search and export.',
  '/organization/companies':
    'The legal entities that employ people. Everything else sits under one.',
  '/organization/branches': 'Offices or sites that belong to a company.',
  '/organization/departments': 'Teams inside a branch, such as Finance or Sales.',
  '/organization/sections': 'Smaller units inside a department.',
  '/organization/positions': 'The job titles people hold, such as Accountant.',
  '/organization/job-grades': 'Levels for pay and seniority, linked to positions.',
  '/organization/reporting-structure':
    'Who reports to whom, from each company down to every employee.',
  '/leave/types': 'Annual, casual, medical and the other kinds of leave.',
  '/leave/policies': 'Who gets how many days, and the rules for taking them.',
  '/leave/sandwich': 'When leave around a holiday or weekend becomes unpaid.',
  '/leave/applications': 'Apply for leave and follow each request.',
  '/leave/approvals': 'Requests waiting for your decision.',
  '/leave/balances': 'Days taken and left, per employee and leave type.',
  '/leave/calendar': 'Who is away, day by day.',
  '/attendance/shifts': 'Working hours, breaks and grace time for each shift.',
  '/attendance/rotation-patterns': 'Repeating shift cycles, such as day then night.',
  '/attendance/holidays': 'Public and company holidays for the year.',
  '/attendance/shift-assignment': 'Which shift or rotation each employee works.',
  '/attendance/schedules': 'Who works when, day by day.',
  '/attendance/check-in': 'Record the start and end of a working day.',
  '/attendance/overtime': 'Extra hours worked, and their approval.',
  '/attendance/adjustments': 'Fix a missed or wrong check-in or out.',
  '/attendance/dashboard': 'Today at a glance: present, late and absent.',
  '/attendance/records': 'Every check-in and out, by employee and day.',
  '/attendance/exceptions': 'Late arrivals and early leavers.',
  '/attendance/punch-locations': 'Where each check-in and out was made.',
  '/performance/templates': 'The KPI sets used to rate each role.',
  '/performance/categories': 'Groups that KPIs are sorted into.',
  '/performance/periods': 'The review cycles, such as a quarter or a year.',
  '/performance/rating-bands': 'Score ranges and the rating each one earns.',
  '/performance/assignments': 'Which template and period each employee gets.',
  '/performance/my-kpis': 'Your own KPIs and how you are doing.',
  '/performance/reviews': 'Rate employees against their KPIs.',
  '/performance/dashboard': 'Scores and progress across the company.',
  '/performance/reports': 'Results by employee, team and period.',
  '/grievances/my': 'Raise a grievance and follow it.',
  '/grievances/categories': 'The kinds of grievance people can raise.',
  '/grievances/cases': 'Every grievance, from raised to closed.',
  '/grievances/investigations': 'Findings and evidence for each case.',
  '/grievances/reviews': 'Cases waiting for a decision.',
  '/grievances/review-summary': 'Decisions made and their outcomes.',
  '/grievances/dashboard': 'Open cases, ageing and trends.',
  '/grievances/reports': 'Grievance figures by type, team and period.',
  '/payroll/salary-components': 'Earnings and deductions a salary is built from.',
  '/payroll/salary-structures': 'Reusable sets of components for a grade or role.',
  '/payroll/employee-salaries': 'Assign and change each employee’s salary.',
  '/payroll/overtime-policies': 'How overtime hours are paid.',
  '/payroll/pay-items': 'One-off additions and deductions for a period.',
  '/payroll/attendance-bonus': 'Bonus for a clean attendance month.',
  '/payroll/absence-deduction': 'What an unpaid absence takes off pay.',
  '/payroll/salary-proration': 'Part-month pay for joiners and leavers.',
  '/payroll/processing': 'Prepare, approve and close each month.',
  '/payroll/payslips': 'Every employee’s payslip, by run.',
  '/payroll/history': 'Past runs and their totals.',
  '/recruitment/job-openings': 'Open roles and how many people each needs.',
  '/recruitment/candidates': 'Everyone who applied, and where they stand.',
  '/recruitment/interviews': 'Scheduled interviews and their outcomes.',
  '/recruitment/pipeline': 'Candidates by stage, from applied to selected.',
  '/fines/types': 'The kinds of fine and their amounts.',
  '/fines/attendance-policy': 'Fines raised automatically for late and early.',
  '/fines/staff': 'Issue fines and track them to the payslip.',
  '/settings/general': 'Company name, currency, dates and defaults.',
  '/settings/users': 'Who can sign in.',
  '/settings/password-reset-requests': 'Forgotten passwords that people asked you to reset.',
  '/settings/roles': 'Roles and what each one can do.',
  '/settings/permissions': 'Every permission key, by module.',
  '/data-exchange/import': 'Bring employees and other records in from Excel.',
  '/data-exchange/history': 'Past imports and their results.',
  '/grievances/overview': 'Your grievance activity at a glance.',
  '/my/payslips': 'View your salary statements.',
  '/my/fines': 'Review your recorded fines.',
  '/my/announcements': 'Read company announcements.',
};

/** A shortcut to a common task (Home, the All modules panel and search). */
export interface QuickAction {
  readonly label: string;
  readonly icon: string;
  readonly route: string;
  readonly tone: 'success' | 'info' | 'warning' | 'neutral' | 'violet';
  /** Server permission key needed to show it (UX only). */
  readonly permission: string;
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    label: 'Add employee',
    icon: 'add',
    route: '/employees/new',
    tone: 'success',
    permission: 'employees:Create',
  },
  {
    label: 'Check in / out',
    icon: 'schedule',
    route: '/attendance/check-in',
    tone: 'info',
    permission: 'attendance:Create',
  },
  {
    label: 'Apply leave',
    icon: 'beach_access',
    route: '/leave/applications',
    tone: 'warning',
    permission: 'leave:Create',
  },
  {
    label: 'Run payroll',
    icon: 'payments',
    route: '/payroll/processing',
    tone: 'neutral',
    permission: 'payroll:View',
  },
  {
    label: 'Job openings',
    icon: 'work_outline',
    route: '/recruitment/job-openings',
    tone: 'violet',
    permission: 'recruitment:View',
  },
  {
    label: 'Import data',
    icon: 'upload',
    route: '/data-exchange/import',
    tone: 'neutral',
    permission: 'excel:Import',
  },
];

/** The modules the user may open, each with its visible pages (UX only; the server enforces). */
export function visibleModules(
  can: (permission: string) => boolean,
  modules: readonly AppModule[] = APP_MODULES,
  navigation: NavItem[] = NAVIGATION,
): VisibleModule[] {
  const nav = visibleNavigation(navigation, can);
  return modules.flatMap((module) => {
    const pages = module.sources.flatMap((source) => {
      const item = nav.find((entry) => entry.label === source);
      if (!item) return [];
      const group = module.sourceGroups?.[source];
      if (!item.children) return [item];
      return item.children.map((child) => (child.group || !group ? child : { ...child, group }));
    });
    const hasOverview =
      !!module.overview &&
      pages.length > 0 &&
      (!module.overviewPermission || can(module.overviewPermission));
    const entry = hasOverview ? module.overview : pages.find((p) => p.route)?.route;
    return entry ? [{ ...module, pages, hasOverview, entry }] : [];
  });
}

/** The module a URL belongs to, by its longest matching prefix. */
export function moduleForUrl<T extends AppModule>(modules: readonly T[], url: string): T | null {
  const path = url.split(/[?#]/)[0];
  const generic = /^\/modules\/([^/]+)$/.exec(path);
  if (generic) return modules.find((m) => m.id === generic[1]) ?? null;
  let best: T | null = null;
  let bestLength = 0;
  for (const module of modules) {
    for (const base of module.bases) {
      if ((path === base || path.startsWith(base + '/')) && base.length > bestLength) {
        best = module;
        bestLength = base.length;
      }
    }
  }
  return best;
}
