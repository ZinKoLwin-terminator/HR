import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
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
import { CellTemplateDirective } from '../../../shared/components/data-table/cell-template.directive';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { labelTone, longDate, periodRange, statusMeta } from '../assignments/assignment-view';
import { toneColor, toneInk } from '../rating-bands/rating-band-view';
import { LateChipComponent } from '../shared/late-chip.component';
import { rowIsLate } from '../shared/period-due-dates';
import { overallText } from '../shared/scorecard-rules';
import { injectScorecardViewer } from '../shared/scorecard-viewer';
import {
  canContinue,
  currentScorecard,
  dueText,
  numberOrNull,
  scoreHistory,
  todayIso,
} from './my-kpis-view';

/** The columns of My KPIs. The server's order (newest period first) is kept: nothing sorts here. */
export const MY_KPI_COLUMNS: TableColumn<Scorecard>[] = [
  { key: 'periodName', header: 'Period', nowrap: true },
  { key: 'status', header: 'Status', type: 'status' },
  { key: 'itemCount', header: 'KPIs', type: 'number', align: 'end', hideBelow: 'sm' },
  { key: 'overallScore', header: 'Overall score', value: overallText },
  { key: 'submittedOn', header: 'Submitted', nowrap: true, hideBelow: 'sm' },
  { key: 'open', header: '', align: 'end', width: '1%', hideBelow: 'sm' },
];

/** The most scorecards the "Now" card and the score chart read (a few periods a year). */
const HISTORY_SIZE = 100;

/**
 * The signed-in employee's KPIs. A "Now" card for the scorecard still in progress (results
 * entered so far, due date, reviewer, and the way back in), a chart of the overall scores of the
 * finalized periods in their rating band's colour, and every scorecard after Planning, newest
 * period first, each with Continue (while results can be entered) or View. An account without a
 * linked employee has no scorecards and is told so.
 */
@Component({
  selector: 'app-my-kpis',
  host: { class: 'list-page' },
  imports: [
    CellTemplateDirective,
    DataTableComponent,
    DecimalPipe,
    EmptyStateComponent,
    ErrorBannerComponent,
    LateChipComponent,
    ListSummaryComponent,
    MatButtonModule,
    MatIconModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    RouterLink,
  ],
  templateUrl: './my-kpis.component.html',
  styleUrl: './my-kpis.component.scss',
})
export class MyKpisComponent {
  private readonly scorecards = inject(ScorecardDataService);
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly periodsApi = inject(EvaluationPeriodDataService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly appConfig = inject(APP_CONFIG);
  private readonly viewer = injectScorecardViewer();

  protected readonly columns = MY_KPI_COLUMNS;
  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly rowLabel = (row: Scorecard) => `My scorecard ${row.periodName}`;
  /** Without a linked employee there is nothing to ask for. */
  protected readonly linked = computed(() => this.viewer().employeeId !== null);

  protected readonly query = new ListQuery<ScorecardFilter>({
    pageSize: this.appConfig.defaultPageSize,
  });

  protected readonly page = rxResource({
    params: () => (this.linked() ? this.query.request() : undefined),
    stream: ({ params }) => this.scorecards.myScorecards(params as PageRequest<ScorecardFilter>),
  });
  /** Keeps the last page while the next one loads, so the table does not blank. */
  protected readonly result = linkedSignal<
    PagedResult<Scorecard> | undefined,
    PagedResult<Scorecard> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  /** Every scorecard (first page of a large size), for the "Now" card and the score chart. */
  private readonly all = rxResource({
    params: () => (this.linked() ? true : undefined),
    stream: () =>
      this.scorecards
        .myScorecards({ pageIndex: 0, pageSize: HISTORY_SIZE })
        .pipe(catchError(() => of(null))),
  });
  private readonly rows = computed(() => safeValue(this.all)?.items ?? []);
  protected readonly loaded = computed(() => safeValue(this.all) !== undefined);

  /** The scorecard in progress, and (while results can be entered) its detail for the count. */
  protected readonly current = computed(() => currentScorecard(this.rows()));
  private readonly currentDetail = rxResource({
    params: () => {
      const row = this.current();
      return row && canContinue(row) ? row.id : undefined;
    },
    stream: ({ params }) => this.scorecards.getById(params).pipe(catchError(() => of(null))),
  });
  /** Results entered of the current scorecard, one flag per KPI; null while unknown. */
  protected readonly entered = computed(() => {
    const detail = safeValue(this.currentDetail);
    if (!detail || detail.id !== this.current()?.id) return null;
    return detail.items.map((i) => numberOrNull(i.actualValue) !== null);
  });
  protected readonly enteredCount = computed(() => this.entered()?.filter(Boolean).length ?? 0);
  protected readonly refreshing = computed(
    () => this.page.isLoading() || this.all.isLoading() || this.currentDetail.isLoading(),
  );

  /** The finalized scores, oldest first, and the height of the chart's scale. */
  protected readonly history = computed(() => scoreHistory(this.rows()));
  /** Counts beside the title: every scorecard, and the finalized ones. */
  protected readonly summary = computed<ListSummaryItem[]>(() => [
    { label: 'Total scorecards', value: this.result()?.total ?? null, tone: 'primary' },
    {
      label: 'Finalized',
      value: this.loaded() ? this.history().length : null,
      tone: 'success',
    },
  ]);
  protected readonly chartTop = computed(() => {
    const top = Math.max(100, ...this.history().map((r) => r.overallScore ?? 0));
    return Math.ceil(top / 20) * 20;
  });

  /** The rating bands, when this role can read them (for the colours). */
  private readonly bands = rxResource({
    params: () => (this.linked() && this.permissions.can('kpi-setup:View') ? true : undefined),
    stream: () => this.bandsApi.getAll().pipe(catchError(() => of([] as RatingBand[]))),
  });

  /** Period dates by id, for the line under each period (none when they cannot be read). */
  private readonly periods = rxResource({
    params: () => (this.linked() ? true : undefined),
    stream: () => this.periodsApi.options().pipe(catchError(() => of([]))),
  });
  private readonly ranges = computed(
    () => new Map((safeValue(this.periods) ?? []).map((p) => [p.id, periodRange(p)])),
  );

  protected readonly today = todayIso();
  protected readonly long = longDate;
  protected readonly meta = statusMeta;
  protected readonly due = dueText;
  protected readonly continues = canContinue;

  protected bandStyle(label: string | null): Record<string, string> | null {
    const tone = labelTone(label, safeValue(this.bands) ?? []);
    return tone ? { 'background-color': toneColor(tone), color: toneInk(tone) } : null;
  }

  protected barColor(label: string | null): string | null {
    const tone = labelTone(label, safeValue(this.bands) ?? []);
    return tone ? toneColor(tone) : null;
  }

  /** "Kyu Kyu’s 2026 Q4 scorecard": the whole name (a Myanmar name has no first name). */
  protected titleOf(row: Scorecard): string {
    const name = row.employeeName ? `${row.employeeName}’s` : 'Your';
    return `${name} ${row.periodName} scorecard`;
  }

  protected rangeOf(row: Scorecard): string | null {
    return this.ranges().get(row.periodId) ?? null;
  }

  /** "Q3" from "2026 Q3": the chart's short label. */
  protected shortPeriod(name: string): string {
    const parts = name.trim().split(/\s+/);
    return parts.length > 1 && /^\d{4}$/.test(parts[0]) ? parts.slice(1).join(' ') : name;
  }

  /** Days until the due date, as "51 days left", or null. */
  protected daysLeftText(due: string | null): string | null {
    if (!due) return null;
    const text = dueText(due, this.today);
    return text.replace(/ · (\d+) days?$/, (_m, n) => ` · ${n} day${n === '1' ? '' : 's'} left`);
  }

  protected isLate(row: Scorecard): boolean {
    return rowIsLate(row);
  }

  protected open(row: Scorecard): void {
    void this.router.navigate(['/performance/my-kpis', row.id]);
  }

  /** The Refresh button: reads the list, the "Now" card and the score chart again, keeping the page. */
  protected refreshData(): void {
    this.page.reload();
    this.all.reload();
    this.currentDetail.reload();
  }
}
