import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest, map } from 'rxjs';
import { PAGE_DESCRIPTIONS } from '../../core/constants/modules';
import { NavItem } from '../../core/constants/navigation';
import { DashboardDataService } from '../../core/services/data/dashboard-data.service';
import { ModuleNavService } from '../../core/services/module-nav.service';
import { PermissionService } from '../../core/services/permission.service';
import {
  MenuCardComponent,
  MenuCardItem,
} from '../../shared/components/menu-card/menu-card.component';
import { safeValue } from '../../shared/utilities/resource-value';
import { ModuleGuideComponent } from './module-guide.component';
import { ModuleGuidePanelComponent } from './module-guide-panel.component';
import { MODULE_GUIDES } from './module-guides';
import { PayrollHighlightsComponent } from './payroll-highlights.component';

interface HeaderAction {
  readonly label: string;
  readonly route: string;
  readonly icon?: string;
  /** Needed as well as the route being one of the module's visible pages. */
  readonly permission?: string;
}

interface ModuleConfig {
  readonly description: string;
  readonly secondary?: HeaderAction;
  readonly primary?: HeaderAction;
}

const CONFIG: Readonly<Record<string, ModuleConfig>> = {
  people: {
    description: 'Everyone who works here: records, documents and exits.',
    secondary: { label: 'Employee list', route: '/employees/list', icon: 'groups' },
    primary: { label: 'Add employee', route: '/employees/new', icon: 'add' },
  },
  organization: {
    description:
      'How the group is set up: companies, branches, teams and roles. Every card opens its own page.',
    secondary: {
      label: 'Reporting structure',
      route: '/organization/reporting-structure',
      icon: 'account_tree',
    },
    primary: {
      label: 'Add department',
      route: '/organization/departments/new',
      icon: 'add',
      permission: 'organization:Create',
    },
  },
  attendance: {
    description: 'Who is in today, shifts and schedules, and the records behind them.',
    secondary: { label: 'Dashboard', route: '/attendance/dashboard', icon: 'insights' },
    primary: {
      label: 'Check in / out',
      route: '/attendance/check-in',
      icon: 'login',
    },
  },
  leave: {
    description: 'Leave requests, approvals and balances, and the rules behind them.',
    secondary: { label: 'Leave calendar', route: '/leave/calendar', icon: 'calendar_month' },
    primary: { label: 'Apply leave', route: '/leave/applications', icon: 'add' },
  },
  payroll: {
    description:
      'Pay runs, payslips and salaries. Start with what needs you, then jump to any payroll page.',
    secondary: { label: 'Payslips', route: '/payroll/payslips', icon: 'receipt_long' },
    primary: { label: 'Run payroll', route: '/payroll/processing', icon: 'payments' },
  },
  recruitment: {
    description: 'Open roles, the people who applied and their interviews.',
    secondary: { label: 'Pipeline', route: '/recruitment/pipeline', icon: 'filter_alt' },
    primary: { label: 'Job openings', route: '/recruitment/job-openings', icon: 'work_outline' },
  },
  fines: {
    description: 'Fines issued to staff, and the types and attendance rules behind them.',
    secondary: { label: 'Fine types', route: '/fines/types', icon: 'sell' },
    primary: { label: 'Staff fines', route: '/fines/staff', icon: 'receipt_long' },
  },
  settings: {
    description: 'Company settings, who can sign in and what they can do, and data imports.',
    secondary: { label: 'Roles', route: '/settings/roles', icon: 'badge' },
    primary: {
      label: 'Users',
      route: '/settings/users',
      icon: 'manage_accounts',
    },
  },
};

interface Stat {
  readonly value: number;
  readonly label: string;
  readonly icon: string;
  readonly tone: 'blue' | 'green' | 'amber' | 'violet';
}

interface PageGroup {
  readonly title: string;
  readonly pages: readonly NavItem[];
}

/** A card of the overview: a themed run of a category's pages. */
interface Tile {
  readonly title: string;
  readonly icon: string;
  readonly items: readonly MenuCardItem[];
  readonly shown: readonly MenuCardItem[];
}

interface TileGroup {
  readonly heading: string;
  readonly tiles: readonly Tile[];
}

/**
 * How each category is split into cards: [title, icon, number of pages], in page order. Used only
 * when the counts add up to the category's visible pages (a user who sees fewer pages gets one
 * card per category instead).
 */
const COLLECTIONS: Readonly<
  Record<string, Readonly<Record<string, readonly [string, string, number][]>>>
> = {
  payroll: {
    Setup: [
      ['Salary setup', 'layers', 2],
      ['Pay policies', 'account_balance_wallet', 2],
    ],
    Operations: [
      ['Pay adjustments', 'tune', 4],
      ['Payroll run', 'sync_alt', 1],
    ],
    Report: [['Statements & history', 'receipt_long', 2]],
  },
  organization: {
    Setup: [
      ['Company structure', 'apartment', 4],
      ['Job framework', 'work', 2],
    ],
    Report: [['Organization chart', 'account_tree', 1]],
  },
  people: {
    Operations: [
      ['Employee onboarding', 'person_add', 2],
      ['Rehire eligibility', 'shield', 1],
    ],
    Report: [['Staff directory', 'groups', 1]],
  },
  attendance: {
    Setup: [
      ['Shifts & rotations', 'schedule', 2],
      ['Holidays', 'event', 1],
      ['Scheduling', 'calendar_view_week', 2],
    ],
    Operations: [['Time tracking', 'timer', 3]],
    Report: [
      ['Attendance insights', 'insights', 2],
      ['Exceptions & locations', 'location_on', 2],
    ],
  },
  leave: {
    Setup: [['Leave rules', 'rule', 2]],
    Operations: [['Request management', 'task_alt', 2]],
    Report: [['Leave tracking', 'event_note', 2]],
  },
  fines: {
    Setup: [['Fine policies', 'policy', 2]],
    Operations: [['Employee fines', 'gavel', 1]],
  },
  recruitment: {
    '': [
      ['Vacancies', 'work', 1],
      ['Applicants', 'person_search', 1],
      ['Hiring stages', 'filter_alt', 2],
    ],
  },
  'data-exchange': {
    '': [
      ['Data transfer', 'upload', 1],
      ['Import records', 'history', 1],
    ],
  },
  my: {
    '': [
      ['My pay', 'account_balance_wallet', 2],
      ['Company news', 'campaign', 1],
    ],
  },
};

const CATEGORY_ICONS: Readonly<Record<string, string>> = {
  Setup: 'settings',
  Operations: 'layers',
  Report: 'bar_chart',
};

/**
 * The page a module opens on: what needs attention first (from the dashboard summary, when the
 * user may read it), then a card for every page of the module, in the groups of the tab bar.
 */
@Component({
  selector: 'app-module-overview',
  imports: [
    DecimalPipe,
    RouterLink,
    MatIconModule,
    ModuleGuideComponent,
    ModuleGuidePanelComponent,
    PayrollHighlightsComponent,
    MenuCardComponent,
  ],
  host: { '(document:keydown)': 'onDocumentKeydown($event)' },
  templateUrl: './module-overview.component.html',
  styleUrl: './module-overview.component.scss',
})
export class ModuleOverviewComponent {
  private readonly nav = inject(ModuleNavService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly dashboardApi = inject(DashboardDataService);

  private readonly route = inject(ActivatedRoute);
  /** From the route's data (`/employees/overview`) or the generic `/modules/:module` route. */
  private readonly moduleId = toSignal(
    combineLatest([this.route.data, this.route.paramMap]).pipe(
      map(([d, params]) => (d['module'] as string) ?? params.get('module') ?? ''),
    ),
    { initialValue: '' },
  );

  /** Shows each page's description on the cards. */
  protected readonly detailed = signal(false);
  protected readonly search = signal('');

  protected readonly module = computed(
    () => this.nav.modules().find((m) => m.id === this.moduleId()) ?? null,
  );

  protected readonly config = computed<ModuleConfig>(
    () => CONFIG[this.moduleId()] ?? { description: this.module()?.summary ?? '' },
  );

  protected readonly pageRoutes = computed(
    () => new Set((this.module()?.pages ?? []).map((p) => p.route)),
  );

  /** A header action shows when its page is one the user may open (and it needs no more). */
  private allowed(action: HeaderAction | undefined): HeaderAction | null {
    if (!action) return null;
    const base = action.route.endsWith('/new') ? action.route.slice(0, -4) : action.route;
    const visible = this.pageRoutes().has(action.route) || this.pageRoutes().has(base);
    return visible && (!action.permission || this.permissions.can(action.permission))
      ? action
      : null;
  }

  /** The module's step-by-step user guide, when one is written. */
  protected readonly guide = computed(() => MODULE_GUIDES[this.moduleId()] ?? null);
  /** The guide replaces the menus while open. */
  protected readonly guideOpen = signal(false);
  protected readonly guideSteps = computed(
    () => this.guide()?.sections.reduce((n, sec) => n + sec.steps.length, 0) ?? 0,
  );

  protected readonly primary = computed(() => this.allowed(this.config().primary));
  protected readonly secondary = computed(() => this.allowed(this.config().secondary));

  /** The module's frequent tasks (the main one first), each with a one-line hint. */
  protected readonly quickActions = computed(() =>
    [
      { action: this.primary(), main: true },
      { action: this.secondary(), main: false },
    ].flatMap(({ action, main }) =>
      action
        ? [
            {
              ...action,
              main,
              icon: action.icon ?? 'arrow_outward',
              hint: PAGE_DESCRIPTIONS[action.route] ?? (main ? 'Start here' : 'Open'),
            },
          ]
        : [],
    ),
  );

  protected readonly groups = computed<PageGroup[]>(() => {
    const groups: { title: string; pages: NavItem[] }[] = [];
    for (const page of this.module()?.pages ?? []) {
      if (!page.route) continue;
      const title = page.group ?? '';
      const last = groups.at(-1);
      if (last && last.title === title) last.pages.push(page);
      else groups.push({ title, pages: [page] });
    }
    return groups;
  });

  /** The categories as columns of cards, filtered by the search box. */
  protected readonly tileGroups = computed<TileGroup[]>(() => {
    const m = this.module();
    if (!m) return [];
    const terms = this.search().toLowerCase().trim().split(/\s+/).filter(Boolean);
    return this.groups()
      .map((g) => {
        const heading = g.title === 'Report' ? 'Reports' : g.title || m.label;
        const items: MenuCardItem[] = g.pages.map((p) => ({
          label: p.label,
          route: p.route!,
          icon: p.icon,
          description: PAGE_DESCRIPTIONS[p.route!] ?? '',
        }));
        const plan = COLLECTIONS[m.id]?.[g.title] ?? [];
        const fits = plan.reduce((n, t) => n + t[2], 0) === items.length;
        const parts: [string, string, number][] = fits
          ? plan.map((t) => [...t])
          : [[heading, CATEGORY_ICONS[g.title] ?? m.icon, items.length]];
        let from = 0;
        const tiles = parts.map(([title, icon, count]) => {
          const slice = items.slice(from, (from += count));
          const shown = slice.filter((item) =>
            terms.every((t) =>
              `${heading} ${title} ${item.label} ${item.description}`.toLowerCase().includes(t),
            ),
          );
          return { title, icon, items: slice, shown };
        });
        return { heading, tiles: tiles.filter((t) => t.shown.length > 0) };
      })
      .filter((g) => g.tiles.length > 0);
  });

  protected readonly noMatches = computed(
    () => this.search().trim() !== '' && this.tileGroups().length === 0,
  );

  protected onSearch(value: string): void {
    this.search.set(value);
  }

  protected onSearchKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    if (event.key === 'Escape') {
      input.value = '';
      this.search.set('');
    } else if (event.key === 'Enter') {
      const shown = this.tileGroups().flatMap((g) => g.tiles.flatMap((t) => t.shown));
      if (shown.length === 1) this.router.navigateByUrl(shown[0].route);
    }
  }

  /** "/" focuses the menu search (outside text fields). */
  protected onDocumentKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (
      event.key !== '/' ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      target?.closest('input, textarea, select, [contenteditable="true"], .cdk-overlay-container')
    ) {
      return;
    }
    const input = document.getElementById('overview-search');
    if (input) {
      event.preventDefault();
      input.focus();
    }
  }

  // ---- Highlights from the dashboard summary --------------------------------------------------
  private readonly wantsSummary = computed(
    () =>
      ['people', 'organization', 'attendance', 'payroll', 'leave', 'recruitment'].includes(
        this.moduleId(),
      ) && this.permissions.can('dashboard:View'),
  );

  protected readonly summary = rxResource({
    params: () => this.wantsSummary() || undefined,
    // Idle (no request) when the params are undefined.
    stream: () => this.dashboardApi.getSummary(),
  });

  /** The summary, or null while loading, when it failed or when the user may not read it. */
  protected readonly data = computed(() => safeValue(this.summary) ?? null);

  /** Key figures for the side column, by module. */
  protected readonly stats = computed<Stat[]>(() => {
    const s = this.data();
    if (!s) return [];
    switch (this.moduleId()) {
      case 'people':
        return [
          { value: s.headcount.total, label: 'Employees', icon: 'groups', tone: 'blue' },
          { value: s.headcount.active, label: 'Active', icon: 'how_to_reg', tone: 'green' },
          {
            value: s.headcount.probation,
            label: 'On probation',
            icon: 'hourglass_top',
            tone: 'amber',
          },
          {
            value: s.headcount.newThisMonth,
            label: 'Joined in 30 days',
            icon: 'person_add',
            tone: 'violet',
          },
        ];
      case 'organization':
        return [
          { value: s.headcount.total, label: 'Employees', icon: 'groups', tone: 'blue' },
          { value: s.headcount.active, label: 'Active', icon: 'how_to_reg', tone: 'green' },
          {
            value: s.headcount.probation,
            label: 'On probation',
            icon: 'hourglass_top',
            tone: 'amber',
          },
          {
            value: s.departmentDistribution.length,
            label: 'Departments',
            icon: 'lan',
            tone: 'violet',
          },
        ];
      case 'attendance': {
        const a = s.attendanceToday;
        return [
          { value: a.scheduled, label: 'Scheduled today', icon: 'event_available', tone: 'blue' },
          { value: a.present, label: 'Checked in', icon: 'how_to_reg', tone: 'green' },
          { value: a.late, label: 'Late', icon: 'schedule', tone: 'amber' },
          { value: a.absent, label: 'Absent', icon: 'person_off', tone: 'violet' },
        ];
      }
      case 'leave':
        return [
          {
            value: s.attendanceToday.onLeave,
            label: 'On leave today',
            icon: 'beach_access',
            tone: 'blue',
          },
          {
            value: s.pendingLeaveApprovals,
            label: 'Waiting for approval',
            icon: 'pending_actions',
            tone: 'amber',
          },
        ];
      case 'recruitment': {
        const r = s.recruitment;
        return r
          ? [
              { value: r.openJobs, label: 'Open jobs', icon: 'work_outline', tone: 'blue' },
              {
                value: r.openPositions,
                label: 'Positions to fill',
                icon: 'person_search',
                tone: 'amber',
              },
              {
                value: r.activeCandidates,
                label: 'Active candidates',
                icon: 'groups',
                tone: 'green',
              },
              {
                value: r.upcomingInterviews,
                label: 'Upcoming interviews',
                icon: 'event',
                tone: 'violet',
              },
            ]
          : [];
      }
      default:
        return [];
    }
  });

  protected readonly payrollAttention = computed(
    () => this.data()?.attention?.employeesWithoutSalary ?? null,
  );
}
