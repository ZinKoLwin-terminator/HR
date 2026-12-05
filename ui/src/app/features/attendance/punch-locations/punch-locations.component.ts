import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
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
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import {
  BadgeTone,
  StatusBadgeComponent,
} from '../../../shared/components/status-badge/status-badge.component';
import { ISO_DATE_FORMATS, IsoDateAdapter } from '../../../shared/forms/iso-date-adapter';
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
  imports: [
    CellTemplateDirective,
    DataTableComponent,
    DatePipe,
    EmptyStateComponent,
    ErrorBannerComponent,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    PageHeaderComponent,
    StatusBadgeComponent,
  ],
  providers: [
    { provide: DateAdapter, useClass: IsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ISO_DATE_FORMATS },
  ],
  template: `
    <app-page-header
      title="Location log"
      description="Where people checked in and out, at branches that check locations. Kept for 90 days unless the server is set otherwise."
    />

    <div class="filters" role="group" aria-label="Location log filters">
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>Result</mat-label>
        <mat-select
          [value]="query.filters().verdict ?? null"
          (selectionChange)="query.setFilter('verdict', $event.value)"
        >
          <mat-option [value]="null">All</mat-option>
          @for (v of verdicts; track v) {
            <mat-option [value]="v">{{ v }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>From</mat-label>
        <input
          matInput
          [matDatepicker]="fromPicker"
          [value]="query.filters().dateFrom ?? null"
          (dateChange)="query.setFilter('dateFrom', $event.value)"
        />
        <mat-datepicker-toggle matIconSuffix [for]="fromPicker" />
        <mat-datepicker #fromPicker />
      </mat-form-field>
      <mat-form-field subscriptSizing="dynamic">
        <mat-label>To</mat-label>
        <input
          matInput
          [matDatepicker]="toPicker"
          [value]="query.filters().dateTo ?? null"
          (dateChange)="query.setFilter('dateTo', $event.value)"
        />
        <mat-datepicker-toggle matIconSuffix [for]="toPicker" />
        <mat-datepicker #toPicker />
      </mat-form-field>
      <button mat-button type="button" (click)="query.reset()">Clear</button>
    </div>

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
        emptyIcon="location_off"
        emptyTitle="Nothing logged"
        emptyMessage="Turn on the location check of a branch, or adjust the filters."
        (pageChange)="query.onPage($event)"
      >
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
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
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

  protected readonly query = new ListQuery<PunchLocationFilter>({ pageSize: 25 });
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

  protected tone(row: PunchLocation): BadgeTone {
    if (row.verdict === 'Inside') return 'success';
    return row.accepted ? 'warning' : 'danger';
  }
}
