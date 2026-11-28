import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { Router, RouterLink } from '@angular/router';
import { catchError, filter, forkJoin, map, of } from 'rxjs';
import { Branch, Department } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  BranchDataService,
  DepartmentDataService,
} from '../../../core/services/data/organization-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { readAllPages } from '../../../shared/utilities/paged-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { companyInitials, joinLabels } from '../companies/company-fields';
import { OrganizationLookupService, nameMap } from '../organization-lookups';

const TABS = ['overview', 'departments'] as const;
/** Most departments one branch page lists. */
const DEPARTMENT_CAP = 500;

/** Optional branch details worth filling in; the page nudges when they are blank. */
const OPTIONAL_DETAILS: readonly { key: keyof Branch; label: string }[] = [
  { key: 'address', label: 'address' },
  { key: 'email', label: 'email' },
  { key: 'phone', label: 'phone' },
  { key: 'managerEmployeeId', label: 'branch manager' },
];

/** One branch: overview of its details and the departments under it. */
@Component({
  selector: 'app-branch-detail',
  imports: [
    AppDatePipe,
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
  ],
  templateUrl: './branch-detail.component.html',
  // Shared with the company page, so both record pages look the same.
  styleUrl: '../record-detail.scss',
})
export class BranchDetailComponent {
  private readonly branchesApi = inject(BranchDataService);
  private readonly departmentsApi = inject(DepartmentDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);

  /** `:id` route parameter. */
  readonly id = input.required<string>();
  /** Optional `?tab=departments`. */
  readonly tab = input<string>();

  protected readonly branchId = computed(() => Number(this.id()));
  protected readonly tabIndex = computed(() =>
    Math.max(0, TABS.indexOf((this.tab() ?? 'overview') as (typeof TABS)[number])),
  );

  protected readonly canEdit = computed(() => this.permissions.can('organization:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('organization:Delete'));
  private readonly canSeeEmployees = computed(() => this.permissions.can('employees:View'));

  protected readonly branch = rxResource({
    params: () => ({ id: this.branchId() }),
    stream: ({ params }) => this.branchesApi.getById(params.id),
  });

  /** Names around the branch: its company, people, and every branch code (for the edit form). */
  protected readonly context = rxResource({
    stream: () =>
      forkJoin({
        org: this.lookupService.organization(),
        employees: this.lookupService.employeeRefs(),
      }),
  });

  /** Every department of the branch. */
  protected readonly departmentData = rxResource({
    params: () => ({ id: this.branchId() }),
    stream: ({ params }) =>
      readAllPages(
        (r) => this.departmentsApi.query(r),
        { filters: { branchId: params.id }, sort: { active: 'name', direction: 'asc' } },
        DEPARTMENT_CAP,
      ).pipe(
        map((r) => r.items),
        catchError(() => of(null)),
      ),
  });

  protected readonly branchValue = computed(() => safeValue(this.branch) ?? null);
  protected readonly initials = computed(() => companyInitials(this.branchValue()?.name ?? ''));

  /** The branch's company (id, code, name), once both are loaded. */
  protected readonly company = computed(() => {
    const b = this.branchValue();
    const org = safeValue(this.context)?.org;
    const found = b && org?.companies.find((c) => c.id === b.companyId);
    return found ? { id: found.id, code: found.code, name: found.name } : null;
  });

  protected readonly managerName = computed(() => {
    const b = this.branchValue();
    if (!b || b.managerEmployeeId === null) return null;
    const people = safeValue(this.context)?.employees ?? [];
    return nameMap(people, (e) => e.displayName)(b.managerEmployeeId);
  });

  protected readonly missing = computed(() => {
    const b = this.branchValue();
    if (!b) return [];
    return OPTIONAL_DETAILS.filter((d) => {
      const value = b[d.key];
      return value === null || value === undefined || String(value).trim() === '';
    });
  });
  protected readonly missingText = computed(() => joinLabels(this.missing().map((m) => m.label)));

  protected readonly departments = computed<Department[]>(
    () => safeValue(this.departmentData) ?? [],
  );
  protected readonly activeDepartments = computed(
    () => this.departments().filter((d) => d.status === 'Active').length,
  );
  protected readonly departmentsFailed = computed(
    () => !this.departmentData.isLoading() && safeValue(this.departmentData) === null,
  );

  protected readonly search = signal('');
  protected readonly visibleDepartments = computed(() => {
    const term = this.search().trim().toLowerCase();
    const rows = this.departments();
    if (!term) return rows;
    return rows.filter((d) =>
      [d.code, d.name, d.costCenter].some((v) => v?.toLowerCase().includes(term)),
    );
  });

  protected readonly departmentColumns = computed<TableColumn<Department>[]>(() => {
    const people = safeValue(this.context)?.employees ?? [];
    const head = nameMap(people, (e) => e.displayName);
    return [
      { key: 'code', header: 'Code', type: 'code', width: '110px', nowrap: true },
      { key: 'name', header: 'Department', subtitle: (d) => d.description || null },
      ...(this.canSeeEmployees()
        ? [
            {
              key: 'headEmployeeId',
              header: 'Head',
              hideBelow: 'md' as const,
              value: (d: Department) =>
                d.headEmployeeId === null ? 'Not assigned' : head(d.headEmployeeId),
            },
          ]
        : []),
      { key: 'costCenter', header: 'Cost center', hideBelow: 'lg', nowrap: true },
      { key: 'status', header: 'Status', type: 'status' },
    ];
  });
  protected readonly departmentLabel = (d: Department) => d.name;

  protected onTab(index: number): void {
    this.router.navigate([], {
      queryParams: { tab: TABS[index] === 'overview' ? null : TABS[index] },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected showDepartments(): void {
    this.onTab(TABS.indexOf('departments'));
  }

  // ---- Branch actions -------------------------------------------------------

  protected setStatus(status: 'Active' | 'Inactive'): void {
    const b = this.branchValue();
    if (!b) return;
    const run = () =>
      this.branchesApi.update(b.id, { status } as Partial<Branch>).subscribe({
        next: () => {
          this.toast.success(
            `Branch "${b.name}" ${status === 'Active' ? 'activated' : 'deactivated'}.`,
          );
          this.branch.reload();
        },
        error: (error: unknown) => this.toast.error(error),
      });
    if (status === 'Active') {
      run();
      return;
    }
    this.confirm
      .confirm({
        title: 'Deactivate branch?',
        message: `"${b.name}" will no longer be offered for new employees. You can activate it again later.`,
        confirmText: 'Deactivate',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(run);
  }

  protected deleteBranch(): void {
    const b = this.branchValue();
    if (!b) return;
    this.confirm
      .confirmDelete('Branch', b.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.branchesApi.delete(b.id).subscribe({
          next: () => {
            this.toast.success(`Branch "${b.name}" deleted.`);
            this.router.navigate(['/organization/branches']);
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }
}
