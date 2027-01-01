import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import { catchError, filter, finalize, forkJoin, map, of } from 'rxjs';
import { Branch, Company } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  BranchDataService,
  CompanyDataService,
} from '../../../core/services/data/organization-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import {
  TableAction,
  TableActionEvent,
  TableColumn,
} from '../../../shared/components/data-table/data-table.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { logoFileProblem } from '../../../shared/utilities/logo-file.util';
import { readAllPages } from '../../../shared/utilities/paged-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  BranchFormDialogComponent,
  BranchFormDialogData,
} from '../branches/branch-form-dialog.component';
import { OrganizationLookupService, nameMap } from '../organization-lookups';
import { companyInitials, joinLabels, missingDetails } from './company-fields';

const TABS = ['overview', 'branches'] as const;
/** Most branches one company page lists. */
const BRANCH_CAP = 500;

/** Initials of a person's name for the small avatar in the Manager column. */
function personInitials(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w));
  return (
    words
      .slice(-2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?'
  );
}

/** One company: overview of its details and the branches under it. */
@Component({
  selector: 'app-company-detail',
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
  templateUrl: './company-detail.component.html',
  // Shared with the branch page, so both record pages look the same.
  styleUrl: '../record-detail.scss',
})
export class CompanyDetailComponent {
  private readonly companies = inject(CompanyDataService);
  private readonly branchesApi = inject(BranchDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);

  /** `:id` route parameter. */
  readonly id = input.required<string>();
  /** Optional `?tab=branches`. */
  readonly tab = input<string>();

  protected readonly companyId = computed(() => Number(this.id()));
  protected readonly tabIndex = computed(() =>
    Math.max(0, TABS.indexOf((this.tab() ?? 'overview') as (typeof TABS)[number])),
  );

  protected readonly canEdit = computed(() => this.permissions.can('organization:Edit'));
  protected readonly canCreate = computed(() => this.permissions.can('organization:Create'));
  protected readonly canDelete = computed(() => this.permissions.can('organization:Delete'));
  private readonly canSeeEmployees = computed(() => this.permissions.can('employees:View'));

  protected readonly company = rxResource({
    params: () => ({ id: this.companyId() }),
    stream: ({ params }) => this.companies.getById(params.id),
  });

  /** Every branch of the company, with the names needed to show and edit them. */
  protected readonly branchData = rxResource({
    params: () => ({ id: this.companyId() }),
    stream: ({ params }) =>
      forkJoin({
        branches: readAllPages(
          (r) => this.branchesApi.query(r),
          { filters: { companyId: params.id }, sort: { active: 'name', direction: 'asc' } },
          BRANCH_CAP,
        ).pipe(map((r) => r.items)),
        employees: this.lookupService.employeeRefs(),
        allCodes: this.lookupService
          .organization()
          .pipe(map((o) => o.branches.map((b) => b.code.toUpperCase()))),
      }).pipe(catchError(() => of(null))),
  });

  protected readonly companyValue = computed(() => safeValue(this.company) ?? null);
  protected readonly initials = computed(() => companyInitials(this.companyValue()?.name ?? ''));

  protected readonly missing = computed(() => {
    const c = this.companyValue();
    return c ? missingDetails(c) : [];
  });
  protected readonly missingText = computed(() => joinLabels(this.missing().map((m) => m.label)));

  protected readonly branches = computed<Branch[]>(
    () => safeValue(this.branchData)?.branches ?? [],
  );
  protected readonly activeBranches = computed(
    () => this.branches().filter((b) => b.status === 'Active').length,
  );
  protected readonly branchesFailed = computed(
    () => !this.branchData.isLoading() && safeValue(this.branchData) === null,
  );

  protected readonly search = signal('');
  /** Id of the branch added last, flagged "New" in the list until the page is left. */
  protected readonly newBranchId = signal<number | null>(null);

  protected readonly visibleBranches = computed(() => {
    const term = this.search().trim().toLowerCase();
    const rows = this.branches();
    if (!term) return rows;
    return rows.filter((b) =>
      [b.code, b.name, b.city, b.type].some((v) => v?.toLowerCase().includes(term)),
    );
  });

  private readonly managerName = computed(() => {
    const names = nameMap(safeValue(this.branchData)?.employees ?? [], (e) => e.displayName);
    return (id: number | null) => (id === null ? 'Not assigned' : names(id));
  });

  protected readonly branchColumns = computed<TableColumn<Branch>[]>(() => {
    const manager = this.managerName();
    const isNew = this.newBranchId();
    return [
      { key: 'code', header: 'Code', type: 'code', width: '110px', nowrap: true },
      {
        key: 'name',
        header: 'Branch',
        subtitle: (b) => (b.id === isNew ? `${b.type} · New` : b.type),
      },
      { key: 'city', header: 'City', hideBelow: 'sm' },
      ...(this.canSeeEmployees()
        ? [
            {
              key: 'managerEmployeeId',
              header: 'Manager',
              hideBelow: 'md' as const,
              value: (b: Branch) => manager(b.managerEmployeeId),
              badge: (b: Branch) =>
                b.managerEmployeeId === null ? '—' : personInitials(manager(b.managerEmployeeId)),
            },
          ]
        : []),
      { key: 'openedDate', header: 'Opened', type: 'date', hideBelow: 'lg', nowrap: true },
      { key: 'status', header: 'Status', type: 'status' },
    ];
  });

  protected readonly branchActions = computed<TableAction<Branch>[]>(() => {
    const list: TableAction<Branch>[] = [{ id: 'view', label: 'View details', icon: 'visibility' }];
    if (!this.canEdit()) return list;
    list.push(
      { id: 'edit', label: 'Edit', icon: 'edit' },
      {
        id: 'activate',
        label: 'Activate',
        icon: 'toggle_on',
        visible: (b) => b.status === 'Inactive',
      },
      {
        id: 'deactivate',
        label: 'Deactivate',
        icon: 'toggle_off',
        visible: (b) => b.status === 'Active',
      },
    );
    if (this.canDelete()) {
      list.push({ id: 'delete', label: 'Delete', icon: 'delete', destructive: true });
    }
    return list;
  });

  protected readonly branchLabel = (b: Branch) => b.name;

  protected onTab(index: number): void {
    this.router.navigate([], {
      queryParams: { tab: TABS[index] === 'overview' ? null : TABS[index] },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected showBranches(): void {
    this.onTab(TABS.indexOf('branches'));
  }

  // ---- Company actions ------------------------------------------------------

  protected setCompanyStatus(status: 'Active' | 'Inactive'): void {
    const c = this.companyValue();
    if (!c) return;
    this.companies.update(c.id, { status } as Partial<Company>).subscribe({
      next: () => {
        this.toast.success(
          `Company "${c.name}" ${status === 'Active' ? 'activated' : 'deactivated'}.`,
        );
        this.company.reload();
      },
      error: (error: unknown) => this.toast.error(error),
    });
  }

  protected deleteCompany(): void {
    const c = this.companyValue();
    if (!c) return;
    this.confirm
      .confirmDelete('Company', c.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.companies.delete(c.id).subscribe({
          next: () => {
            this.toast.success(`Company "${c.name}" deleted.`);
            this.router.navigate(['/organization/companies']);
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  // ---- Logo ---------------------------------------------------------------------

  /** True while a logo is being uploaded or removed. */
  protected readonly logoBusy = signal(false);

  protected onLogoPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // the same file can be picked again
    const c = this.companyValue();
    if (!file || !c) return;
    const problem = logoFileProblem(file);
    if (problem) {
      this.toast.error(problem);
      return;
    }
    this.logoBusy.set(true);
    this.companies
      .uploadLogo(c.id, file)
      .pipe(finalize(() => this.logoBusy.set(false)))
      .subscribe({
        next: () => {
          this.toast.success(`Logo of "${c.name}" saved.`);
          this.company.reload();
        },
        error: (error: unknown) => this.toast.error(error),
      });
  }

  protected removeLogo(): void {
    const c = this.companyValue();
    if (!c) return;
    this.confirm
      .confirm({
        title: 'Remove logo?',
        message: `The logo of "${c.name}" will no longer appear on printed profiles and letters.`,
        confirmText: 'Remove',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.logoBusy.set(true);
        this.companies
          .removeLogo(c.id)
          .pipe(finalize(() => this.logoBusy.set(false)))
          .subscribe({
            next: () => {
              this.toast.success(`Logo of "${c.name}" removed.`);
              this.company.reload();
            },
            error: (error: unknown) => this.toast.error(error),
          });
      });
  }

  // ---- Branch actions -------------------------------------------------------

  protected openBranchForm(branch?: Branch): void {
    const c = this.companyValue();
    const data = safeValue(this.branchData);
    if (!c) return;
    this.dialog
      .open<BranchFormDialogComponent, BranchFormDialogData, Branch>(BranchFormDialogComponent, {
        data: {
          company: { id: c.id, code: c.code, name: c.name, initials: this.initials() },
          branch,
          employees: data?.employees ?? [],
          canPickPeople: this.canSeeEmployees(),
          usedCodes: new Set(data?.allCodes ?? []),
        },
        width: '640px',
        maxWidth: '96vw',
        disableClose: true,
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Branch => !!saved))
      .subscribe((saved) => {
        if (!branch) {
          this.newBranchId.set(saved.id);
          this.search.set('');
        }
        this.toast.success(`Branch "${saved.name}" was ${branch ? 'updated' : 'added'}.`);
        this.branchData.reload();
      });
  }

  protected onBranchAction(event: TableActionEvent<Branch>): void {
    const { action, row } = event;
    switch (action) {
      case 'view':
        this.onBranchClick(row);
        break;
      case 'edit':
        this.router.navigate(['/organization/branches', row.id, 'edit']);
        break;
      case 'activate':
      case 'deactivate':
        this.setBranchStatus(row, action === 'activate' ? 'Active' : 'Inactive');
        break;
      case 'delete':
        this.deleteBranch(row);
        break;
    }
  }

  /** A branch row opens the branch's own page. */
  protected onBranchClick(branch: Branch): void {
    this.router.navigate(['/organization/branches', branch.id]);
  }

  private setBranchStatus(branch: Branch, status: 'Active' | 'Inactive'): void {
    const run = () =>
      this.branchesApi.update(branch.id, { status } as Partial<Branch>).subscribe({
        next: () => {
          this.toast.success(
            `Branch "${branch.name}" ${status === 'Active' ? 'activated' : 'deactivated'}.`,
          );
          this.branchData.reload();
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
        message: `"${branch.name}" will no longer be offered for new employees. You can activate it again later.`,
        confirmText: 'Deactivate',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(run);
  }

  private deleteBranch(branch: Branch): void {
    this.confirm
      .confirmDelete('Branch', branch.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.branchesApi.delete(branch.id).subscribe({
          next: () => {
            this.toast.success(`Branch "${branch.name}" deleted.`);
            this.branchData.reload();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }
}
