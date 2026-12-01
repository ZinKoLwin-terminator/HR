import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { catchError, filter, forkJoin, map, of } from 'rxjs';
import { OvertimePolicy, OvertimePolicyStatus } from '../../../core/models/overtime-policy.models';
import { SalaryComponent } from '../../../core/models/payroll.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { OvertimePolicyDataService } from '../../../core/services/data/overtime-policy-data.service';
import { SalaryComponentDataService } from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  OvertimePolicyDetailsData,
  OvertimePolicyDetailsDialogComponent,
  OvertimePolicyDetailsResult,
} from './overtime-policy-details-dialog.component';
import {
  OvertimePolicyEndData,
  OvertimePolicyEndDialogComponent,
} from './overtime-policy-end-dialog.component';
import {
  OvertimePolicyFormData,
  OvertimePolicyFormDialogComponent,
  OvertimePolicyFormMode,
} from './overtime-policy-form-dialog.component';
import { comparePolicies, groupParts, policyFacts, ratesSummary } from './overtime-policy-utils';

type StatusTab = 'All' | OvertimePolicyStatus;

interface PolicyRow {
  policy: OvertimePolicy;
  group: string[];
  rates: string;
}

/**
 * Overtime policies: who they are for, from when, and what an hour pays, with add, edit, revise, end and
 * delete. A policy used by a payslip is only revised or ended. Sample rules only.
 */
@Component({
  selector: 'app-overtime-policies-page',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    AppDatePipe,
    EmptyStateComponent,
    PageHeaderComponent,
  ],
  templateUrl: './overtime-policies-page.component.html',
  styleUrl: './overtime-policies-page.component.scss',
})
export class OvertimePoliciesPageComponent {
  private readonly api = inject(OvertimePolicyDataService);
  private readonly componentsApi = inject(SalaryComponentDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. The payroll module has no Delete permission: deleting, revising and
  // ending need payroll:Edit.
  protected readonly canCreate = computed(() => this.permissions.can('payroll:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));

  protected readonly policies = rxResource({ stream: () => this.api.getAll() });

  /** Names for the groups and the earnings of the form; each falls back to an empty list. */
  private readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        org: this.lookupService.organization().pipe(
          map((o) => ({ companies: o.companies, grades: o.jobGrades })),
          catchError(() => of({ companies: [], grades: [] })),
        ),
        components: this.componentsApi.getAll().pipe(catchError(() => of([] as SalaryComponent[]))),
      }),
  });

  protected readonly tabs: StatusTab[] = ['All', 'Current', 'Upcoming', 'Ended'];
  protected readonly tab = signal<StatusTab>('All');
  protected readonly search = signal('');

  private readonly names = computed(() => {
    const org = safeValue(this.lookups)?.org;
    return {
      companies: org?.companies ?? [],
      grades: [...(org?.grades ?? [])].sort((a, b) => a.level - b.level),
    };
  });
  private readonly earnings = computed(() =>
    (safeValue(this.lookups)?.components ?? []).filter((c) => c.type === 'Earning'),
  );

  protected readonly all = computed(() =>
    [...(safeValue(this.policies) ?? [])].sort(comparePolicies(this.names())),
  );

  protected readonly counts = computed<Record<StatusTab, number>>(() => {
    const count = (status: OvertimePolicyStatus) =>
      this.all().filter((p) => p.status === status).length;
    return {
      All: this.all().length,
      Current: count('Current'),
      Upcoming: count('Upcoming'),
      Ended: count('Ended'),
    };
  });

  protected readonly rows = computed<PolicyRow[]>(() => {
    const tab = this.tab();
    const term = this.search().trim().toLowerCase();
    const names = this.names();
    return this.all()
      .filter((p) => tab === 'All' || p.status === tab)
      .map((policy) => ({
        policy,
        group: groupParts(policy, names),
        rates: ratesSummary(policy),
      }))
      .filter(
        (r) =>
          !term ||
          r.policy.name.toLowerCase().includes(term) ||
          r.group.some((g) => g.toLowerCase().includes(term)),
      );
  });

  protected readonly errorText = computed(() =>
    this.policies.error() ? errorMessage(this.policies.error()) : '',
  );

  protected print(): void {
    this.printer.print();
  }

  // ---- Actions ------------------------------------------------------------------------------------

  protected openDetails(row: PolicyRow): void {
    const { policy } = row;
    const data: OvertimePolicyDetailsData = {
      policy,
      group: row.group,
      rates: row.rates,
      facts: policyFacts(
        policy,
        (id) =>
          safeValue(this.lookups)?.components.find((c) => c.id === id)?.name ?? `component #${id}`,
      ),
      canEdit: this.canEdit(),
    };
    this.dialog
      .open<
        OvertimePolicyDetailsDialogComponent,
        OvertimePolicyDetailsData,
        OvertimePolicyDetailsResult
      >(OvertimePolicyDetailsDialogComponent, {
        data,
        width: '680px',
        maxWidth: '96vw',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit' || result === 'revise') this.openForm(result, policy);
        if (result === 'end') this.end(policy);
        if (result === 'delete') this.remove(policy);
      });
  }

  protected openForm(mode: OvertimePolicyFormMode, policy: OvertimePolicy | null = null): void {
    const data: OvertimePolicyFormData = {
      mode,
      policy,
      ...this.names(),
      earnings: this.earnings(),
    };
    this.dialog
      .open<OvertimePolicyFormDialogComponent, OvertimePolicyFormData, OvertimePolicy>(
        OvertimePolicyFormDialogComponent,
        {
          data,
          width: '1060px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((saved): saved is OvertimePolicy => !!saved))
      .subscribe((saved) => {
        const done = { create: 'created', edit: 'updated', revise: 'revised' }[mode];
        this.done(`Overtime policy "${saved.name}" ${done} successfully.`);
      });
  }

  private end(policy: OvertimePolicy): void {
    this.dialog
      .open<OvertimePolicyEndDialogComponent, OvertimePolicyEndData, OvertimePolicy>(
        OvertimePolicyEndDialogComponent,
        { data: { policy }, width: '480px', maxWidth: '95vw', autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .pipe(filter((saved): saved is OvertimePolicy => !!saved))
      .subscribe((saved) =>
        this.done(`Overtime policy "${saved.name}" ends on ${saved.effectiveTo}.`),
      );
  }

  private remove(policy: OvertimePolicy): void {
    this.confirm
      .confirm({
        title: 'Delete overtime policy?',
        message: `"${policy.name}" will be permanently removed. The version right before it, if any, takes over its end date. This cannot be undone.`,
        confirmText: 'Delete',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.delete(policy.id, policy.rowVersion).subscribe({
          next: () => this.done(`Overtime policy "${policy.name}" deleted.`),
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  private done(message: string): void {
    this.toast.success(message);
    this.policies.reload();
  }
}
