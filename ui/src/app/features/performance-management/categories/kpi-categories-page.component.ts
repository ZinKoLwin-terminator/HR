import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router } from '@angular/router';
import { catchError, filter, forkJoin, of } from 'rxjs';
import { RecordStatus } from '../../../core/models/common.models';
import { KpiTemplate } from '../../../core/models/kpi.models';
import {
  KpiCategoryDataService,
  KpiTemplateDataService,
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
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  KpiCategoryDetailsData,
  KpiCategoryDetailsDialogComponent,
  KpiCategoryDetailsResult,
} from './kpi-category-details-dialog.component';
import {
  KpiCategoryFormData,
  KpiCategoryFormDialogComponent,
  KpiCategoryFormResult,
} from './kpi-category-form-dialog.component';
import { KpiCategoryIconComponent } from './kpi-category-icon.component';
import { CategoryRow, categoryRows, matchesSearch } from './kpi-category-view';

/** The Status filter's choices ("All" is the empty choice). */
const STATUS_OPTIONS: RecordStatus[] = ['Active', 'Inactive'];
/** Rows per page at first. */
const PAGE_SIZE = 10;

/**
 * KPI categories (`kpi-setup`): the groups KPI templates belong to. Categories are few, so the
 * page reads them all with the KPI templates and filters in the browser; that gives each row
 * its KPI count without a server change.
 */
@Component({
  selector: 'app-kpi-categories-page',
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
    SearchFieldComponent,
    StatusBadgeComponent,
    KpiCategoryIconComponent,
  ],
  templateUrl: './kpi-categories-page.component.html',
  styleUrl: './kpi-categories-page.component.scss',
})
export class KpiCategoriesPageComponent {
  private readonly categoriesApi = inject(KpiCategoryDataService);
  private readonly templatesApi = inject(KpiTemplateDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);
  private readonly router = inject(Router);

  protected readonly canCreate = this.permissions.can('kpi-setup:Create');
  protected readonly canEdit = this.permissions.can('kpi-setup:Edit');
  protected readonly canDelete = this.permissions.can('kpi-setup:Delete');

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({
        categories: this.categoriesApi.getAll(),
        // Without the KPI templates the list still works; the KPI figures show as unknown.
        kpis: this.templatesApi.getAll().pipe(catchError(() => of(null as KpiTemplate[] | null))),
      }),
  });

  protected readonly loaded = computed(() => safeValue(this.data) ?? null);
  protected readonly kpisKnown = computed(() => this.loaded()?.kpis != null);
  protected readonly rows = computed<CategoryRow[]>(() => {
    const l = this.loaded();
    return l ? categoryRows(l.categories, l.kpis ?? []) : [];
  });
  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly status = signal<RecordStatus | null>(null);
  protected readonly search = signal('');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);

  /** Rows matching the search, before the status (for the Status choices' counts). */
  private readonly searched = computed(() =>
    this.rows().filter((r) => matchesSearch(r.category, this.search())),
  );
  protected readonly counts = computed(() => {
    const rows = this.searched();
    const active = rows.filter((r) => r.category.status === 'Active').length;
    return { all: rows.length, Active: active, Inactive: rows.length - active };
  });
  protected readonly visible = computed(() => {
    const status = this.status();
    return status ? this.searched().filter((r) => r.category.status === status) : this.searched();
  });
  protected readonly paged = computed(() =>
    this.printer.printingAll()
      ? this.visible()
      : pageSlice(this.visible(), this.pageIndex(), this.pageSize()),
  );

  /**
   * Counts beside the title, over every category (not the filtered list): the categories, how
   * many are active, and the active KPIs in the active categories.
   */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const l = this.loaded();
    const rows = this.rows();
    const active = rows.filter((r) => r.category.status === 'Active');
    const items: ListSummaryItem[] = [
      { label: 'Total categories', value: l ? rows.length : null, tone: 'primary', filter: 'all' },
      { label: 'Active', value: l ? active.length : null, tone: 'success', filter: 'Active' },
      {
        label: 'Inactive',
        value: l ? rows.length - active.length : null,
        tone: 'neutral',
        filter: 'Inactive',
      },
    ];
    if (l && this.kpisKnown()) {
      const kpis = active.reduce((sum, r) => sum + r.activeKpis, 0);
      items.push({
        label: 'Active KPIs',
        value: kpis,
        tone: 'info',
        hint: 'Active KPI templates in the active categories',
      });
    }
    return items;
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(() => (this.status() ? 1 : 0));
  protected readonly chips = computed<FilterChip[]>(() => {
    const status = this.status();
    return status ? [{ key: 'status', name: 'Status', label: status }] : [];
  });

  protected setStatus(status: RecordStatus | null): void {
    this.status.set(status);
    this.pageIndex.set(0);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'status') this.setStatus(null);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as RecordStatus));
  }

  protected clearFilters(): void {
    this.setStatus(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** Prints the page of the list shown (the print styles drop buttons and the toolbar). */
  protected print(): void {
    this.printer.printAllRows();
  }

  protected printSubtitle(): string {
    const parts: string[] = [];
    if (this.status()) parts.push(`Status: ${this.status()}`);
    if (this.search().trim()) parts.push(`Search: "${this.search().trim()}"`);
    return parts.join(' · ');
  }

  protected openDetails(row: CategoryRow): void {
    const data: KpiCategoryDetailsData = {
      row,
      kpisKnown: this.kpisKnown(),
      canEdit: this.canEdit,
      canAddKpi: this.canCreate && row.category.status === 'Active',
    };
    this.dialog
      .open<KpiCategoryDetailsDialogComponent, KpiCategoryDetailsData, KpiCategoryDetailsResult>(
        KpiCategoryDetailsDialogComponent,
        { data, width: '920px', maxWidth: '96vw', autoFocus: 'dialog' },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(row);
        if (result === 'add-kpi') this.router.navigate(['/performance/templates']);
      });
  }

  protected openForm(row?: CategoryRow): void {
    const data: KpiCategoryFormData = {
      row: row ?? null,
      others: this.rows()
        .map((r) => r.category)
        .filter((c) => c.id !== row?.category.id),
      canDelete: this.canDelete,
    };
    this.dialog
      .open<KpiCategoryFormDialogComponent, KpiCategoryFormData, KpiCategoryFormResult>(
        KpiCategoryFormDialogComponent,
        {
          data,
          width: '900px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is KpiCategoryFormResult => !!result))
      .subscribe((result) => {
        if (result.action === 'deleted') {
          this.toast.success(`Category "${result.name}" deleted.`);
        } else {
          const before = row?.category.status;
          const after = result.category.status;
          const verb = !row
            ? 'created successfully'
            : before !== after
              ? after === 'Active'
                ? 'updated and activated'
                : 'updated and deactivated'
              : 'updated successfully';
          this.toast.success(`Category "${result.category.name}" ${verb}.`);
        }
        this.data.reload();
      });
  }
}
