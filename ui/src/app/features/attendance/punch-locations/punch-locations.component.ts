import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import {
  PUNCH_LOCATION_VERDICTS,
  PunchLocation,
  PunchLocationFilter,
  PunchLocationVerdict,
} from '../../../core/models/attendance.models';
import { PagedResult } from '../../../core/models/common.models';
import { PunchLocationDataService } from '../../../core/services/data/attendance-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { CellTemplateDirective } from '../../../shared/components/data-table/cell-template.directive';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import {
  DateRange,
  DateRangeFieldComponent,
} from '../../../shared/components/date-range-field/date-range-field.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import {
  BadgeTone,
  StatusBadgeComponent,
} from '../../../shared/components/status-badge/status-badge.component';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';

const COLUMNS: TableColumn<PunchLocation>[] = [
  { key: 'attemptedAtUtc', header: 'When', nowrap: true },
  {
    key: 'employeeName',
    header: 'Employee',
    subtitle: (r) => r.employeeCode,
  },
  {
    key: 'kind',
    header: 'Punch',
    value: (r) => (r.kind === 'CheckIn' ? 'Check in' : 'Check out'),
    subtitle: (r) => r.channel,
  },
  { key: 'verdict', header: 'Result' },
  {
    key: 'branchName',
    header: 'Closest site',
    value: (r) => r.branchName || '—',
    subtitle: (r) => (r.distanceMeters === null ? null : `${r.distanceMeters} m away`),
  },
  {
    key: 'accuracyMeters',
    header: 'Accuracy',
    value: (r) => (r.accuracyMeters === null ? '—' : `±${r.accuracyMeters} m`),
    hideBelow: 'md',
  },
];

/**
 * The location check of every punch at branches that check locations, newest first. For HR staff:
 * the server answers 403 to anyone else.
 */
@Component({
  selector: 'app-punch-locations',
  host: { class: 'list-page' },
  imports: [
    CellTemplateDirective,
    DataTableComponent,
    DatePipe,
    DateRangeFieldComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListToolbarComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-page-header
      title="Location log"
      description="Where people checked in and out, at branches that check locations. Kept for 90 days unless the server is set otherwise."
    >
      <app-filter-chips
        pageFilters
        [chips]="chips()"
        (removed)="query.setFilter('verdict', null)"
        (cleared)="query.setFilter('verdict', null)"
      />
    </app-page-header>

    @if (page.error() && !result()) {
      <app-empty-state
        icon="error"
        title="The location log could not be loaded"
        [message]="errorText()"
      >
        <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
      </app-empty-state>
    } @else {
      @if (page.error()) {
        <app-error-banner [message]="errorText()" (retry)="page.reload()" />
      }
      <app-data-table
        caption="Location log"
        [columns]="columns"
        [rows]="result()?.items ?? []"
        [total]="result()?.total ?? 0"
        [pageIndex]="query.pageIndex()"
        [pageSize]="query.pageSize()"
        [pageSizeOptions]="pageSizeOptions"
        [loading]="page.isLoading()"
        [rowLabel]="rowLabel"
        pager="numbered"
        itemsLabel="punches"
        emptyIcon="location_off"
        emptyTitle="Nothing logged"
        emptyMessage="Turn on the location check of a branch, or adjust the filters."
        (pageChange)="query.onPage($event)"
      >
        <app-list-toolbar tableToolbar label="Filter the location log">
          <!-- Date filter: stays in the toolbar. -->
          <app-date-range-field
            label="Date"
            [clearable]="true"
            [from]="query.filters().dateFrom ?? null"
            [to]="query.filters().dateTo ?? null"
            (rangeChange)="setDates($event)"
          />
          <app-filter-popup
            [activeCount]="filterCount()"
            (cleared)="query.setFilter('verdict', null)"
          >
            <app-filter-field label="Result">
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  placeholder="All"
                  [value]="query.filters().verdict ?? null"
                  (selectionChange)="query.setFilter('verdict', $event.value)"
                >
                  <mat-option [value]="null">All</mat-option>
                  @for (v of verdicts; track v) {
                    <mat-option [value]="v">{{ v }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </app-filter-field>
          </app-filter-popup>
          <ng-container listTools>
            <app-refresh-button
              label="Refresh location log"
              [loading]="page.isLoading()"
              (refresh)="page.reload()"
            />
          </ng-container>
        </app-list-toolbar>
        <ng-template appCellTemplate="attemptedAtUtc" let-row>
          {{ row.attemptedAtUtc | date: 'd MMM y, HH:mm' }}
        </ng-template>
        <ng-template appCellTemplate="verdict" let-row>
          <app-status-badge [status]="row.verdict" [tone]="tone(row)" />
          @if (!row.accepted) {
            <span class="refused">Refused</span>
          }
        </ng-template>
      </app-data-table>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .refused {
      margin-inline-start: 6px;
      font-size: 12px;
    }
  `,
})
export class PunchLocationsComponent {
  private readonly locations = inject(PunchLocationDataService);

  protected readonly verdicts: readonly PunchLocationVerdict[] = PUNCH_LOCATION_VERDICTS;
  protected readonly columns = COLUMNS;
  protected readonly pageSizeOptions = inject(APP_CONFIG).pageSizeOptions;
  protected readonly rowLabel = (row: PunchLocation) => `Punch of ${row.employeeName}`;

  protected readonly query = new ListQuery<PunchLocationFilter>({ pageSize: 10 });
  protected readonly page = rxResource({
    params: () => this.query.request(),
    stream: ({ params }) => this.locations.query(params),
  });
  protected readonly result = linkedSignal<
    PagedResult<PunchLocation> | undefined,
    PagedResult<PunchLocation> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  /** Filters in the Filter drawer that are applied (the dates stay in the toolbar). */
  protected readonly filterCount = computed(() => (this.query.filters().verdict ? 1 : 0));
  protected readonly chips = computed<FilterChip[]>(() => {
    const verdict = this.query.filters().verdict;
    return verdict ? [{ key: 'verdict', name: 'Result', label: verdict }] : [];
  });

  /** From the From – To field; clearing it shows every date. */
  protected setDates({ from, to }: DateRange): void {
    this.query.filters.update((current) => ({ ...current, dateFrom: from, dateTo: to }));
    this.query.pageIndex.set(0);
  }

  protected tone(row: PunchLocation): BadgeTone {
    if (row.verdict === 'Inside') return 'success';
    return row.accepted ? 'warning' : 'danger';
  }
}
