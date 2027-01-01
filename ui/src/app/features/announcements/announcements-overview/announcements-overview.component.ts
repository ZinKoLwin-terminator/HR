import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { AnnouncementListItem, AnnouncementState } from '../../../core/models/announcement.models';
import { AnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  ANNOUNCEMENT_PRIORITY_TONES,
  ANNOUNCEMENT_STATE_TONES,
} from '../../../core/utilities/announcements';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { ModuleGuideComponent } from '../../module-overview/module-guide.component';
import { ModuleGuidePanelComponent } from '../../module-overview/module-guide-panel.component';
import { MODULE_GUIDES } from '../../module-overview/module-guides';

/** Rows shown in each panel. */
const PANEL_SIZE = 5;

interface Panel {
  readonly key: string;
  readonly title: string;
  readonly icon: string;
  readonly state: AnnouncementState;
  readonly empty: string;
}

const PANELS: readonly Panel[] = [
  {
    key: 'published',
    title: 'Recently published',
    icon: 'campaign',
    state: 'Published',
    empty: 'Nothing has been published yet.',
  },
  {
    key: 'scheduled',
    title: 'Coming up',
    icon: 'event',
    state: 'Scheduled',
    empty: 'No announcement is scheduled.',
  },
  {
    key: 'drafts',
    title: 'Drafts',
    icon: 'edit_note',
    state: 'Draft',
    empty: 'No drafts waiting.',
  },
];

interface Stat {
  readonly value: number | null;
  readonly label: string;
  readonly tone: 'blue' | 'green' | 'amber' | 'violet';
}

interface PanelData {
  readonly panel: Panel;
  readonly total: number;
  readonly rows: readonly AnnouncementListItem[];
}

/**
 * The page the Announcements module opens on: how many announcements are out, coming up or still
 * drafts, the latest of each, and the way to write a new one.
 */
@Component({
  selector: 'app-announcements-overview',
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    MatIconModule,
    StatusBadgeComponent,
    ModuleGuideComponent,
    ModuleGuidePanelComponent,
  ],
  templateUrl: './announcements-overview.component.html',
  styleUrl: './announcements-overview.component.scss',
})
export class AnnouncementsOverviewComponent {
  private readonly api = inject(AnnouncementDataService);
  private readonly permissions = inject(PermissionService);

  protected readonly stateTones = ANNOUNCEMENT_STATE_TONES;
  protected readonly priorityTones = ANNOUNCEMENT_PRIORITY_TONES;

  protected readonly canCreate = computed(() => this.permissions.can('announcements:Create'));

  /** The total of every announcement, then the newest few of each panel's state. */
  protected readonly load = rxResource({
    stream: () =>
      forkJoin({
        all: this.api
          .query({
            pageIndex: 0,
            pageSize: 1,
            search: '',
            filters: { state: null, category: null },
          })
          .pipe(map((r) => r.total)),
        panels: forkJoin(
          PANELS.map((panel) =>
            this.api
              .query({
                pageIndex: 0,
                pageSize: PANEL_SIZE,
                search: '',
                filters: { state: panel.state, category: null },
              })
              .pipe(map((r): PanelData => ({ panel, total: r.total, rows: r.items }))),
          ),
        ),
      }).pipe(catchError(() => of(null))),
  });

  private readonly data = computed(() => safeValue(this.load) ?? null);

  protected readonly panels = computed<PanelData[]>(
    () => this.data()?.panels ?? PANELS.map((panel) => ({ panel, total: 0, rows: [] })),
  );

  /** True once the figures arrived (until then the panels show nothing instead of "empty"). */
  protected readonly ready = computed(() => this.data() !== null);

  protected readonly failed = computed(() => !this.load.isLoading() && this.data() === null);

  protected readonly stats = computed<Stat[]>(() => {
    const d = this.data();
    const total = (key: string) => d?.panels.find((p) => p.panel.key === key)?.total ?? null;
    return [
      { value: d?.all ?? null, label: 'All announcements', tone: 'blue' },
      { value: total('published'), label: 'Published', tone: 'green' },
      { value: total('scheduled'), label: 'Scheduled', tone: 'amber' },
      { value: total('drafts'), label: 'Drafts', tone: 'violet' },
    ];
  });

  /** Frequent tasks, the main one first. */
  protected readonly quickActions = computed(() => [
    ...(this.canCreate()
      ? [
          {
            label: 'New announcement',
            route: '/announcements/new',
            icon: 'add',
            hint: 'Write one and tell everybody, or a group.',
            main: true,
          },
        ]
      : []),
    {
      label: 'All announcements',
      route: '/announcements',
      icon: 'list_alt',
      hint: 'Search, filter and see who has read each one.',
      main: !this.canCreate(),
    },
  ]);

  protected readonly guide = MODULE_GUIDES['announcements'];
  protected readonly guideOpen = signal(false);
  protected readonly guideSteps = this.guide.sections.reduce((n, sec) => n + sec.steps.length, 0);
  /** Pages the user may open, for the guide's links. */
  protected readonly guideRoutes = computed(
    () => new Set(['/announcements', ...(this.canCreate() ? ['/announcements/new'] : [])]),
  );

  protected reload(): void {
    this.load.reload();
  }
}
