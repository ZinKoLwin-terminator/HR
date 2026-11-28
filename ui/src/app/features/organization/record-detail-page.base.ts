import { Directive, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { Router, RouterLink } from '@angular/router';
import { catchError, filter, of } from 'rxjs';
import { UpdateModel } from '../../core/models/common.models';
import { ConfirmDialogService } from '../../core/services/confirm-dialog.service';
import { CrudDataService } from '../../core/services/data/crud-data.service';
import { PermissionService } from '../../core/services/permission.service';
import { UiNotificationService } from '../../core/services/ui-notification.service';
import { DataTableComponent } from '../../shared/components/data-table/data-table.component';
import { EmptyStateComponent } from '../../shared/components/empty-state/empty-state.component';
import { SearchFieldComponent } from '../../shared/components/search-field/search-field.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../shared/utilities/resource-value';
import { companyInitials, joinLabels } from './companies/company-fields';
import { OrgLookups, OrganizationLookupService } from './organization-lookups';
import { RecordDetailView, RecordMeta, RelatedLoader, StatusRecord } from './record-pages.models';

const TABS = ['overview', 'related'] as const;

/** What `record-detail-page.html` needs; subclasses pass it as their `imports`. */
export const RECORD_DETAIL_IMPORTS = [
  RouterLink,
  MatButtonModule,
  MatIconModule,
  MatMenuModule,
  MatProgressBarModule,
  MatTabsModule,
  DataTableComponent,
  EmptyStateComponent,
  SearchFieldComponent,
  StatusBadgeComponent,
];

/**
 * Detail page of an organization record (department, section, position): a header with
 * Activate / Deactivate / Delete and Edit, an Overview tab of cards with a summary sidebar, and a
 * tab listing the record's children. Subclasses describe the record; the shared template
 * (`record-detail-page.html`) and styles (`record-detail.scss`) lay it out like the company page.
 */
@Directive()
export abstract class RecordDetailPageBase<T extends StatusRecord, R extends StatusRecord> {
  protected abstract readonly service: CrudDataService<T>;
  protected abstract readonly meta: RecordMeta;
  /** What to show, from the record and the organization lookups. */
  protected abstract view(record: T, lookups: OrgLookups): RecordDetailView<R>;
  /** Loads the record's children for the second tab; none when absent. */
  protected readonly loadRelated?: RelatedLoader<R>;

  private readonly lookupService = inject(OrganizationLookupService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  protected readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);

  /** `:id` route parameter. */
  readonly id = input.required<string>();
  /** Optional `?tab=related`. */
  readonly tab = input<string>();

  protected readonly recordId = computed(() => Number(this.id()));
  protected readonly tabIndex = computed(() =>
    Math.max(0, TABS.indexOf((this.tab() ?? 'overview') as (typeof TABS)[number])),
  );

  protected readonly canEdit = computed(() => this.permissions.can('organization:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('organization:Delete'));
  /** Whether the role may read employees, so people can be named (employees:View). */
  protected readonly canSeeEmployees = computed(() => this.permissions.can('employees:View'));

  protected readonly record = rxResource({
    params: () => ({ id: this.recordId() }),
    stream: ({ params }) => this.service.getById(params.id),
  });
  protected readonly lookups = rxResource({ stream: () => this.lookupService.load() });
  protected readonly relatedData = rxResource({
    params: () => ({ id: this.recordId() }),
    stream: ({ params }) =>
      this.loadRelated ? this.loadRelated(params.id).pipe(catchError(() => of(null))) : of([]),
  });

  protected readonly current = computed(() => safeValue(this.record) ?? null);
  protected readonly details = computed(() => {
    const record = this.current();
    const lookups = safeValue(this.lookups);
    return record && lookups ? this.view(record, lookups) : null;
  });
  protected readonly initials = computed(() => companyInitials(this.details()?.name ?? ''));
  protected readonly missingText = computed(() => joinLabels(this.details()?.missing ?? []));
  protected readonly editLink = computed(() => [this.meta.listRoute, this.recordId(), 'edit']);

  protected readonly related = computed<R[]>(() => safeValue(this.relatedData) ?? []);
  protected readonly activeRelated = computed(
    () => this.related().filter((r) => r.status === 'Active').length,
  );
  protected readonly relatedFailed = computed(
    () => !this.relatedData.isLoading() && safeValue(this.relatedData) === null,
  );

  protected readonly search = signal('');
  protected readonly visibleRelated = computed(() => {
    const list = this.details()?.related;
    const term = this.search().trim().toLowerCase();
    const rows = this.related();
    if (!list || !term) return rows;
    return rows.filter((r) =>
      list.searchText(r).some((v) => (v ?? '').toLowerCase().includes(term)),
    );
  });

  /** "3 sections" / "1 section". */
  protected countOf(n: number, singular: string): string {
    return `${n} ${singular}${n === 1 ? '' : 's'}`;
  }

  protected onTab(index: number): void {
    this.router.navigate([], {
      queryParams: { tab: TABS[index] === 'overview' ? null : TABS[index] },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected showRelated(): void {
    this.onTab(TABS.indexOf('related'));
  }

  protected openRelated(row: R): void {
    const link = this.details()?.related?.rowLink?.(row);
    if (link) this.router.navigate(link);
  }

  protected setStatus(status: 'Active' | 'Inactive'): void {
    const record = this.current();
    const name = this.details()?.name ?? '';
    if (!record) return;
    const label = this.meta.label;
    const run = () =>
      this.service.update(record.id, { status } as unknown as UpdateModel<T>).subscribe({
        next: () => {
          this.toast.success(
            `${label} "${name}" ${status === 'Active' ? 'activated' : 'deactivated'}.`,
          );
          this.record.reload();
        },
        error: (error: unknown) => this.toast.error(error),
      });
    if (status === 'Active') {
      run();
      return;
    }
    this.confirm
      .confirm({
        title: `Deactivate ${label.toLowerCase()}?`,
        message: `"${name}" will no longer be offered for new records. You can activate it again later.`,
        confirmText: 'Deactivate',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(run);
  }

  protected deleteRecord(): void {
    const record = this.current();
    const name = this.details()?.name ?? '';
    if (!record) return;
    this.confirm
      .confirmDelete(this.meta.label, name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.service.delete(record.id).subscribe({
          next: () => {
            this.toast.success(`${this.meta.label} "${name}" deleted.`);
            this.router.navigate([this.meta.listRoute]);
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }
}
