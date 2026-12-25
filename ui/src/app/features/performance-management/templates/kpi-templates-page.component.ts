import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { catchError, filter, forkJoin, map, of } from 'rxjs';
import { RecordStatus } from '../../../core/models/common.models';
import { KpiCategory, KpiScoringMethod, KpiTemplate } from '../../../core/models/kpi.models';
import { DepartmentRef } from '../../../core/models/organization.models';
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
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { categoryTone } from '../categories/kpi-category-view';
import {
  KpiTemplateDetailsData,
  KpiTemplateDetailsDialogComponent,
  KpiTemplateDetailsResult,
} from './kpi-template-details-dialog.component';
import {
  KpiTemplateFormData,
  KpiTemplateFormDialogComponent,
  KpiTemplateFormResult,
} from './kpi-template-form-dialog.component';
import {
  METHOD_CHOICES,
  matchesTemplateSearch,
  num,
  scoringSummary,
  targetText,
} from './kpi-template-view';

/** Rows per page at first. */
const PAGE_SIZE = 10;

/** A template with what the list shows of it. */
interface TemplateRow {
  template: KpiTemplate;
  categoryName: string;
  categoryTone: string;
  departmentName: string;
  scoring: ReturnType<typeof scoringSummary>;
  target: string;
}

/**
 * KPI templates (`kpi-setup`): reusable KPI definitions. A scorecard copies one when it is
 * assigned, so later edits never change a running plan. Templates are few, so the page reads
 * them all and filters in the browser.
 */
@Component({
  selector: 'app-kpi-templates-page',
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
  ],
  templateUrl: './kpi-templates-page.component.html',
  styleUrl: './kpi-templates-page.component.scss',
})
export class KpiTemplatesPageComponent {
  private readonly templatesApi = inject(KpiTemplateDataService);
  private readonly categoriesApi = inject(KpiCategoryDataService);
  private readonly lookups = inject(OrganizationLookupService);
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
        templates: this.templatesApi.getAll(),
        // Without the names the list still works: they show as "#id".
        categories: this.categoriesApi.getAll().pipe(catchError(() => of([] as KpiCategory[]))),
        departments: this.lookups.organization().pipe(
          map((o) => o.departments),
          catchError(() => of([] as DepartmentRef[])),
        ),
      }),
  });

  protected readonly loaded = computed(() => safeValue(this.data) ?? null);
  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  protected readonly rows = computed<TemplateRow[]>(() => {
    const l = this.loaded();
    if (!l) return [];
    const categories = new Map(l.categories.map((c) => [c.id, c]));
    const departments = new Map(l.departments.map((d) => [d.id, d.name]));
    return [...l.templates]
      .sort(
        (a, b) =>
          Number(b.status === 'Active') - Number(a.status === 'Active') ||
          a.name.localeCompare(b.name),
      )
      .map((template) => {
        const category = categories.get(template.categoryId);
        return {
          template,
          categoryName: category?.name ?? `#${template.categoryId}`,
          categoryTone: categoryTone(category?.code ?? String(template.categoryId)),
          departmentName:
            template.departmentId === null
              ? 'All departments'
              : (departments.get(template.departmentId) ?? `#${template.departmentId}`),
          scoring: scoringSummary(template),
          target: targetText(template),
        };
      });
  });

  protected readonly statusOptions: RecordStatus[] = ['Active', 'Inactive'];
  protected readonly status = signal<RecordStatus | null>(null);
  protected readonly methods = METHOD_CHOICES;
  protected readonly method = signal<KpiScoringMethod | null>(null);
  protected readonly categoryId = signal<number | null>(null);
  protected readonly search = signal('');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly num = num;

  /** Categories that have templates, by name, for the filter. */
  protected readonly categoryOptions = computed(() => {
    const used = new Set(this.rows().map((r) => r.template.categoryId));
    return (this.loaded()?.categories ?? [])
      .filter((c) => used.has(c.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  /** Rows matching the search, status and category, before the method (for the method choices' counts). */
  private readonly narrowed = computed(() => {
    const category = this.categoryId();
    const status = this.status();
    return this.rows().filter(
      (r) =>
        (!status || r.template.status === status) &&
        matchesTemplateSearch(r.template, this.search()) &&
        (category === null || r.template.categoryId === category),
    );
  });
  protected readonly visible = computed(() => {
    const method = this.method();
    return method
      ? this.narrowed().filter((r) => r.template.scoringMethod === method)
      : this.narrowed();
  });

  protected readonly paged = computed(() =>
    this.printer.printingAll()
      ? this.visible()
      : pageSlice(this.visible(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title, over every template (not the filtered list). */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const l = this.loaded();
    const rows = this.rows();
    const active = rows.filter((r) => r.template.status === 'Active').length;
    return [
      { label: 'Total templates', value: l ? rows.length : null, tone: 'primary', filter: 'all' },
      { label: 'Active', value: l ? active : null, tone: 'success', filter: 'Active' },
      {
        label: 'Inactive',
        value: l ? rows.length - active : null,
        tone: 'neutral',
        filter: 'Inactive',
      },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(
    () => (this.status() ? 1 : 0) + (this.method() ? 1 : 0) + (this.categoryId() !== null ? 1 : 0),
  );
  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const status = this.status();
    if (status) chips.push({ key: 'status', name: 'Status', label: status });
    const method = this.methods.find((m) => m.value === this.method());
    if (method) chips.push({ key: 'method', name: 'Scoring method', label: method.label });
    const category = this.categoryOptions().find((c) => c.id === this.categoryId());
    if (category) chips.push({ key: 'category', name: 'Category', label: category.name });
    return chips;
  });

  protected setStatus(status: RecordStatus | null): void {
    this.status.set(status);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setStatus(value === null || value === 'all' ? null : (value as RecordStatus));
  }

  protected setMethod(method: KpiScoringMethod | null): void {
    this.method.set(method);
    this.pageIndex.set(0);
  }

  protected setCategory(id: number | null): void {
    this.categoryId.set(id);
    this.pageIndex.set(0);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'status') this.setStatus(null);
    if (key === 'method') this.setMethod(null);
    if (key === 'category') this.setCategory(null);
  }

  protected clearFilters(): void {
    this.setStatus(null);
    this.setMethod(null);
    this.setCategory(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected countFor(method: KpiScoringMethod | null): number {
    const rows = this.narrowed();
    return method ? rows.filter((r) => r.template.scoringMethod === method).length : rows.length;
  }

  protected print(): void {
    this.printer.printAllRows();
  }

  protected printSubtitle(): string {
    const parts: string[] = [];
    if (this.status()) parts.push(`Status: ${this.status()}`);
    const method = this.methods.find((m) => m.value === this.method());
    if (method) parts.push(`Scoring: ${method.label}`);
    const category = this.categoryOptions().find((c) => c.id === this.categoryId());
    if (category) parts.push(`Category: ${category.name}`);
    if (this.search().trim()) parts.push(`Search: "${this.search().trim()}"`);
    return parts.join(' · ');
  }

  protected openDetails(row: TemplateRow): void {
    const data: KpiTemplateDetailsData = {
      template: row.template,
      categoryName: row.categoryName,
      departmentName: row.departmentName,
      canEdit: this.canEdit,
    };
    this.dialog
      .open<KpiTemplateDetailsDialogComponent, KpiTemplateDetailsData, KpiTemplateDetailsResult>(
        KpiTemplateDetailsDialogComponent,
        { data, width: '980px', maxWidth: '96vw', autoFocus: 'dialog' },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(row.template);
      });
  }

  protected openForm(template?: KpiTemplate): void {
    const l = this.loaded();
    const data: KpiTemplateFormData = {
      template: template ?? null,
      others: (l?.templates ?? []).filter((t) => t.id !== template?.id),
      categories: l?.categories ?? [],
      departments: l?.departments ?? [],
      canDelete: this.canDelete,
    };
    this.dialog
      .open<KpiTemplateFormDialogComponent, KpiTemplateFormData, KpiTemplateFormResult>(
        KpiTemplateFormDialogComponent,
        {
          data,
          width: '1160px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is KpiTemplateFormResult => !!result))
      .subscribe((result) => {
        if (result.action === 'deleted') {
          this.toast.success(`Template "${result.name}" deleted.`);
        } else {
          const t = result.template;
          this.toast.success(
            `Template "${t.code} ${t.name}" ${template ? 'updated' : 'created'} successfully.`,
          );
        }
        this.data.reload();
      });
  }
}
