import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import {
  EvaluationPeriod,
  RatingBand,
  Scorecard,
  ScorecardStatus,
} from '../../../core/models/kpi.models';
import {
  EvaluationPeriodDataService,
  RatingBandDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import {
  ListPagerComponent,
  pageSlice,
} from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { PrintHeaderComponent } from '../../../shared/components/print/print-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { toneColor, toneInk } from '../rating-bands/rating-band-view';
import { AssignKpisDialogComponent, AssignOutcome } from './assign-kpis-dialog.component';
import {
  byWorkflow,
  defaultPeriod,
  labelTone,
  matchesSearch,
  nextStep,
  periodRange,
  periodTabs,
  rowAction,
  scorePlaceholder,
  statusCards,
  statusMeta,
  weightBar,
  weightIsOff,
} from './assignment-view';

/** The API's largest page: a period's scorecards are read page by page. */
const SCORECARD_PAGE = 200;
/** Rows per page at first. */
const PAGE_SIZE = 10;
/** The statuses counted as "With reviewers" in the summary: submitted and not yet decided. */
const IN_REVIEW: readonly ScorecardStatus[] = [
  'Submitted',
  'Resubmitted',
  'Under Review',
  'Approved',
];

/**
 * HR planning screen. One period at a time (the Active one first): its scorecards counted per
 * status (the summary beside the title; the Filter drawer narrows by status and department), then
 * one row per scorecard with the KPI weight, the score in
 * its rating band's colour and the next step. Assign KPIs opens the one assign dialog (a person or
 * a whole department). The rows are scoped by the server; the buttons follow the `kpi-setup`
 * permissions (UX only: the server enforces them).
 */
@Component({
  selector: 'app-assignment-list',
  host: { class: 'list-page' },
  imports: [
    AvatarComponent,
    DecimalPipe,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
    PageHeaderComponent,
    PrintHeaderComponent,
    RefreshButtonComponent,
    RouterLink,
    SearchFieldComponent,
  ],
  templateUrl: './assignment-list.component.html',
  styleUrl: './assignment-list.component.scss',
})
export class AssignmentListComponent {
  private readonly scorecards = inject(ScorecardDataService);
  private readonly periodsApi = inject(EvaluationPeriodDataService);
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly printer = inject(PrintService);

  /** UX only: assigning needs `kpi-setup:Create`. */
  protected readonly canCreate = computed(() => this.permissions.can('kpi-setup:Create'));

  protected readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        periods: this.periodsApi.getAll(),
        // Without the bands the scores show without their colour.
        bands: this.bandsApi.getAll().pipe(catchError(() => of([] as RatingBand[]))),
      }),
  });
  protected readonly tabs = computed(() => periodTabs(safeValue(this.lookups)?.periods ?? []));
  private readonly bands = computed(() => safeValue(this.lookups)?.bands ?? []);

  /** The chosen period: the Active one until the user picks another. */
  protected readonly periodId = linkedSignal<EvaluationPeriod[], number | null>({
    source: () => this.tabs(),
    computation: (tabs, previous) =>
      previous?.value != null && tabs.some((p) => p.id === previous.value)
        ? previous.value
        : (defaultPeriod(tabs)?.id ?? null),
  });
  protected readonly period = computed(
    () => this.tabs().find((p) => p.id === this.periodId()) ?? null,
  );

  protected readonly status = signal<ScorecardStatus | null>(null);
  protected readonly departmentId = signal<number | null>(null);
  protected readonly search = signal('');
  protected readonly pageSize = signal(PAGE_SIZE);
  /** Back to the first page whenever the period or a filter changes. */
  protected readonly pageIndex = linkedSignal<unknown, number>({
    source: () => [this.periodId(), this.status(), this.departmentId(), this.search()],
    computation: () => 0,
  });

  /** Every scorecard of the chosen period that the user may see. */
  protected readonly data = rxResource({
    params: () => this.periodId() ?? undefined,
    stream: ({ params }) => this.periodScorecards(params),
  });
  /** Keeps the last answer while the next one loads, so the page does not blank. */
  protected readonly rows = linkedSignal<Scorecard[] | undefined, Scorecard[] | undefined>({
    source: () => safeValue(this.data),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly loaded = computed(() => this.rows() !== undefined);
  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  protected readonly cards = computed(() => statusCards(this.rows() ?? []));
  protected readonly departments = computed(() => {
    const names = new Map<number, string>();
    for (const r of this.rows() ?? []) names.set(r.departmentId, r.departmentName);
    return [...names]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly filtered = computed(() =>
    (this.rows() ?? [])
      .filter(
        (r) =>
          (this.status() === null || r.status === this.status()) &&
          (this.departmentId() === null || r.departmentId === this.departmentId()) &&
          matchesSearch(r, this.search()),
      )
      .sort(byWorkflow),
  );
  protected readonly paged = computed(() =>
    this.printer.printingAll()
      ? this.filtered()
      : pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title, over the period's scorecards. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const rows = this.rows();
    const count = (statuses: readonly ScorecardStatus[]) =>
      rows ? rows.filter((r) => statuses.includes(r.status)).length : null;
    return [
      { label: 'Total scorecards', value: rows?.length ?? null, tone: 'primary' },
      { label: 'Planning', value: count(['Planning']), tone: 'info', hint: 'HR sets KPIs' },
      {
        label: 'With reviewers',
        value: count(IN_REVIEW),
        tone: 'warning',
        hint: 'Submitted, under review or waiting for the HR final review',
      },
      { label: 'Finalized', value: count(['Finalized']), tone: 'success' },
    ];
  });

  /** Filters in the Filter drawer that are applied (the period stays in the toolbar). */
  protected readonly filterCount = computed(
    () => (this.status() !== null ? 1 : 0) + (this.departmentId() !== null ? 1 : 0),
  );
  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const status = this.status();
    if (status) chips.push({ key: 'status', name: 'Status', label: statusMeta(status).label });
    const department = this.departments().find((d) => d.id === this.departmentId());
    if (department) chips.push({ key: 'department', name: 'Department', label: department.name });
    return chips;
  });

  protected readonly tableTitle = computed(() => {
    const status = this.status();
    const label = status ? statusMeta(status).label : 'All scorecards';
    return `${label} · ${this.period()?.name ?? ''}`;
  });
  protected readonly periodLine = computed(() => {
    const p = this.period();
    if (!p) return '';
    const due = p.submissionDueDate ? ` · results due ${this.longDue(p.submissionDueDate)}` : '';
    return `${periodRange(p)}${due}`;
  });
  protected readonly printSubtitle = computed(() =>
    [this.period()?.name, this.status() ? statusMeta(this.status()!).label : null]
      .filter(Boolean)
      .join(' · '),
  );

  protected readonly meta = statusMeta;
  protected readonly next = nextStep;
  protected readonly action = rowAction;
  protected readonly placeholder = scorePlaceholder;
  protected readonly isOff = weightIsOff;
  protected readonly bar = weightBar;

  protected bandStyle(label: string | null): Record<string, string> | null {
    const tone = labelTone(label, this.bands());
    return tone ? { 'background-color': toneColor(tone), color: toneInk(tone) } : null;
  }

  private longDue(iso: string): string {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`));
  }

  protected choosePeriod(id: number): void {
    this.periodId.set(id);
    this.status.set(null);
    this.departmentId.set(null);
  }

  protected chooseStatus(status: ScorecardStatus | null): void {
    this.status.set(status);
  }

  protected setDepartment(id: number | null): void {
    this.departmentId.set(id);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
  }

  protected removeChip(key: string): void {
    if (key === 'status') this.chooseStatus(null);
    if (key === 'department') this.setDepartment(null);
  }

  protected clearFilters(): void {
    this.chooseStatus(null);
    this.setDepartment(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected print(): void {
    this.printer.printAllRows();
  }

  protected openAssign(): void {
    this.dialog
      .open<AssignKpisDialogComponent, { periodId: number | null }, AssignOutcome>(
        AssignKpisDialogComponent,
        {
          data: { periodId: this.periodId() },
          width: '1080px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'dialog',
        },
      )
      .afterClosed()
      .subscribe((outcome) => {
        if (outcome) {
          this.toast.success(outcome.message);
          if (outcome.periodId !== this.periodId()) this.choosePeriod(outcome.periodId);
        }
        // Whatever the outcome, the list may have changed.
        this.data.reload();
      });
  }

  /** Every scorecard of a period, page by page. */
  private periodScorecards(periodId: number): Observable<Scorecard[]> {
    const page = (pageIndex: number) =>
      this.scorecards.query({ pageIndex, pageSize: SCORECARD_PAGE, filters: { periodId } });
    return page(0).pipe(
      switchMap((first) => {
        const pages = Math.ceil(first.total / SCORECARD_PAGE);
        if (pages <= 1) return of(first.items);
        return forkJoin(Array.from({ length: pages - 1 }, (_, i) => page(i + 1))).pipe(
          map((rest) => [first.items, ...rest.map((r) => r.items)].flat()),
        );
      }),
    );
  }
}
