import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Observable, catchError, filter, forkJoin, map, of, switchMap } from 'rxjs';
import { RecordStatus } from '../../../core/models/common.models';
import { EvaluationPeriod, RatingBand, Scorecard } from '../../../core/models/kpi.models';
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
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { PrintHeaderComponent } from '../../../shared/components/print/print-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  RatingBandDetailsData,
  RatingBandDetailsDialogComponent,
  RatingBandDetailsResult,
} from './rating-band-details-dialog.component';
import {
  RatingBandFormData,
  RatingBandFormDialogComponent,
  RatingBandFormResult,
} from './rating-band-form-dialog.component';
import { RatingBandScaleComponent } from './rating-band-scale.component';
import {
  bandFor,
  bandTones,
  coverageText,
  exampleScores,
  formatScore,
  landing,
  latestScoredPeriod,
  parseScore,
  percentOf,
  rangeText,
  scaleBands,
  scoreReason,
  toneColor,
  toneInk,
} from './rating-band-view';

/** The API's largest page; the scorecards are read page by page. */
const SCORECARD_PAGE = 200;

/**
 * Rating bands (`kpi-setup`): the label an overall score earns. Bands are few, so the page reads
 * them all, with the scorecards the user may see to show how the last scored period landed
 * (without those, that part shows as unknown). Band colours are not stored: they follow the
 * band's rank on the scale.
 */
@Component({
  selector: 'app-rating-bands-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    EmptyStateComponent,
    ListCardComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    PageHeaderComponent,
    PrintHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
    RatingBandScaleComponent,
  ],
  templateUrl: './rating-bands-page.component.html',
  styleUrl: './rating-bands-page.component.scss',
})
export class RatingBandsPageComponent {
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly periodsApi = inject(EvaluationPeriodDataService);
  private readonly scorecardsApi = inject(ScorecardDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  protected readonly canCreate = this.permissions.can('kpi-setup:Create');
  protected readonly canEdit = this.permissions.can('kpi-setup:Edit');
  protected readonly canDelete = this.permissions.can('kpi-setup:Delete');

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({
        bands: this.bandsApi.getAll(),
        // Without these the bands still work; the last period's figures show as unknown.
        scorecards: this.allScorecards().pipe(catchError(() => of(null))),
        periods: this.periodsApi
          .getAll()
          .pipe(catchError(() => of(null as EvaluationPeriod[] | null))),
      }),
  });

  protected readonly loaded = computed(() => safeValue(this.data) ?? null);
  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  protected readonly bands = computed<RatingBand[]>(() =>
    [...(this.loaded()?.bands ?? [])].sort((a, b) => b.minScore - a.minScore || a.id - b.id),
  );
  protected readonly scale = computed(() => scaleBands(this.bands()));
  private readonly tones = computed(() => bandTones(this.bands()));
  protected readonly coverage = computed(() => coverageText(this.bands()));

  /** Counts beside the title. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const known = this.loaded() !== null;
    const bands = this.bands();
    const active = bands.filter((b) => b.status === 'Active').length;
    return [
      { label: 'Total bands', value: known ? bands.length : null, tone: 'primary', filter: 'all' },
      { label: 'Active', value: known ? active : null, tone: 'success', filter: 'Active' },
      {
        label: 'Inactive',
        value: known ? bands.length - active : null,
        tone: 'neutral',
        filter: 'Inactive',
      },
    ];
  });

  // ---- Status filter (the table only; the scale and the spread always use every band) ---------

  protected readonly statusOptions: RecordStatus[] = ['Active', 'Inactive'];
  protected readonly status = signal<RecordStatus | null>(null);
  protected readonly visible = computed(() => {
    const status = this.status();
    return status ? this.bands().filter((b) => b.status === status) : this.bands();
  });
  protected readonly chips = computed<FilterChip[]>(() => {
    const status = this.status();
    return status ? [{ key: 'status', name: 'Status', label: status }] : [];
  });

  protected setStatus(status: RecordStatus | null): void {
    this.status.set(status);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as RecordStatus));
  }

  // ---- The last period -----------------------------------------------------------------------

  protected readonly scorecardsKnown = computed(() => this.loaded()?.scorecards != null);
  protected readonly results = computed(() => {
    const l = this.loaded();
    return l?.scorecards ? latestScoredPeriod(l.scorecards, l.periods) : null;
  });
  protected readonly landed = computed(() => {
    const r = this.results();
    return r ? landing(r.scores, this.bands()) : null;
  });

  /** The active bands, top first, with their share of the last period. */
  protected readonly spread = computed(() => {
    const l = this.landed();
    if (!l) return [];
    return [...this.scale()].reverse().map((s) => {
      const count = l.counts.get(s.band.id) ?? 0;
      return { band: s.band, tone: s.tone, count, pct: percentOf(count, l.total) };
    });
  });

  // ---- Try a score ---------------------------------------------------------------------------

  protected readonly tryText = signal('');
  protected readonly examples = computed(() => exampleScores(this.scale()));
  protected readonly tried = computed(() => {
    const text = this.tryText().trim();
    if (!text) return null;
    const value = parseScore(text);
    if (value === null) return { value: null, band: null, reason: 'Enter a score of 0 or more' };
    const reason = scoreReason(value, this.bands());
    // Overall scores have 2 decimals: show the rounding when more were typed.
    const rounds = (text.split('.')[1]?.length ?? 0) > 2;
    return {
      value,
      band: bandFor(value, this.bands()),
      reason: rounds ? `${text} rounds to ${formatScore(value)}; ${reason}` : reason,
    };
  });

  protected tryScore(value: number): void {
    this.tryText.set(formatScore(value));
  }

  // ---- Table ---------------------------------------------------------------------------------

  protected rangeOf(b: RatingBand): string {
    const s = this.scale().find((x) => x.band.id === b.id);
    return s ? rangeText(s) : 'Not used while inactive';
  }

  protected toneOf(b: RatingBand) {
    return this.tones().get(b.id) ?? 'muted';
  }

  protected lastPeriod(b: RatingBand): string {
    const l = this.landed();
    if (!l) return '—';
    const n = l.counts.get(b.id) ?? 0;
    return `${n} (${percentOf(n, l.total)}%)`;
  }

  protected readonly score = formatScore;
  protected readonly pct = percentOf;
  protected readonly color = toneColor;
  protected readonly ink = toneInk;

  // ---- Print ---------------------------------------------------------------------------------

  protected print(): void {
    this.printer.print();
  }

  // ---- Dialogs -------------------------------------------------------------------------------

  protected openDetails(band: RatingBand): void {
    const data: RatingBandDetailsData = {
      band,
      bands: this.bands(),
      tone: this.toneOf(band),
      results: this.results(),
      canEdit: this.canEdit,
    };
    this.dialog
      .open<RatingBandDetailsDialogComponent, RatingBandDetailsData, RatingBandDetailsResult>(
        RatingBandDetailsDialogComponent,
        { data, width: '820px', maxWidth: '96vw', autoFocus: 'dialog' },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(band);
      });
  }

  protected openForm(band?: RatingBand): void {
    const data: RatingBandFormData = {
      band: band ?? null,
      bands: this.bands(),
      results: this.results(),
      canDelete: this.canDelete,
    };
    this.dialog
      .open<RatingBandFormDialogComponent, RatingBandFormData, RatingBandFormResult>(
        RatingBandFormDialogComponent,
        {
          data,
          width: '820px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is RatingBandFormResult => !!result))
      .subscribe((result) => {
        if (result.action === 'deleted') {
          this.toast.success(`Rating band "${result.label}" deleted.`);
        } else {
          const before = band?.status;
          const after = result.band.status;
          const verb = !band
            ? 'created successfully'
            : before !== after
              ? after === 'Active'
                ? 'updated and activated'
                : 'updated and deactivated'
              : 'updated successfully';
          this.toast.success(`Rating band "${result.band.label}" ${verb}.`);
        }
        this.data.reload();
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
