import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { downloadCanvas, drawChart, splitChildren } from './chart-image';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../organization-lookups';
import {
  REPORTING_VIEWS,
  ReportingView,
  TreeNode,
  TreeNodeKind,
  countLabel,
  defaultOpenKeys,
  flattenTree,
  pruneTree,
  reportingTree,
  treeStats,
} from './reporting-trees';

const GROUP_ICONS: Record<Exclude<TreeNodeKind, 'person'>, string> = {
  company: 'apartment',
  department: 'corporate_fare',
  section: 'account_tree',
  grade: 'military_tech',
  position: 'badge',
};

/**
 * The organization as a tree (read-only): by employee (each employee's manager), by department
 * (company → department → section → people) or by position (job grade → position → people).
 */
@Component({
  selector: 'app-reporting-structure',
  imports: [
    NgTemplateOutlet,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatProgressBarModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
    AvatarComponent,
    EmptyStateComponent,
  ],
  templateUrl: './reporting-structure.component.html',
  styleUrl: './reporting-structure.component.scss',
})
export class ReportingStructureComponent {
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly notify = inject(UiNotificationService);
  /** The trees need every employee: without employees:View nothing is loaded. */
  protected readonly canSeeEmployees = computed(() => this.permissions.can('employees:View'));
  protected readonly data = rxResource({
    params: () => (this.canSeeEmployees() ? true : undefined),
    stream: () => this.lookupService.load(),
  });
  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  protected readonly views = REPORTING_VIEWS;
  protected readonly view = signal<ReportingView>('employee');
  /** Chart: boxes joined by lines, top down. List: an indented tree. */
  protected readonly layout = signal<'chart' | 'list'>('chart');
  /** Chart zoom, 0.4 to 1.4. */
  protected readonly zoom = signal(1);
  protected readonly viewIcon = computed(
    () => REPORTING_VIEWS.find((v) => v.value === this.view())?.icon ?? 'account_tree',
  );
  protected readonly search = signal('');
  /** The open nodes per view; null until the user expands or collapses one. */
  private readonly expanded = signal<Partial<Record<ReportingView, ReadonlySet<string>>>>({});

  /** The complete tree of the current employees in the chosen view. */
  protected readonly roots = computed<TreeNode[]>(() => {
    const l = safeValue(this.data);
    return l ? reportingTree(this.view(), l) : [];
  });

  protected readonly term = computed(() => this.search().trim().toLowerCase());
  protected readonly visibleRoots = computed(() => {
    const term = this.term();
    return term ? pruneTree(this.roots(), term) : this.roots();
  });

  protected readonly stats = computed(() => treeStats(this.view(), this.roots()));

  protected readonly searchLabel = computed(() =>
    this.view() === 'employee'
      ? 'Name, code, position or department'
      : this.view() === 'department'
        ? 'Name, code, department or section'
        : 'Name, code, position or job grade',
  );

  private readonly flowScroll = viewChild<ElementRef<HTMLElement>>('flowScroll');
  private readonly chartCard = viewChild<ElementRef<HTMLElement>>('chartCard');
  /** The chart card fills the screen (browser full screen). */
  protected readonly fullscreen = signal(false);
  /** The view and layout last centred, so expanding a box does not move the chart. */
  private centred = '';

  constructor() {
    const onFullscreen = () =>
      this.fullscreen.set(
        !!document.fullscreenElement &&
          document.fullscreenElement === this.chartCard()?.nativeElement,
      );
    document.addEventListener('fullscreenchange', onFullscreen);
    inject(DestroyRef).onDestroy(() =>
      document.removeEventListener('fullscreenchange', onFullscreen),
    );

    // Centre the chart (its top box) when it first shows and when the view changes.
    afterRenderEffect(() => {
      const el = this.flowScroll()?.nativeElement;
      const key = `${this.view()}:${this.layout()}:${this.visibleRoots().length}`;
      if (!el || key === this.centred) return;
      this.centred = key;
      // The first top box has the most people below it.
      const first = el.querySelector<HTMLElement>('.flow > li > .box-wrap');
      if (!first) return;
      const box = first.getBoundingClientRect();
      const view = el.getBoundingClientRect();
      el.scrollLeft += box.left + box.width / 2 - (view.left + view.width / 2);
    });
  }

  private readonly openKeys = computed(
    () => this.expanded()[this.view()] ?? defaultOpenKeys(this.view(), this.roots()),
  );

  protected setView(view: ReportingView): void {
    this.view.set(view);
  }

  /** Zooms the chart so its whole width shows (never above actual size). */
  protected fit(): void {
    const el = this.flowScroll()?.nativeElement;
    const flow = el?.querySelector<HTMLElement>('.flow');
    if (!el || !flow) return;
    const natural = flow.scrollWidth; // the layout width at actual size: zoom scales it
    const width = natural / this.zoom();
    if (width > 0) {
      this.zoom.set(Math.min(1, Math.max(0.4, Math.floor((el.clientWidth / width) * 10) / 10)));
    }
  }

  protected toggleFullscreen(): void {
    const card = this.chartCard()?.nativeElement;
    if (!card) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void card.requestFullscreen?.();
  }

  protected zoomBy(step: number): void {
    this.zoom.update((z) => Math.min(1.4, Math.max(0.4, Math.round((z + step) * 10) / 10)));
  }

  /**
   * The children of a chart box: the ones with people below them side by side, and the others
   * (people without reports) in one column when there are more than two, so the chart stays narrow.
   */
  protected chartChildren(node: TreeNode): { branches: TreeNode[]; column: TreeNode[] } {
    return splitChildren(node.children);
  }

  /** Saves the chart as it is open (and filtered) as a PNG. */
  protected exportImage(): void {
    const view = REPORTING_VIEWS.find((v) => v.value === this.view())?.label ?? '';
    const canvas = drawChart(
      this.visibleRoots(),
      (n) => this.isOpen(n),
      `Reporting structure · ${view}`,
    );
    if (!canvas) {
      this.notify.error('This browser cannot draw the image.');
      return;
    }
    downloadCanvas(
      canvas,
      `reporting-structure-${this.view()}-${new Date().toISOString().slice(0, 10)}.png`,
    );
    this.notify.success('The chart image is saved.');
  }

  protected countLabel(node: TreeNode): string {
    return countLabel(node);
  }

  protected groupIcon(node: TreeNode): string {
    return node.kind === 'person' ? 'person' : GROUP_ICONS[node.kind];
  }

  protected isOpen(node: TreeNode): boolean {
    return !!this.term() || this.openKeys().has(node.key); // searching reveals matches
  }

  protected toggle(node: TreeNode): void {
    const next = new Set(this.openKeys());
    if (next.has(node.key)) next.delete(node.key);
    else next.add(node.key);
    this.setOpen(next);
  }

  protected expandAll(): void {
    this.setOpen(
      new Set(
        flattenTree(this.roots())
          .filter((n) => n.children.length)
          .map((n) => n.key),
      ),
    );
  }

  protected collapseAll(): void {
    this.setOpen(new Set());
  }

  private setOpen(keys: ReadonlySet<string>): void {
    const view = this.view();
    this.expanded.update((current) => ({ ...current, [view]: keys }));
  }
}
