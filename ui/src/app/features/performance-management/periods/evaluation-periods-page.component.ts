import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Observable, catchError, filter, forkJoin, map, of, switchMap } from 'rxjs';
import {
  EVALUATION_PERIOD_STATUSES,
  EvaluationPeriod,
  EvaluationPeriodStatus,
  KPI_FREQUENCIES,
  Scorecard,
} from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  EvaluationPeriodDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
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
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { todayIso } from '../../../shared/utilities/date.util';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  EvaluationPeriodDetailsData,
  EvaluationPeriodDetailsDialogComponent,
  EvaluationPeriodDetailsResult,
} from './evaluation-period-details-dialog.component';
import {
  EvaluationPeriodFormData,
  EvaluationPeriodFormDialogComponent,
  EvaluationPeriodFormResult,
} from './evaluation-period-form-dialog.component';
import {
  PeriodCommand,
  ScorecardFunnel,
  EMPTY_FUNNEL,
  barGeometry,
  canDeletePeriod,
  canEditPeriod,
  dateRange,
  longDate,
  nextCommand,
  periodProgress,
  relativeText,
  scorecardFunnels,
  scorecardSummary,
  timelineWindow,
  todayOffset,
} from './evaluation-period-view';

/** The API's largest page; the scorecards are read page by page to count them per period. */
const SCORECARD_PAGE = 200;

/** Rows per page at first. */
const PAGE_SIZE = 10;

/**
 * Evaluation periods (`kpi-setup`): the windows scorecards belong to. Periods are few, so the page
 * reads them all, with every scorecard the user may see to show each period's progress (without
 * those, the scorecard figures show as unknown). The status moves only through the lifecycle
 * commands, offered in the details dialog.
 */
@Component({
  selector: 'app-evaluation-periods-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    PrintHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './evaluation-periods-page.component.html',
  styleUrl: './evaluation-periods-page.component.scss',
})
export class EvaluationPeriodsPageComponent {
  private readonly periodsApi = inject(EvaluationPeriodDataService);
  private readonly scorecardsApi = inject(ScorecardDataService);
  private readonly lookups = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  protected readonly canCreate = this.permissions.can('kpi-setup:Create');
  protected readonly canEdit = this.permissions.can('kpi-setup:Edit');
  protected readonly canDelete = this.permissions.can('kpi-setup:Delete');

  protected readonly today = todayIso();

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({
        periods: this.periodsApi.getAll(),
        // The organization lookup needs no organization:View and never fails.
        companies: this.lookups.organization().pipe(map((o) => o.companies)),
        // Without the scorecards the page still works; their figures show as unknown.
        scorecards: this.allScorecards().pipe(catchError(() => of(null))),
      }),
  });

  protected readonly loaded = computed(() => safeValue(this.data) ?? null);
  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );
  protected readonly scorecardsKnown = computed(() => this.loaded()?.scorecards != null);
  private readonly funnels = computed(() => scorecardFunnels(this.loaded()?.scorecards ?? []));

  // ---- Company -------------------------------------------------------------------------------

  private readonly chosenCompany = signal<number | null>(null);

  /** The companies to pick from: those with periods, and every active one. */
  protected readonly companyChoices = computed(() => {
    const l = this.loaded();
    if (!l) return [];
    const withPeriods = new Set(l.periods.map((p) => p.companyId));
    return l.companies.filter((c) => c.status === 'Active' || withPeriods.has(c.id));
  });

  /** The chosen company, else the one with an Active period, else the first with any period. */
  protected readonly companyId = computed<number | null>(() => {
    const chosen = this.chosenCompany();
    if (chosen !== null) return chosen;
    const periods = this.loaded()?.periods ?? [];
    return (
      periods.find((p) => p.status === 'Active')?.companyId ??
      periods[0]?.companyId ??
      this.companyChoices()[0]?.id ??
      null
    );
  });

  protected readonly companyName = computed(() => this.nameOfCompany(this.companyId()));

  protected chooseCompany(id: number | null): void {
    this.chosenCompany.set(id);
    this.status.set(null);
    this.pageIndex.set(0);
  }

  /** The company's periods, latest start first. */
  protected readonly periods = computed(() =>
    (this.loaded()?.periods ?? [])
      .filter((p) => p.companyId === this.companyId())
      .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id - a.id),
  );

  // ---- Running now ---------------------------------------------------------------------------

  /** The Active periods, the one running today first. */
  private readonly activePeriods = computed(() =>
    this.periods()
      .filter((p) => p.status === 'Active')
      .sort((a, b) => {
        const runs = (p: EvaluationPeriod) => p.startDate <= this.today && this.today <= p.endDate;
        return Number(runs(b)) - Number(runs(a)) || a.startDate.localeCompare(b.startDate);
      }),
  );

  protected readonly running = computed(() => {
    const [period, ...more] = this.activePeriods();
    if (!period) return null;
    const progress = periodProgress(period, this.today);
    const ended = this.today > period.endDate;
    return {
      period,
      more: more.length,
      progress,
      ended,
      funnel: this.funnelOf(period),
      daysLine: ended
        ? `Ended ${longDate(period.endDate)} · complete it to stop new submissions`
        : `${progress.left} day${progress.left === 1 ? '' : 's'} left · ends ${longDate(period.endDate)}`,
    };
  });

  /** With no Active period: the next Draft one, to point at. */
  protected readonly nextDraft = computed(
    () =>
      [...this.periods()]
        .filter((p) => p.status === 'Draft')
        .sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? null,
  );

  protected stages(f: ScorecardFunnel) {
    return [
      { label: 'Assigned', value: f.assigned, tone: 'navy' },
      { label: 'Submitted', value: f.submitted, tone: 'blue' },
      { label: 'Manager approved', value: f.approved, tone: 'teal' },
      { label: 'Finalized', value: f.finalized, tone: 'green' },
    ];
  }

  // ---- Timeline ------------------------------------------------------------------------------

  protected readonly timeline = computed(() => {
    const w = timelineWindow(this.today);
    const rows = KPI_FREQUENCIES.map((type) => ({
      type,
      bars: this.periods()
        .filter((p) => p.periodType === type)
        .map((p) => ({ period: p, geometry: barGeometry(p.startDate, p.endDate, w) }))
        .filter((b) => b.geometry !== null)
        .map((b) => ({ period: b.period, left: b.geometry!.left, width: b.geometry!.width })),
    })).filter((row) => row.bars.length > 0);
    return { window: w, rows, today: todayOffset(this.today, w) };
  });

  /** "23 Nov". */
  protected readonly todayLabel = longDate(this.today).replace(/ \d{4}$/, '');

  // ---- Table ---------------------------------------------------------------------------------

  /** The Status filter's choices ("All" is the empty choice). */
  protected readonly statusOptions = EVALUATION_PERIOD_STATUSES;
  protected readonly status = signal<EvaluationPeriodStatus | null>(null);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);

  protected readonly visible = computed(() => {
    const status = this.status();
    return status ? this.periods().filter((p) => p.status === status) : this.periods();
  });
  protected readonly paged = computed(() =>
    this.printer.printingAll()
      ? this.visible()
      : pageSlice(this.visible(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title, over the company's periods. */
  protected readonly statusSummary = computed<ListSummaryItem[]>(() => {
    const known = this.loaded() !== null;
    const count = (status: EvaluationPeriodStatus) => (known ? this.countFor(status) : null);
    return [
      {
        label: 'Total periods',
        value: known ? this.periods().length : null,
        tone: 'primary',
        filter: 'all',
      },
      { label: 'Active', value: count('Active'), tone: 'success', filter: 'Active' },
      { label: 'Draft', value: count('Draft'), tone: 'neutral', filter: 'Draft' },
      { label: 'Completed', value: count('Completed'), tone: 'info', filter: 'Completed' },
    ];
  });

  /** Filters in the Filter drawer that are applied (a company picked by the user, the status). */
  protected readonly filterCount = computed(
    () => (this.status() ? 1 : 0) + (this.chosenCompany() !== null ? 1 : 0),
  );
  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (this.chosenCompany() !== null) {
      chips.push({ key: 'company', name: 'Company', label: this.companyName() });
    }
    const status = this.status();
    if (status) chips.push({ key: 'status', name: 'Status', label: status });
    return chips;
  });

  protected setStatus(status: EvaluationPeriodStatus | null): void {
    this.status.set(status);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as EvaluationPeriodStatus));
  }

  /** Back to the company the page opens on, and every status. */
  protected clearFilters(): void {
    this.chooseCompany(null);
  }

  protected removeChip(key: string): void {
    if (key === 'company') this.chooseCompany(null);
    if (key === 'status') this.setStatus(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected countFor(value: EvaluationPeriodStatus | null): number {
    return value ? this.periods().filter((p) => p.status === value).length : this.periods().length;
  }

  protected readonly range = dateRange;
  protected readonly long = longDate;

  protected relative(p: EvaluationPeriod): string {
    return relativeText(p, this.today);
  }

  protected isRunning(p: EvaluationPeriod): boolean {
    return p.status === 'Active' && p.startDate <= this.today && this.today <= p.endDate;
  }

  protected summary(p: EvaluationPeriod) {
    return scorecardSummary(p.status, this.scorecardsKnown() ? this.funnelOf(p) : null);
  }

  protected editable(p: EvaluationPeriod): boolean {
    return this.canEdit && canEditPeriod(p);
  }

  protected editTooltip(p: EvaluationPeriod): string {
    return canEditPeriod(p) ? 'Edit' : `${p.status} periods can't be edited`;
  }

  private funnelOf(p: EvaluationPeriod): ScorecardFunnel {
    return this.funnels().get(p.id) ?? EMPTY_FUNNEL;
  }

  private nameOfCompany(id: number | null): string {
    return this.loaded()?.companies.find((c) => c.id === id)?.name ?? (id ? `#${id}` : '');
  }

  // ---- Print ---------------------------------------------------------------------------------

  protected print(): void {
    this.printer.printAllRows();
  }

  protected printSubtitle(): string {
    return [this.companyName(), this.status() ? `Status: ${this.status()}` : '']
      .filter(Boolean)
      .join(' · ');
  }

  // ---- Dialogs and commands ------------------------------------------------------------------

  protected openDetails(period: EvaluationPeriod): void {
    const data: EvaluationPeriodDetailsData = {
      period,
      companyName: this.nameOfCompany(period.companyId),
      funnel: this.scorecardsKnown() ? this.funnelOf(period) : null,
      today: this.today,
      canEdit: this.editable(period),
      canCommand: this.canEdit,
    };
    this.dialog
      .open<
        EvaluationPeriodDetailsDialogComponent,
        EvaluationPeriodDetailsData,
        EvaluationPeriodDetailsResult
      >(EvaluationPeriodDetailsDialogComponent, {
        data,
        width: '960px',
        maxWidth: '96vw',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(period);
        else if (result) this.run(period, result);
      });
  }

  protected openForm(period?: EvaluationPeriod): void {
    const l = this.loaded();
    if (!l) return;
    const data: EvaluationPeriodFormData = {
      period: period ?? null,
      companies: l.companies,
      periods: l.periods,
      defaultCompanyId: this.companyId(),
      today: this.today,
      canDelete: this.canDelete && !!period && canDeletePeriod(period),
    };
    this.dialog
      .open<
        EvaluationPeriodFormDialogComponent,
        EvaluationPeriodFormData,
        EvaluationPeriodFormResult
      >(EvaluationPeriodFormDialogComponent, {
        data,
        width: '1020px',
        maxWidth: '96vw',
        disableClose: true,
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((result): result is EvaluationPeriodFormResult => !!result))
      .subscribe((result) => {
        if (result.action === 'deleted') {
          this.toast.success(`Evaluation period "${result.name}" deleted.`);
        } else {
          this.toast.success(
            `Evaluation period "${result.period.name}" ${
              period ? 'updated' : 'created'
            } successfully.`,
          );
          if (result.period.companyId !== this.companyId()) {
            this.chosenCompany.set(result.period.companyId);
          }
        }
        this.data.reload();
      });
  }

  /** Confirms and runs the next lifecycle step, with the period's own rowVersion. */
  protected run(period: EvaluationPeriod, command: PeriodCommand): void {
    const info = nextCommand(period.status);
    if (!info || info.command !== command) return;
    this.confirm
      .confirm({
        title: info.title,
        message: info.message(period),
        confirmText: info.confirmText,
        destructive: info.destructive,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.periodsApi[command](period.id, period.rowVersion)),
      )
      .subscribe({
        next: () => {
          this.toast.success(`Period "${period.name}" ${info.done}.`);
          this.data.reload();
        },
        error: (error: unknown) => {
          this.toast.error(error);
          this.data.reload();
        },
      });
  }

  /** Every scorecard the user may see, page by page. */
  private allScorecards(): Observable<Scorecard[]> {
    const page = (pageIndex: number) =>
      this.scorecardsApi.query({ pageIndex, pageSize: SCORECARD_PAGE });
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
