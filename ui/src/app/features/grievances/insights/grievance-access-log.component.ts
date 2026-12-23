import { Component, computed, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { Entity, PagedResult } from '../../../core/models/common.models';
import {
  GrievanceAuditAction,
  GrievanceAuditEntry,
  GrievanceAuditFilter,
} from '../../../core/models/grievance.models';
import { ADMIN_ROLE_NAME } from '../../../core/models/settings.models';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { GrievanceCaseDataService } from '../../../core/services/data/grievance-data.services';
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
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import {
  chipText,
  FilterChip,
  FilterChipsComponent,
  hasFilterValue,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';

/** The actions of the access log, for the filter. */
const ACTIONS: readonly GrievanceAuditAction[] = [
  'ViewCase',
  'ViewHistory',
  'DownloadAttachment',
  'UploadAttachment',
  'Export',
  'Assign',
  'Unassign',
  'StatusChange',
  'Triage',
  'AddNote',
  'SendMessage',
  'CorrectiveAction',
  'AccessRefused',
];

type AuditRow = GrievanceAuditEntry & Entity;

export const GRIEVANCE_ACCESS_LOG_COLUMNS: TableColumn<AuditRow>[] = [
  { key: 'occurredAtUtc', header: 'When', nowrap: true },
  { key: 'action', header: 'Action' },
  { key: 'caseNo', header: 'Case', value: (r) => r.caseNo ?? '—', nowrap: true },
  { key: 'actorName', header: 'Who', value: (r) => r.actorName ?? '—' },
  { key: 'actorRole', header: 'Role', hideBelow: 'sm' },
  { key: 'detail', header: 'Detail', value: (r) => r.detail ?? '', hideBelow: 'md' },
];

/**
 * The module-wide grievance access log (`grievance-management:View` and HR Administrator): who read,
 * downloaded, exported or changed what, newest first, with the action and a date range. Excel
 * exports have no case. A submitter's own actions carry no name. Other callers see an explanation
 * (the server answers 403 anyway).
 */
@Component({
  selector: 'app-grievance-access-log',
  host: { class: 'list-page' },
  imports: [
    AppDatePipe,
    CellTemplateDirective,
    DataTableComponent,
    DateRangeFieldComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    RouterLink,
  ],
  template: `
    <app-page-header
      title="Grievance access log"
      description="Every read, download, export and change on grievance cases, newest first. Logs carry ids and codes only."
    >
      @if (isAdmin()) {
        <app-filter-chips
          pageFilters
          [chips]="chips()"
          (removed)="removeChip($event)"
          (cleared)="query.reset()"
        />
      }
      @if (isAdmin()) {
        <app-list-summary pageTools label="Access log summary" [items]="summary()" />
      }
      <a pageActions mat-stroked-button routerLink="/grievances/reports">
        <mat-icon>arrow_back</mat-icon>Reports
      </a>
    </app-page-header>

    @if (!isAdmin()) {
      <app-empty-state
        icon="lock"
        title="Administrators only"
        message="The grievance access log is open to HR Administrators."
      />
    } @else {
      @if (page.error() && !result()) {
        <app-empty-state
          icon="error"
          title="The access log could not be loaded"
          [message]="errorText()"
        >
          <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
        </app-empty-state>
      } @else {
        @if (page.error()) {
          <app-error-banner [message]="errorText()" (retry)="page.reload()" />
        }
        <app-data-table
          caption="Grievance access log"
          [columns]="columns"
          [rows]="result()?.items ?? []"
          [total]="result()?.total ?? 0"
          [pageIndex]="query.pageIndex()"
          [pageSize]="query.pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          [loading]="page.isLoading()"
          [rowLabel]="rowLabel"
          pager="numbered"
          itemsLabel="entries"
          emptyIcon="history"
          emptyTitle="Nothing logged"
          emptyMessage="Adjust the filters."
          (pageChange)="query.onPage($event)"
        >
          <app-list-toolbar tableToolbar label="Filter the access log">
            <!-- Date filter: stays in the toolbar. -->
            <app-date-range-field
              label="Date"
              [clearable]="true"
              [from]="query.filters().from ?? null"
              [to]="query.filters().to ?? null"
              (rangeChange)="setDates($event)"
            />
            <app-filter-popup
              [activeCount]="query.filters().action ? 1 : 0"
              [staging]="query"
              (cleared)="query.setFilter('action', null)"
            >
              <app-filter-field label="Action">
                <mat-form-field subscriptSizing="dynamic">
                  <mat-select
                    placeholder="All"
                    aria-label="Action"
                    [value]="query.filters().action ?? null"
                    (selectionChange)="query.setFilter('action', $event.value)"
                  >
                    <mat-option [value]="null">All</mat-option>
                    @for (a of actions; track a) {
                      <mat-option [value]="a">{{ a }}</mat-option>
                    }
                  </mat-select>
                </mat-form-field>
              </app-filter-field>
            </app-filter-popup>
            <ng-container listTools>
              <app-refresh-button
                label="Refresh access log"
                [loading]="page.isLoading()"
                (refresh)="page.reload()"
              />
            </ng-container>
          </app-list-toolbar>
          <ng-template appCellTemplate="occurredAtUtc" let-row>
            {{ row.occurredAtUtc | appDate }}
          </ng-template>
        </app-data-table>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
  `,
})
export class GrievanceAccessLogComponent {
  private readonly cases = inject(GrievanceCaseDataService);
  private readonly user = inject(CurrentUserService);
  private readonly appConfig = inject(APP_CONFIG);

  protected readonly actions = ACTIONS;
  protected readonly columns = GRIEVANCE_ACCESS_LOG_COLUMNS;
  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly rowLabel = (row: AuditRow) => `Access log entry ${row.id}`;
  protected readonly isAdmin = computed(() => this.user.current().roles.includes(ADMIN_ROLE_NAME));

  protected readonly query = new ListQuery<GrievanceAuditFilter>({ pageSize: 25 });
  protected readonly page = rxResource({
    params: () => (this.isAdmin() ? this.query.request() : undefined),
    stream: ({ params }) => this.cases.auditLog(params),
  });
  protected readonly result = linkedSignal<
    PagedResult<AuditRow> | undefined,
    PagedResult<AuditRow> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  /** The count beside the title: the entries matching the action and dates. */
  protected readonly summary = computed<ListSummaryItem[]>(() => [
    {
      label: 'Total entries',
      value: this.result()?.total,
      tone: 'primary',
      hint: 'Matching the action and dates',
    },
  ]);

  /** Chips for the applied filters (not an edit still open in the filter drawer). */
  protected readonly chips = computed<FilterChip[]>(() => {
    const f = (this.query.request().filters ?? {}) as Partial<GrievanceAuditFilter>;
    const chips: FilterChip[] = [];
    if (hasFilterValue(f.action))
      chips.push({ key: 'action', name: 'Action', label: chipText(f.action) });
    if (hasFilterValue(f.from)) chips.push({ key: 'from', name: 'From', label: chipText(f.from) });
    if (hasFilterValue(f.to)) chips.push({ key: 'to', name: 'To', label: chipText(f.to) });
    return chips;
  });

  protected removeChip(key: string): void {
    this.query.setFilter(key as keyof GrievanceAuditFilter, null);
  }

  /** From the date range in the toolbar (no dates = every date). */
  protected setDates({ from, to }: DateRange): void {
    this.query.setFilter('from', from);
    this.query.setFilter('to', to);
  }
}
