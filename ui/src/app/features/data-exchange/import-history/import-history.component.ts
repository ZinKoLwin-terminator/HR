import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { Entity } from '../../../core/models/common.models';
import {
  IMPORT_MODE_LABELS,
  IMPORT_STRATEGY_LABELS,
  ImportBatchStatus,
  ImportBatchSummary,
} from '../../../core/models/excel.models';
import { ExcelImportDataService } from '../../../core/services/data/excel-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { downloadFile } from '../../../core/utilities/file-download';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import {
  TableAction,
  TableActionEvent,
  TableColumn,
} from '../../../shared/components/data-table/data-table.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import {
  BATCH_STATUS_LABELS,
  moduleDisplayName,
} from '../../../shared/components/excel/excel-labels';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { pageSlice } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { BatchDetailsDialogComponent } from './batch-details-dialog.component';
import { safeValue } from '../../../shared/utilities/resource-value';

type Row = ImportBatchSummary & Entity;

/** The Status filter's choices ("All" is the empty choice). */
const STATUS_OPTIONS = (Object.keys(BATCH_STATUS_LABELS) as ImportBatchStatus[]).map((value) => ({
  value,
  label: BATCH_STATUS_LABELS[value],
}));

/** Audit trail of Excel imports: who imported what, when, and the outcome. */
@Component({
  selector: 'app-import-history',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    RouterLink,
    PageHeaderComponent,
    DataTableComponent,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
  ],
  template: `
    <app-page-header
      title="Import history"
      description="Every Excel import, its outcome and the problems found. Sample data only: history is cleared when the page is reloaded."
    >
      <app-filter-chips
        pageFilters
        [chips]="chips()"
        (removed)="removeChip($event)"
        (cleared)="clearDrawer()"
      />
      <app-list-summary
        pageTools
        label="Import history summary"
        [items]="summary()"
        [activeFilter]="status() ?? 'all'"
        (filterChange)="onSummaryFilter($event)"
      />
      @if (permissions.can('excel:Import')) {
        <a pageActions mat-flat-button routerLink="/data-exchange/import">
          <mat-icon>upload_file</mat-icon>New import
        </a>
      }
    </app-page-header>

    @if (history.error()) {
      <app-empty-state icon="error" title="Import history could not be loaded">
        <button mat-flat-button type="button" (click)="history.reload()">Try again</button>
      </app-empty-state>
    } @else if (history.isLoading() && !history.hasValue()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading import history" />
    } @else {
      <app-data-table
        caption="Import history"
        pager="numbered"
        itemsLabel="imports"
        [columns]="columns"
        [rows]="pageRows()"
        [total]="filtered().length"
        [pageIndex]="pageIndex()"
        [pageSize]="pageSize()"
        [pageSizeOptions]="pageSizes"
        [actions]="actions"
        [rowLabel]="rowLabel"
        [clickableRows]="true"
        [emptyTitle]="rows().length ? 'No imports match' : 'No imports yet'"
        [emptyMessage]="
          rows().length
            ? 'Try another search or clear the filters.'
            : 'Imports you run will be listed here.'
        "
        emptyIcon="upload_file"
        (pageChange)="onPage($event)"
        (action)="onAction($event)"
        (rowClick)="view($event)"
      >
        <app-list-toolbar tableToolbar label="Filter import history">
          <app-search-field
            label="Search by file, module or user"
            placeholder="Search file, module or user"
            [value]="search()"
            (searchChange)="setSearch($event)"
          />
          <app-filter-popup [activeCount]="filterCount()" (cleared)="clearDrawer()">
            <app-filter-field label="Module">
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  placeholder="All"
                  aria-label="Module"
                  [value]="module()"
                  (selectionChange)="setModule($event.value)"
                >
                  <mat-option [value]="null">All</mat-option>
                  @for (option of moduleOptions(); track option.value) {
                    <mat-option [value]="option.value">{{ option.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </app-filter-field>
            <app-filter-field label="Status">
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  placeholder="All"
                  aria-label="Status"
                  [value]="status()"
                  (selectionChange)="setStatus($event.value)"
                >
                  <mat-option [value]="null">All</mat-option>
                  @for (option of statusOptions; track option.value) {
                    <mat-option [value]="option.value">{{ option.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </app-filter-field>
          </app-filter-popup>
          <ng-container listTools>
            <app-refresh-button
              label="Refresh import history"
              [loading]="history.isLoading()"
              (refresh)="history.reload()"
            />
          </ng-container>
        </app-list-toolbar>
      </app-data-table>
    }
  `,
})
export class ImportHistoryComponent {
  private readonly api = inject(ExcelImportDataService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  protected readonly permissions = inject(PermissionService);

  protected readonly history = rxResource({ stream: () => this.api.getHistory() });
  protected readonly rows = computed<Row[]>(() =>
    (safeValue(this.history) ?? []).map((batch, index) => ({ ...batch, id: index + 1 })),
  );

  protected readonly pageSizes = [10, 25, 50];
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly search = signal('');
  protected readonly module = signal<string | null>(null);
  protected readonly status = signal<ImportBatchStatus | null>(null);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(10);

  /** The modules found in the history, by name. */
  protected readonly moduleOptions = computed(() => {
    const names = new Map<string, string>();
    for (const r of this.rows())
      names.set(r.moduleCode, moduleDisplayName(r.moduleCode, r.moduleLabel));
    return [...names]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  protected readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const module = this.module();
    const status = this.status();
    return this.rows().filter(
      (r) =>
        (!module || r.moduleCode === module) &&
        (!status || r.status === status) &&
        (!term ||
          r.fileName.toLowerCase().includes(term) ||
          moduleDisplayName(r.moduleCode, r.moduleLabel).toLowerCase().includes(term) ||
          r.uploadedBy.toLowerCase().includes(term)),
    );
  });

  protected readonly pageRows = computed(() =>
    pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title, over the whole history. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const rows = this.rows();
    const count = (status: ImportBatchStatus) => rows.filter((r) => r.status === status).length;
    return [
      { label: 'Total imports', value: rows.length, tone: 'primary', filter: 'all' },
      { label: 'Completed', value: count('Completed'), tone: 'success', filter: 'Completed' },
      {
        label: 'With errors',
        value: count('CompletedWithErrors'),
        tone: 'warning',
        filter: 'CompletedWithErrors',
      },
      { label: 'Failed', value: count('Failed'), tone: 'danger', filter: 'Failed' },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(
    () => (this.module() ? 1 : 0) + (this.status() ? 1 : 0),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const module = this.module();
    const status = this.status();
    if (module) {
      const label = this.moduleOptions().find((o) => o.value === module)?.label ?? module;
      chips.push({ key: 'module', name: 'Module', label });
    }
    if (status) chips.push({ key: 'status', name: 'Status', label: BATCH_STATUS_LABELS[status] });
    return chips;
  });

  protected readonly columns: TableColumn<Row>[] = [
    {
      key: 'uploadedAt',
      header: 'Uploaded',
      nowrap: true,
      value: (r) =>
        new Date(r.uploadedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }),
    },
    {
      key: 'moduleLabel',
      header: 'Module',
      value: (r) => moduleDisplayName(r.moduleCode, r.moduleLabel),
    },
    { key: 'fileName', header: 'File', hideBelow: 'md' },
    {
      key: 'strategy',
      header: 'Strategy',
      hideBelow: 'lg',
      value: (r) => IMPORT_STRATEGY_LABELS[r.strategy],
    },
    {
      key: 'mode',
      header: 'Mode',
      hideBelow: 'lg',
      value: (r) => (r.mode ? IMPORT_MODE_LABELS[r.mode] : '—'),
    },
    {
      key: 'status',
      header: 'Status',
      type: 'status',
      value: (r) => BATCH_STATUS_LABELS[r.status],
    },
    { key: 'totalRows', header: 'Rows', type: 'number', align: 'end', hideBelow: 'sm' },
    { key: 'successRows', header: 'Imported', type: 'number', align: 'end', hideBelow: 'sm' },
    {
      key: 'notImported',
      header: 'Not imported',
      type: 'number',
      align: 'end',
      hideBelow: 'md',
      value: (r) => (r.status === 'Validated' ? null : r.skippedRows + r.failedRows),
    },
    { key: 'uploadedBy', header: 'By', hideBelow: 'lg' },
  ];

  protected readonly actions: TableAction<Row>[] = [
    { id: 'view', label: 'View details', icon: 'visibility' },
    {
      id: 'report',
      label: 'Download report',
      icon: 'download',
      visible: (r) => r.invalidRows > 0 || r.failedRows > 0 || r.skippedRows > 0,
    },
  ];
  protected readonly rowLabel = (r: Row) =>
    `${moduleDisplayName(r.moduleCode, r.moduleLabel)} import ${r.fileName}`;

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected setModule(value: string | null): void {
    this.module.set(value);
    this.pageIndex.set(0);
  }

  protected setStatus(value: ImportBatchStatus | null): void {
    this.status.set(value);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as ImportBatchStatus));
  }

  protected removeChip(key: string): void {
    if (key === 'module') this.setModule(null);
    if (key === 'status') this.setStatus(null);
  }

  /** "Clear all" (the drawer's and the chips'): the Module and Status filters; the search stays. */
  protected clearDrawer(): void {
    this.setModule(null);
    this.setStatus(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected onAction(event: TableActionEvent<Row>): void {
    if (event.action === 'view') this.view(event.row);
    else if (event.action === 'report') {
      this.api.getErrorReport(event.row.batchId).subscribe({
        next: (file) => downloadFile(file),
        error: (error: unknown) => this.toast.error(error),
      });
    }
  }

  protected view(row: Row): void {
    this.dialog.open(BatchDetailsDialogComponent, {
      data: { batchId: row.batchId },
      width: '760px',
      maxWidth: '96vw',
    });
  }
}
