import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { catchError, filter, of } from 'rxjs';
import {
  SalaryComponent,
  SalaryStructure,
  SalaryStructureSummary,
} from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  SalaryComponentDataService,
  SalaryStructureDataService,
  SalaryStructureSummaryDataService,
} from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { EmployeeRef, OrganizationLookupService } from '../../organization/organization-lookups';
import { amountText, compareComponents } from '../salary-components/salary-component-utils';
import {
  SalaryStructureDetailsData,
  SalaryStructureDetailsDialogComponent,
  SalaryStructureDetailsResult,
} from './salary-structure-details-dialog.component';
import {
  SalaryStructureFormData,
  SalaryStructureFormDialogComponent,
} from './salary-structure-form-dialog.component';
import {
  DEFAULT_BASIC,
  PREVIEW_BASICS,
  PayPreview,
  chipText,
  componentsOf,
  emptySummary,
  employeesText,
  matchesStructure,
  payPreview,
} from './salary-structure-utils';

type View = 'cards' | 'compare';
type StatusTab = 'all' | 'Active' | 'Inactive';

/** One structure card: the structure, its components split by type, who is on it and its pay. */
interface StructureCard {
  structure: SalaryStructure;
  earnings: SalaryComponent[];
  deductions: SalaryComponent[];
  summary: SalaryStructureSummary;
  pay: PayPreview;
}

/** One compare row: a component and its amount in each structure (null when not counted). */
interface CompareRow {
  component: SalaryComponent;
  amounts: (number | null)[];
}

/**
 * Salary structures: packages of earnings and deductions, as cards or side by side, each worked
 * out on a sample monthly basic. All figures are sample data.
 */
@Component({
  selector: 'app-salary-structures-page',
  imports: [
    NgTemplateOutlet,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    AvatarComponent,
    EmptyStateComponent,
    PageHeaderComponent,
  ],
  templateUrl: './salary-structures-page.component.html',
  styleUrl: './salary-structures-page.component.scss',
})
export class SalaryStructuresPageComponent {
  private readonly api = inject(SalaryStructureDataService);
  private readonly componentsApi = inject(SalaryComponentDataService);
  private readonly summaryApi = inject(SalaryStructureSummaryDataService);
  private readonly lookups = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly settings = inject(AppSettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. Deleting needs payroll:Edit (the module has no Delete).
  protected readonly canCreate = computed(() => this.permissions.can('payroll:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));

  protected readonly currency = this.settings.currencyCode;
  protected readonly basics = PREVIEW_BASICS;
  protected readonly basic = signal(DEFAULT_BASIC);
  protected readonly view = signal<View>('cards');
  protected readonly status = signal<StatusTab>('all');
  protected readonly search = signal('');

  protected readonly structures = rxResource({ stream: () => this.api.getAll() });

  /** Components; an empty list when they cannot be read (cards then show no breakdown). */
  protected readonly components = rxResource({
    stream: () => this.componentsApi.getAll().pipe(catchError(() => of([] as SalaryComponent[]))),
  });

  /**
   * Who is on each structure, from the server (no salary assignments are downloaded). Empty when
   * it cannot be read: counts then show 0.
   */
  private readonly summary = rxResource({
    stream: () =>
      this.summaryApi.getSummary().pipe(catchError(() => of([] as SalaryStructureSummary[]))),
  });

  /** Employee names for the avatars, limited to who the user may see. Never fails. */
  private readonly people = rxResource({
    stream: () => this.lookups.employeeRefs().pipe(catchError(() => of([] as EmployeeRef[]))),
  });

  protected readonly all = computed(() =>
    [...(safeValue(this.structures) ?? [])].sort((a, b) => a.id - b.id),
  );

  private readonly componentById = computed(
    () => new Map((safeValue(this.components) ?? []).map((c) => [c.id, c])),
  );

  private readonly summaryById = computed(
    () => new Map((safeValue(this.summary) ?? []).map((s) => [s.structureId, s])),
  );

  private readonly names = computed(
    () => new Map((safeValue(this.people) ?? []).map((p) => [p.id, p.displayName])),
  );

  protected readonly counts = computed(() => {
    const all = this.all();
    const active = all.filter((s) => s.status === 'Active').length;
    return { all: all.length, Active: active, Inactive: all.length - active };
  });

  protected readonly statusTabs: { value: StatusTab; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'Active', label: 'Active' },
    { value: 'Inactive', label: 'Inactive' },
  ];

  protected readonly cards = computed<StructureCard[]>(() => {
    const byId = this.componentById();
    const basic = this.basic();
    return this.all()
      .filter((s) => matchesStructure(s, this.status(), this.search()))
      .map((structure) => {
        const parts = componentsOf(structure, byId).sort(compareComponents);
        return {
          structure,
          earnings: parts.filter((c) => c.type === 'Earning'),
          deductions: parts.filter((c) => c.type === 'Deduction'),
          summary: this.summaryOf(structure.id),
          pay: payPreview(basic, parts),
        };
      });
  });

  /** Every component (earnings first) against every structure, on the chosen basic. */
  protected readonly compare = computed(() => {
    const structures = this.all();
    const byId = this.componentById();
    const basic = this.basic();
    const pays = structures.map((s) => payPreview(basic, componentsOf(s, byId)));
    const amountIn = pays.map(
      (p) => new Map([...p.earnings, ...p.deductions].map((l) => [l.component.id, l.amount])),
    );
    const rows = (type: SalaryComponent['type']): CompareRow[] =>
      [...byId.values()]
        .filter((c) => c.type === type)
        .sort(compareComponents)
        .map((component) => ({
          component,
          // Only active components count; an inactive one shows as not included.
          amounts: amountIn.map((amounts) => amounts.get(component.id) ?? null),
        }));
    return {
      structures,
      summaries: structures.map((s) => this.summaryOf(s.id)),
      earnings: rows('Earning'),
      deductions: rows('Deduction'),
      pays,
    };
  });

  protected readonly errorText = computed(() =>
    this.structures.error() ? errorMessage(this.structures.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected amount(value: number): string {
    return amountText(value);
  }

  protected chip(component: SalaryComponent): string {
    return chipText(component);
  }

  protected employees(count: number): string {
    return employeesText(count);
  }

  protected nameOf(id: number): string {
    return this.names().get(id) ?? 'Employee';
  }

  /** Bar segment widths (%) for basic, earnings and deductions. */
  protected bar(pay: PayPreview): { basic: number; earnings: number; deductions: number } {
    const total = pay.gross + pay.totalDeductions;
    if (total <= 0) return { basic: 0, earnings: 0, deductions: 0 };
    return {
      basic: (pay.basic / total) * 100,
      earnings: ((pay.gross - pay.basic) / total) * 100,
      deductions: (pay.totalDeductions / total) * 100,
    };
  }

  // ---- Actions ------------------------------------------------------------------

  protected print(): void {
    this.printer.print();
  }

  protected openDetails(structure: SalaryStructure): void {
    const summary = this.summaryOf(structure.id);
    const data: SalaryStructureDetailsData = {
      structure,
      components: componentsOf(structure, this.componentById()),
      summary,
      names: this.names(),
      basic: this.basic(),
      currency: this.currency(),
      canEdit: this.canEdit(),
      canDelete: this.canEdit() && summary.employeeCount === 0,
    };
    this.dialog
      .open<
        SalaryStructureDetailsDialogComponent,
        SalaryStructureDetailsData,
        SalaryStructureDetailsResult
      >(SalaryStructureDetailsDialogComponent, {
        data,
        width: '960px',
        maxWidth: '96vw',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(structure);
        if (result === 'delete') this.remove(structure);
      });
  }

  protected openForm(structure: SalaryStructure | null = null): void {
    const data: SalaryStructureFormData = {
      structure,
      structures: this.all(),
      components: [...this.componentById().values()],
      employeeCount: structure ? this.summaryOf(structure.id).employeeCount : 0,
      basic: this.basic(),
      currency: this.currency(),
    };
    this.dialog
      .open<SalaryStructureFormDialogComponent, SalaryStructureFormData, SalaryStructure>(
        SalaryStructureFormDialogComponent,
        {
          data,
          width: '1040px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((saved): saved is SalaryStructure => !!saved))
      .subscribe((saved) => {
        this.toast.success(
          `Salary structure "${saved.name}" ${structure ? 'updated' : 'created'} successfully.`,
        );
        this.refresh();
      });
  }

  private remove(structure: SalaryStructure): void {
    this.confirm
      .confirmDelete('Salary structure', structure.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.delete(structure.id).subscribe({
          next: () => {
            this.toast.success(`Salary structure "${structure.name}" deleted.`);
            this.refresh();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  private summaryOf(id: number): SalaryStructureSummary {
    return this.summaryById().get(id) ?? emptySummary(id);
  }

  private refresh(): void {
    this.structures.reload();
    this.summary.reload();
  }
}
