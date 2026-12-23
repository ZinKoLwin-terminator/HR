import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { PagedResult, PageRequest } from '../../../core/models/common.models';
import { RatingBand, Scorecard, ScorecardFilter } from '../../../core/models/kpi.models';
import {
  EvaluationPeriodDataService,
  RatingBandDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { FilterConfig } from '../../../shared/components/crud/crud.models';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import {
  configChips,
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';
import { labelTone, longDate, statusMeta } from '../assignments/assignment-view';
import { todayIso } from '../my-kpis/my-kpis-view';
import { toneColor, toneInk } from '../rating-bands/rating-band-view';
import { textOptions } from '../shared/kpi-options';
import { LateChipComponent } from '../shared/late-chip.component';
import { rowIsLate } from '../shared/period-due-dates';
import { ScoreScaleComponent } from '../shared/score-scale.component';
import { REVIEW_QUEUE_STATUSES } from '../shared/scorecard-rules';
import { queueSummary, waitText } from './review-view';

export type ReviewTab = 'waiting' | 'reviewed';

/** The table's column headers, in order (the action column has no visible header). */
export const REVIEW_QUEUE_HEADERS = ['Employee', 'Period', 'Status', 'Submitted', 'Score so far'];

/** The row button: Continue a review already started, Review one that waits, View a decided one. */
export function reviewRowAction(tab: ReviewTab, row: Pick<Scorecard, 'status'>): string {
  if (tab === 'reviewed') return 'View';
  return row.status === 'Under Review' ? 'Continue' : 'Review';
}

/**
 * The reviewer's list, in two views (a switch in the toolbar; their counts beside the title). "Waiting for me": the scorecards waiting for the signed-in
 * reviewer (the manager stage of those naming them reviewer, HR sees every one; for HR also the
 * Approved ones waiting for the final review, except those they approved), oldest submission
 * first as the server answers. "Reviewed": the ones they decided on, latest decision first. Never
 * the viewer's own. Search by employee; filter by period and department (and status while waiting).
 */
@Component({
  selector: 'app-review-queue',
  host: { class: 'list-page' },
  imports: [
    AvatarComponent,
    DecimalPipe,
    EmptyStateComponent,
    ErrorBannerComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    FilterChipsComponent,
    LateChipComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    RouterLink,
    ScoreScaleComponent,
    SearchFieldComponent,
  ],
  templateUrl: './review-queue.component.html',
  styleUrl: './review-queue.component.scss',
})
export class ReviewQueueComponent {
  private readonly scorecards = inject(ScorecardDataService);
  private readonly periodsApi = inject(EvaluationPeriodDataService);
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly permissions = inject(PermissionService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly appConfig = inject(APP_CONFIG);

  protected readonly headers = REVIEW_QUEUE_HEADERS;
  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly today = todayIso();
  protected readonly tab = signal<ReviewTab>('waiting');

  protected readonly query = new ListQuery<ScorecardFilter>({
    pageSize: this.appConfig.defaultPageSize,
  });

  /** Both tabs load, so each shows its count; only the open tab pages. */
  private readonly waitingRequest = computed<PageRequest<ScorecardFilter>>(() =>
    this.tab() === 'waiting' ? this.query.request() : this.firstPage(true),
  );
  private readonly reviewedRequest = computed<PageRequest<ScorecardFilter>>(() =>
    this.tab() === 'reviewed' ? this.withoutStatus(this.query.request()) : this.firstPage(false),
  );

  protected readonly waiting = rxResource({
    params: () => this.waitingRequest(),
    stream: ({ params }) => this.scorecards.pendingReviews(params),
  });
  protected readonly reviewed = rxResource({
    params: () => this.reviewedRequest(),
    stream: ({ params }) => this.scorecards.reviewedScorecards(params),
  });

  /** Keeps the last page of each tab while the next one loads, so the table does not blank. */
  private readonly waitingResult = linkedSignal<
    PagedResult<Scorecard> | undefined,
    PagedResult<Scorecard> | undefined
  >({
    source: () => safeValue(this.waiting),
    computation: (value, previous) => value ?? previous?.value,
  });
  private readonly reviewedResult = linkedSignal<
    PagedResult<Scorecard> | undefined,
    PagedResult<Scorecard> | undefined
  >({
    source: () => safeValue(this.reviewed),
    computation: (value, previous) => value ?? previous?.value,
  });

  protected readonly page = computed(() =>
    this.tab() === 'waiting' ? this.waiting : this.reviewed,
  );
  protected readonly result = computed(() =>
    this.tab() === 'waiting' ? this.waitingResult() : this.reviewedResult(),
  );
  protected readonly rows = computed(() => this.result()?.items ?? []);
  protected readonly waitingCount = computed(() => this.waitingResult()?.total ?? null);
  protected readonly reviewedCount = computed(() => this.reviewedResult()?.total ?? null);
  protected readonly loading = computed(() => this.page().isLoading());
  protected readonly refreshing = computed(
    () => this.waiting.isLoading() || this.reviewed.isLoading(),
  );
  protected readonly errorText = computed(() => {
    const error = this.page().error();
    return error ? errorMessage(error) : '';
  });
  /** Counts beside the title: each view's total. */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => [
    {
      label: 'Waiting for me',
      value: this.waitingCount(),
      tone: (this.waitingCount() ?? 0) > 0 ? 'warning' : 'neutral',
    },
    { label: 'Reviewed', value: this.reviewedCount(), tone: 'success' },
  ]);
  protected readonly summary = computed(() =>
    this.tab() === 'waiting' ? queueSummary(this.waitingResult()?.items ?? [], this.today) : '',
  );
  protected readonly searching = computed(
    () => this.query.search().trim() !== '' || this.query.activeFilterCount() > 0,
  );

  /** The rating bands, when this role can read them (for the band colours and the scale). */
  private readonly bandsResource = rxResource({
    params: () => (this.permissions.can('kpi-setup:View') ? true : undefined),
    stream: () => this.bandsApi.getAll().pipe(catchError(() => of([] as RatingBand[]))),
  });
  protected readonly bands = computed(() => safeValue(this.bandsResource) ?? []);

  /**
   * The period picker needs no setup permission; departments come from the organization lookup
   * (any signed-in user). A reviewer whose period list fails still gets the list, without that
   * filter's options.
   */
  private readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        periods: this.periodsApi.options().pipe(catchError(() => of([]))),
        departments: this.lookupService.organization().pipe(map((o) => o.departments)),
      }),
  });

  protected readonly filters = computed<FilterConfig[]>(() => {
    const l = safeValue(this.lookups);
    const list: FilterConfig[] = [
      { key: 'periodId', label: 'Period', options: options(l?.periods ?? [], (p) => p.name) },
      {
        key: 'departmentId',
        label: 'Department',
        options: options(l?.departments ?? [], (d) => d.name),
      },
    ];
    if (this.tab() === 'waiting') {
      list.push({ key: 'status', label: 'Status', options: textOptions(REVIEW_QUEUE_STATUSES) });
    }
    return list;
  });

  protected readonly meta = statusMeta;
  protected readonly wait = waitText;
  protected readonly date = longDate;
  protected readonly action = reviewRowAction;

  /** Page 0 of the tab that is not open: only its total is shown. */
  private firstPage(withStatus: boolean): PageRequest<ScorecardFilter> {
    const request = { ...this.query.request(), pageIndex: 0 };
    return withStatus ? request : this.withoutStatus(request);
  }

  /** The status filter only applies to the waiting tab. */
  private withoutStatus(request: PageRequest<ScorecardFilter>): PageRequest<ScorecardFilter> {
    if (!request.filters || !('status' in request.filters)) return request;
    const rest = { ...request.filters };
    delete rest.status;
    return { ...request, filters: rest };
  }

  protected chooseTab(tab: ReviewTab): void {
    if (this.tab() === tab) return;
    this.tab.set(tab);
    this.query.pageIndex.set(0);
  }

  protected reload(): void {
    this.page().reload();
  }

  /** The Refresh button: reads both queues again (each shows its count), keeping tab and filters. */
  protected refreshData(): void {
    this.waiting.reload();
    this.reviewed.reload();
  }

  /** Chips for the applied search and filters (not the edits open in the filter drawer). */
  protected readonly filterChips = computed<FilterChip[]>(() => {
    const request = this.query.request();
    const search: FilterChip[] = request.search
      ? [{ key: 'search', name: 'Search', label: request.search }]
      : [];
    return [...search, ...configChips(request.filters, this.filters())];
  });

  protected removeChip(key: string): void {
    if (key === 'search') this.query.setSearch('');
    else this.setFilter(key, null);
  }

  protected filterValue(key: string): unknown {
    return (this.query.filters() as Record<string, unknown>)[key] ?? null;
  }

  protected setFilter(key: string, value: unknown): void {
    this.query.setFilter(key as keyof ScorecardFilter, value as never);
  }

  protected isLate(row: Scorecard): boolean {
    return rowIsLate(row);
  }

  protected bandStyle(label: string | null): Record<string, string> | null {
    const tone = labelTone(label, this.bands());
    return tone ? { 'background-color': toneColor(tone), color: toneInk(tone) } : null;
  }

  protected openLabel(row: Scorecard): string {
    return `${this.action(this.tab(), row)} the scorecard of ${row.employeeName} (${row.employeeCode}) for ${row.periodName}`;
  }
}
