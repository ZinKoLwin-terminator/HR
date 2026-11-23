import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { catchError, filter, forkJoin, map, of } from 'rxjs';
import { EMPLOYMENT_TYPES, EmploymentType } from '../../../core/models/employee.models';
import { LeavePolicy, LeavePolicyUsage, LeaveType } from '../../../core/models/leave.models';
import { JobGradeRef } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  LeavePolicyDataService,
  LeaveTypeDataService,
} from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { PolicyMatch, matchLeavePolicy } from '../../../core/utilities/leave-balance';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { compareLeaveTypes, tint } from '../leave-types/leave-type-utils';
import {
  LeavePolicyDetailsData,
  LeavePolicyDetailsDialogComponent,
  LeavePolicyDetailsResult,
} from './leave-policy-details-dialog.component';
import {
  LeavePolicyFormData,
  LeavePolicyFormDialogComponent,
} from './leave-policy-form-dialog.component';
import {
  SERVICE_STEPS,
  accrualDetail,
  comparePolicies,
  deltaText,
  isBasePolicy,
  overriddenBy,
  overrides,
  serviceText,
} from './leave-policy-utils';

interface PolicyRow {
  policy: LeavePolicy;
  base: boolean;
  /** "G7 · Senior Manager", or null for all grades. */
  grade: string | null;
  /** Employees this policy decides leave for today; null when the counts are unknown. */
  employees: number | null;
  delta: string;
  deltaTone: 'same' | 'up' | 'down';
  accrual: string;
}

interface PolicyGroupView {
  type: LeaveType;
  /** Every policy of the type, for the header count. */
  total: number;
  rows: PolicyRow[];
  /** Mini chart: one bar per policy (by days) and the leave type default as a line, in %. */
  bars: { height: number; active: boolean; label: string }[];
  defaultLine: number;
}

/** A leave type that is no longer readable still groups its policies. */
function unknownType(id: number): LeaveType {
  return {
    id,
    code: '?',
    name: `Leave type #${id}`,
    description: '',
    defaultDaysPerYear: 0,
    isPaid: true,
    requiresDocument: false,
    maxConsecutiveDays: 0,
    carryForward: false,
    maxCarryForwardDays: 0,
    color: '#6b7280',
    eligibleGender: null,
    status: 'Inactive',
  };
}

/**
 * Leave entitlement policies, grouped by leave type. The most specific active policy for an
 * employee's grade and employment type decides their yearly days; the "Which policy applies?"
 * panel tries that rule out for any profile.
 */
@Component({
  selector: 'app-leave-policies-page',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    EmptyStateComponent,
    PageHeaderComponent,
  ],
  templateUrl: './leave-policies-page.component.html',
  styleUrl: './leave-policies-page.component.scss',
})
export class LeavePoliciesPageComponent {
  private readonly policiesApi = inject(LeavePolicyDataService);
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. leave:Create alone is the employee's own applications, so
  // managing policies also needs leave:Edit.
  protected readonly canEdit = computed(() => this.permissions.can('leave:Edit'));
  protected readonly canCreate = computed(
    () => this.canEdit() && this.permissions.can('leave:Create'),
  );
  protected readonly canDelete = computed(() => this.permissions.can('leave:Delete'));

  protected readonly policies = rxResource({ stream: () => this.policiesApi.getAll() });

  /** Leave types and job grades for names; each falls back to an empty list. */
  private readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        types: this.typesApi.getAll().pipe(catchError(() => of([] as LeaveType[]))),
        grades: this.lookupService.organization().pipe(
          map((o) => o.jobGrades),
          catchError(() => of([] as JobGradeRef[])),
        ),
      }),
  });

  /**
   * Employees each policy decides leave for, worked out by the server (counts only). It needs
   * leave:Edit; without it, or when it fails, the counts are simply hidden.
   */
  private readonly usage = rxResource({
    params: () => this.canEdit(),
    stream: ({ params: allowed }) =>
      allowed
        ? this.policiesApi.usage().pipe(catchError(() => of(null as LeavePolicyUsage[] | null)))
        : of(null as LeavePolicyUsage[] | null),
  });

  protected readonly employmentTypes = EMPLOYMENT_TYPES;
  protected readonly search = signal('');
  /** 'all' or a leave type id. */
  protected readonly tab = signal<'all' | number>('all');

  protected readonly all = computed(() => safeValue(this.policies) ?? []);
  private readonly types = computed(() =>
    [...(safeValue(this.lookups)?.types ?? [])].sort(compareLeaveTypes),
  );
  protected readonly grades = computed(() =>
    [...(safeValue(this.lookups)?.grades ?? [])].sort((a, b) => a.level - b.level),
  );
  private readonly typeById = computed(() => new Map(this.types().map((t) => [t.id, t])));

  protected typeOf(id: number): LeaveType {
    return this.typeById().get(id) ?? unknownType(id);
  }

  protected gradeName(id: number | null): string | null {
    if (id === null) return null;
    const g = this.grades().find((x) => x.id === id);
    return g ? `${g.code} · ${g.name}` : `Grade #${id}`;
  }

  /** Policy id → employees it decides leave for today, or null when the counts are unknown. */
  private readonly employeeCounts = computed(() => {
    const usage = safeValue(this.usage);
    return usage ? new Map(usage.map((u) => [u.leavePolicyId, u.employees])) : null;
  });

  /** Leave types that have policies, in leave type order, with their policy counts. */
  protected readonly tabs = computed(() => {
    const counts = new Map<number, number>();
    for (const p of this.all()) counts.set(p.leaveTypeId, (counts.get(p.leaveTypeId) ?? 0) + 1);
    const known = this.types().filter((t) => counts.has(t.id));
    const unknown = [...counts.keys()]
      .filter((id) => !this.typeById().has(id))
      .map((id) => unknownType(id));
    return [...known, ...unknown].map((type) => ({ type, count: counts.get(type.id) ?? 0 }));
  });

  protected readonly groups = computed<PolicyGroupView[]>(() => {
    const term = this.search().trim().toLowerCase();
    const tab = this.tab();
    const counts = this.employeeCounts();
    const all = this.all();
    return this.tabs()
      .filter(({ type }) => tab === 'all' || tab === type.id)
      .map(({ type, count }) => {
        const mine = all.filter((p) => p.leaveTypeId === type.id).sort(comparePolicies);
        const rows = mine
          .filter((p) => !term || p.name.toLowerCase().includes(term))
          .map<PolicyRow>((p) => {
            const delta = deltaText(p.daysPerYear, type.defaultDaysPerYear);
            return {
              policy: p,
              base: isBasePolicy(p),
              grade: this.gradeName(p.jobGradeId),
              employees: counts && p.status === 'Active' ? (counts.get(p.id) ?? 0) : null,
              delta,
              deltaTone: delta === 'default' ? 'same' : delta.startsWith('+') ? 'up' : 'down',
              accrual: accrualDetail(p.accrual, p.daysPerYear),
            };
          });
        const scale = Math.max(type.defaultDaysPerYear, ...mine.map((p) => p.daysPerYear), 1);
        const bars = [...mine]
          .sort((a, b) => a.daysPerYear - b.daysPerYear)
          .map((p) => ({
            height: Math.max(8, (p.daysPerYear / scale) * 100),
            active: p.status === 'Active',
            label: `${p.name}: ${p.daysPerYear} days`,
          }));
        return {
          type,
          total: count,
          rows,
          bars,
          defaultLine: (type.defaultDaysPerYear / scale) * 100,
        };
      })
      .filter((g) => g.rows.length > 0);
  });

  protected readonly shownCount = computed(() =>
    this.groups().reduce((n, g) => n + g.rows.length, 0),
  );

  protected readonly errorText = computed(() =>
    this.policies.error() ? errorMessage(this.policies.error()) : '',
  );

  // ---- "Which policy applies?" ------------------------------------------------------

  /** Leave types to try: active ones, plus any type that has policies. */
  protected readonly finderTypes = computed(() => {
    const withPolicies = new Set(this.all().map((p) => p.leaveTypeId));
    return this.types().filter((t) => t.status === 'Active' || withPolicies.has(t.id));
  });

  protected readonly serviceOptions = computed(() => {
    const months = new Set([...SERVICE_STEPS, ...this.all().map((p) => p.minServiceMonths)]);
    return [...months]
      .sort((a, b) => a - b)
      .map((m) => ({ value: m, label: m === 0 ? 'New joiner' : `${serviceText(m)}+` }));
  });

  private readonly pickedType = signal<number | null>(null);
  private readonly pickedGrade = signal<number | null>(null);
  protected readonly pickedEmployment = signal<EmploymentType>('Full-time');
  protected readonly pickedService = signal(12);

  /** The picked leave type, or the first one with policies. */
  protected readonly finderType = computed<LeaveType | null>(() => {
    const id = this.pickedType();
    const types = this.finderTypes();
    return (
      types.find((t) => t.id === id) ??
      types.find((t) => this.tabs().some((x) => x.type.id === t.id)) ??
      types[0] ??
      null
    );
  });

  protected readonly finderGrade = computed<JobGradeRef | null>(() => {
    const id = this.pickedGrade();
    return this.grades().find((g) => g.id === id) ?? this.grades()[0] ?? null;
  });

  protected readonly finderResult = computed<PolicyMatch | null>(() => {
    const type = this.finderType();
    if (!type) return null;
    return matchLeavePolicy(
      type.id,
      this.all(),
      { jobGradeId: this.finderGrade()?.id ?? 0, employmentType: this.pickedEmployment() },
      this.pickedService(),
    );
  });

  protected pickType(value: string): void {
    this.pickedType.set(Number(value));
  }

  protected pickGrade(value: string): void {
    this.pickedGrade.set(Number(value));
  }

  protected pickEmployment(value: string): void {
    this.pickedEmployment.set(value as EmploymentType);
  }

  protected pickService(value: string): void {
    this.pickedService.set(Number(value));
  }

  // ---- Template helpers ---------------------------------------------------------

  protected tileBg(color: string): string {
    return tint(color, 12);
  }

  protected tileBorder(color: string): string {
    return tint(color, 28);
  }

  protected serviceLabel(months: number): string {
    return serviceText(months);
  }

  // ---- Actions ------------------------------------------------------------------

  protected print(): void {
    this.printer.print();
  }

  protected openDetails(policy: LeavePolicy): void {
    const counts = this.employeeCounts();
    const data: LeavePolicyDetailsData = {
      policy,
      type: this.typeOf(policy.leaveTypeId),
      grade: this.gradeName(policy.jobGradeId),
      employees: counts && policy.status === 'Active' ? (counts.get(policy.id) ?? 0) : null,
      overriddenBy: overriddenBy(policy, this.all()),
      overrides: overrides(policy, this.all()),
      canEdit: this.canEdit(),
      canDelete: this.canDelete(),
    };
    this.dialog
      .open<LeavePolicyDetailsDialogComponent, LeavePolicyDetailsData, LeavePolicyDetailsResult>(
        LeavePolicyDetailsDialogComponent,
        { data, width: '680px', maxWidth: '96vw', autoFocus: 'dialog' },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(policy);
        if (result === 'delete') this.remove(policy);
      });
  }

  protected openForm(policy: LeavePolicy | null = null): void {
    const tab = this.tab();
    const data: LeavePolicyFormData = {
      policy,
      types: this.types(),
      grades: this.grades(),
      policies: this.all(),
      leaveTypeId: policy?.leaveTypeId ?? (tab === 'all' ? null : tab),
    };
    this.dialog
      .open<LeavePolicyFormDialogComponent, LeavePolicyFormData, LeavePolicy>(
        LeavePolicyFormDialogComponent,
        {
          data,
          width: '680px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((saved): saved is LeavePolicy => !!saved))
      .subscribe((saved) => {
        this.toast.success(
          `Leave policy "${saved.name}" ${policy ? 'updated' : 'created'} successfully.`,
        );
        this.policies.reload();
        this.usage.reload();
      });
  }

  private remove(policy: LeavePolicy): void {
    this.confirm
      .confirmDelete('Leave policy', policy.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.policiesApi.delete(policy.id).subscribe({
          next: () => {
            this.toast.success(`Leave policy "${policy.name}" deleted.`);
            this.policies.reload();
            this.usage.reload();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }
}
