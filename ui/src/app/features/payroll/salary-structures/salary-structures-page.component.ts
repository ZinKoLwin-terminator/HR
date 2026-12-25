import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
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
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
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

/** Cards per page at first. */
const PAGE_SIZE = 10;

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
  host: { class: 'list-page' },
  imports: [
    NgTemplateOutlet,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    AvatarComponent,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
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
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);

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
  protected readonly refreshing = computed(
    () => this.structures.isLoading() || this.summary.isLoading(),
  );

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

  /** The Status filter's choices ("All" is the empty choice). */
  protected readonly statusOptions: ('Active' | 'Inactive')[] = ['Active', 'Inactive'];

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

  /** One page of rows; every row while the whole list prints. */
  protected readonly pageCards = computed(() =>
    this.printer.printingAll()
      ? this.cards()
      : pageSlice(this.cards(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title. */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const counts = this.counts();
    const employees = (safeValue(this.summary) ?? []).reduce((n, s) => n + s.employeeCount, 0);
    return [
      { label: 'Total structures', value: counts.all, tone: 'primary', filter: 'all' },
      { label: 'Active', value: counts.Active, tone: 'success', filter: 'Active' },
      { label: 'Inactive', value: counts.Inactive, tone: 'neutral', filter: 'Inactive' },
      { label: 'Employees', value: employees, tone: 'info', hint: 'Employees on a structure' },
    ];
  });

  /** The status applies to the cards; the basic to both views. */
  private readonly statusApplied = computed(
    () => this.view() === 'cards' && this.status() !== 'all',
  );

  /** Filters in the Filter drawer that differ from the default. */
  protected readonly filterCount = computed(
    () => (this.statusApplied() ? 1 : 0) + (this.basic() === DEFAULT_BASIC ? 0 : 1),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    if (this.statusApplied()) {
      chips.push({ key: 'status', name: 'Status', label: this.status() });
    }
    if (this.basic() !== DEFAULT_BASIC) {
      chips.push({ key: 'basic', name: 'Preview basic', label: amountText(this.basic()) });
    }
    return chips;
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

  protected setStatus(status: StatusTab): void {
    this.status.set(status);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    // The status applies to the cards only.
    this.view.set('cards');
    this.setStatus((value ?? 'all') as StatusTab);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'status') this.setStatus('all');
    if (key === 'basic') this.basic.set(DEFAULT_BASIC);
  }

  protected clearFilters(): void {
    this.setStatus('all');
    this.basic.set(DEFAULT_BASIC);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  // ---- Actions ------------------------------------------------------------------

  /** Prints every matching row, not only the page shown. */
  protected print(): void {
    this.printer.printAllRows();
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

  /** Reads the structures and who is on each again (Refresh button, after a save). */
  protected refresh(): void {
    this.structures.reload();
    this.summary.reload();
  }
}
