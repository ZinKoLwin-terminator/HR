import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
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
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { PrintHeaderComponent } from '../../../shared/components/print/print-header.component';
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

const STATUS_TABS: { value: RecordStatus | null; label: string }[] = [
  { value: null, label: 'All' },
  { value: 'Active', label: 'Active' },
  { value: 'Inactive', label: 'Inactive' },
];

/**
 * KPI categories (`kpi-setup`): the groups KPI templates belong to. Categories are few, so the
 * page reads them all with the KPI templates and filters in the browser; that gives each row
 * its KPI count without a server change.
 */
@Component({
  selector: 'app-kpi-categories-page',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    EmptyStateComponent,
    PageHeaderComponent,
    PrintHeaderComponent,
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

  protected readonly tabs = STATUS_TABS;
  protected readonly status = signal<RecordStatus | null>(null);
  protected readonly search = signal('');

  /** Rows matching the search, before the status tab (for the tab counts). */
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

  /** "27 active KPIs in 10 active categories": over every category, not the filtered list. */
  protected readonly summary = computed(() => {
    const rows = this.rows();
    if (!this.kpisKnown() || rows.length === 0) return '';
    const active = rows.filter((r) => r.category.status === 'Active');
    const kpis = active.reduce((sum, r) => sum + r.activeKpis, 0);
    return `${kpis} active KPI${kpis === 1 ? '' : 's'} in ${active.length} active categor${
      active.length === 1 ? 'y' : 'ies'
    }`;
  });

  protected countFor(value: RecordStatus | null): number {
    const c = this.counts();
    return value ? c[value] : c.all;
  }

  /** Prints the list as filtered on screen (the print styles drop buttons and the toolbar). */
  protected print(): void {
    this.printer.print();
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
