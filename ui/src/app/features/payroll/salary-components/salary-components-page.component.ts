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
  ComponentType,
  SalaryComponent,
  SalaryStructure,
} from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  SalaryComponentDataService,
  SalaryStructureDataService,
} from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { componentTotals } from '../../../core/utilities/payroll-calc';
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
import {
  SalaryComponentDetailsData,
  SalaryComponentDetailsDialogComponent,
  SalaryComponentDetailsResult,
} from './salary-component-details-dialog.component';
import {
  SalaryComponentFormData,
  SalaryComponentFormDialogComponent,
} from './salary-component-form-dialog.component';
import {
  DETAIL_BASICS,
  SAMPLE_BASICS,
  amountText,
  compareComponents,
  methodLabel,
  signedText,
  structureComponents,
  valueText,
} from './salary-component-utils';

type TypeTab = 'all' | ComponentType;

/** Rows per page at first. */
const PAGE_SIZE = 10;

/**
 * Salary components: earnings and deductions grouped, each worked out on a sample basic salary,
 * with details and add / edit dialogs. All rates are sample values.
 */
@Component({
  selector: 'app-salary-components-page',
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
    RefreshButtonComponent,
    SearchFieldComponent,
  ],
  templateUrl: './salary-components-page.component.html',
  styleUrl: './salary-components-page.component.scss',
})
export class SalaryComponentsPageComponent {
  private readonly api = inject(SalaryComponentDataService);
  private readonly structuresApi = inject(SalaryStructureDataService);
  private readonly permissions = inject(PermissionService);
  private readonly settings = inject(AppSettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. The payroll module has no Delete permission: deleting a
  // component needs payroll:Edit on the server.
  protected readonly canCreate = computed(() => this.permissions.can('payroll:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));

  protected readonly currency = this.settings.currencyCode;
  protected readonly basics = SAMPLE_BASICS;
  protected readonly basic = signal(SAMPLE_BASICS[0]);
  protected readonly search = signal('');
  protected readonly tab = signal<TypeTab>('all');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);

  protected readonly components = rxResource({ stream: () => this.api.getAll() });

  /** Structures, for "used in"; `null` when they cannot be read (usage is hidden). */
  protected readonly structures = rxResource({
    stream: () =>
      this.structuresApi.getAll().pipe(catchError(() => of(null as SalaryStructure[] | null))),
  });
  protected readonly refreshing = computed(
    () => this.components.isLoading() || this.structures.isLoading(),
  );

  protected readonly all = computed(() =>
    [...(safeValue(this.components) ?? [])].sort(compareComponents),
  );

  protected readonly counts = computed(() => {
    const all = this.all();
    const earnings = all.filter((c) => c.type === 'Earning').length;
    return { all: all.length, Earning: earnings, Deduction: all.length - earnings };
  });

  /** The Type filter's choices ("All" is the empty choice). */
  protected readonly typeOptions: { value: ComponentType; label: string }[] = [
    { value: 'Earning', label: 'Earnings' },
    { value: 'Deduction', label: 'Deductions' },
  ];

  /** Names of the structures using each component id, or null when usage is not available. */
  protected readonly usage = computed(() => {
    const structures = safeValue(this.structures);
    if (!structures) {
      return null;
    }
    const names = new Map<number, string[]>();
    for (const s of structures) {
      for (const id of s.componentIds) {
        names.set(id, [...(names.get(id) ?? []), s.name]);
      }
    }
    return names;
  });

  /**
   * The components a salary can get from its structure. One in no structure is paid only as a pay
   * item, with the amount of each item, so its own value (often a placeholder of 1) never counts.
   * While usage is unknown every component counts.
   */
  private readonly inStructures = computed(() => structureComponents(this.all(), this.usage()));

  /** Gross, deductions, net and every component's amount on the chosen basic salary. */
  protected readonly totals = computed(() => componentTotals(this.basic(), this.inStructures()));

  /** The components shown, earnings first (each page starts a group heading where the type changes). */
  protected readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const tab = this.tab();
    return this.all().filter(
      (c) =>
        (tab === 'all' || c.type === tab) &&
        (!term || c.code.toLowerCase().includes(term) || c.name.toLowerCase().includes(term)),
    );
  });

  /** One page of rows; every row while the whole list prints. */
  protected readonly pageRows = computed(() =>
    this.printer.printingAll()
      ? this.filtered()
      : pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /** Components of each type shown, for the group headings. */
  private readonly groupCounts = computed(() => {
    const earnings = this.filtered().filter((c) => c.type === 'Earning').length;
    return { Earning: earnings, Deduction: this.filtered().length - earnings };
  });

  /** Counts beside the title, and the net pay on the chosen basic salary. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const counts = this.counts();
    const totals = this.totals();
    return [
      { label: 'Total components', value: counts.all, tone: 'primary', filter: 'all' },
      { label: 'Earnings', value: counts.Earning, tone: 'success', filter: 'Earning' },
      { label: 'Deductions', value: counts.Deduction, tone: 'danger', filter: 'Deduction' },
      {
        label: `Net on ${amountText(this.basic())}`,
        value: amountText(totals.net),
        tone: 'info',
        hint: `Gross ${amountText(totals.gross)} – deductions ${amountText(totals.totalDeductions)}`,
      },
    ];
  });

  /** Filters in the Filter drawer that differ from the default. */
  protected readonly filterCount = computed(
    () => (this.tab() === 'all' ? 0 : 1) + (this.basic() === SAMPLE_BASICS[0] ? 0 : 1),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const tab = this.tab();
    if (tab !== 'all') {
      chips.push({
        key: 'type',
        name: 'Type',
        label: this.typeOptions.find((t) => t.value === tab)?.label ?? tab,
      });
    }
    if (this.basic() !== SAMPLE_BASICS[0]) {
      chips.push({ key: 'basic', name: 'Sample basic', label: amountText(this.basic()) });
    }
    return chips;
  });

  protected readonly errorText = computed(() =>
    this.components.error() ? errorMessage(this.components.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected groupCount(type: ComponentType): number {
    return this.groupCounts()[type];
  }

  protected setTab(tab: TypeTab): void {
    this.tab.set(tab);
    this.pageIndex.set(0);
  }

  protected setBasic(basic: number): void {
    this.basic.set(basic);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'type') this.setTab('all');
    if (key === 'basic') this.setBasic(SAMPLE_BASICS[0]);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setTab((value ?? 'all') as TypeTab);
  }

  protected clearFilters(): void {
    this.setTab('all');
    this.setBasic(SAMPLE_BASICS[0]);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected amount(value: number): string {
    return amountText(value);
  }

  protected method(c: SalaryComponent): string {
    return methodLabel(c.calculation);
  }

  protected value(c: SalaryComponent): string {
    return valueText(c, this.currency());
  }

  /** "+ 50,000" or "– 47,750" on the chosen basic salary; "Pay items only" for one in no structure. */
  protected onBasic(c: SalaryComponent): string {
    if (this.payItemsOnly(c)) return 'Pay items only';
    return signedText(c.type, amountText(this.totals().amounts.get(c.id) ?? 0));
  }

  /** In no salary structure (when usage is known): paid only through pay items. */
  protected payItemsOnly(c: SalaryComponent): boolean {
    return this.usage() !== null && this.usedIn(c) === 0;
  }

  protected usedIn(c: SalaryComponent): number {
    return this.usage()?.get(c.id)?.length ?? 0;
  }

  // ---- Actions ------------------------------------------------------------------

  /** Prints every matching row, not only the page shown. */
  protected print(): void {
    this.printer.printAllRows();
  }

  protected openDetails(component: SalaryComponent): void {
    const all = this.inStructures();
    const usage = this.usage();
    const data: SalaryComponentDetailsData = {
      component,
      structures: usage ? (usage.get(component.id) ?? []) : null,
      samples: DETAIL_BASICS.map((basic) => {
        const totals = componentTotals(basic, all);
        return { basic, gross: totals.gross, amount: totals.amounts.get(component.id) ?? 0 };
      }),
      currency: this.currency(),
      canEdit: this.canEdit(),
      canDelete: this.canEdit(),
    };
    this.dialog
      .open<
        SalaryComponentDetailsDialogComponent,
        SalaryComponentDetailsData,
        SalaryComponentDetailsResult
      >(SalaryComponentDetailsDialogComponent, {
        data,
        width: '680px',
        maxWidth: '96vw',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(component);
        if (result === 'delete') this.remove(component);
      });
  }

  protected openForm(component: SalaryComponent | null = null): void {
    this.dialog
      .open<SalaryComponentFormDialogComponent, SalaryComponentFormData, SalaryComponent>(
        SalaryComponentFormDialogComponent,
        {
          data: {
            component,
            components: this.all(),
            basic: this.basic(),
            currency: this.currency(),
          },
          width: '680px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((saved): saved is SalaryComponent => !!saved))
      .subscribe((saved) => {
        this.toast.success(
          `Salary component "${saved.name}" ${component ? 'updated' : 'created'} successfully.`,
        );
        this.refresh();
      });
  }

  private remove(component: SalaryComponent): void {
    this.confirm
      .confirmDelete('Salary component', component.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.delete(component.id).subscribe({
          next: () => {
            this.toast.success(`Salary component "${component.name}" deleted.`);
            this.refresh();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  /** Reads the components and the structures that use them again (Refresh button, after a save). */
  protected refresh(): void {
    this.components.reload();
    this.structures.reload();
  }
}
