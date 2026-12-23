import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MonthPickerDirective } from '../../../shared/forms/month-picker';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { catchError, filter, of } from 'rxjs';
import { PayItem, PayItemFilter, SalaryComponent } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  PayItemDataService,
  SalaryComponentDataService,
} from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { round2 } from '../../../core/utilities/payroll-calc';
import { monthName } from '../../../core/utilities/payroll-period';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ExcelActionsComponent } from '../../../shared/components/excel/excel-actions.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { addMonths, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  GenerateAttendanceBonusData,
  GenerateAttendanceBonusDialogComponent,
} from './generate-attendance-bonus-dialog.component';
import { PayItemFormData, PayItemFormDialogComponent } from './pay-item-form-dialog.component';

/** Rows per page at first. */
const PAGE_SIZE = 10;

interface Person {
  name: string;
  code: string;
  departmentId: number | null;
}

/**
 * Monthly pay items: one-off earnings and deductions per employee, entered for a month before its
 * payroll is processed. The rules (lock, own items, one per component) are the data service's; the
 * screen only hides what cannot work.
 */
@Component({
  selector: 'app-pay-items-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatDatepickerModule,
    MonthPickerDirective,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
    EmptyStateComponent,
    ExcelActionsComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './pay-items-page.component.html',
  styleUrl: './pay-items-page.component.scss',
})
export class PayItemsPageComponent {
  private readonly api = inject(PayItemDataService);
  private readonly componentsApi = inject(SalaryComponentDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly user = inject(CurrentUserService);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  /** UX only (the server enforces). Deleting needs payroll:Edit, as for salaries. */
  protected readonly canCreate = computed(() => this.permissions.can('payroll:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));
  /** The generator reads salary-related attendance for everyone: Create and Approve. */
  protected readonly canGenerate = computed(
    () => this.canCreate() && this.permissions.can('payroll:Approve'),
  );

  // ---- Filters ---------------------------------------------------------------------------

  /** yyyy-MM */
  protected readonly month = signal(todayIso().slice(0, 7));
  protected readonly departmentId = signal<number | null>(null);
  protected readonly componentId = signal<number | null>(null);
  protected readonly employeeId = signal<number | null>(null);

  private readonly period = computed(() => {
    const [year, month] = this.month().split('-').map(Number);
    return { year, month };
  });
  protected readonly periodName = computed(() =>
    monthName(this.period().year, this.period().month),
  );
  protected readonly filters = computed<PayItemFilter>(() => ({
    ...this.period(),
    employeeId: this.employeeId(),
    componentId: this.componentId(),
    departmentId: this.departmentId(),
  }));
  /** Any change of the filters starts at the first page. */
  protected readonly pageIndex = linkedSignal({
    source: () => this.filters(),
    computation: () => 0,
  });
  protected readonly pageSize = signal(PAGE_SIZE);

  // ---- Data ------------------------------------------------------------------------------

  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: this.pageSize(),
      filters: this.filters(),
    }),
    stream: ({ params }) => this.api.query(params),
  });
  protected readonly summary = rxResource({
    params: () => this.period(),
    stream: ({ params }) => this.api.summary(params.year, params.month),
  });
  /** The Refresh button turns while the list or the totals of the month load. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.summary.isLoading());
  private readonly componentList = rxResource({
    stream: () => this.componentsApi.getAll().pipe(catchError(() => of([] as SalaryComponent[]))),
  });
  private readonly lookups = rxResource({
    stream: () => this.lookupService.load().pipe(catchError(() => of(null))),
  });

  protected readonly components = computed(() =>
    [...(safeValue(this.componentList) ?? [])].sort((a, b) => a.code.localeCompare(b.code)),
  );
  private readonly componentById = computed(() => new Map(this.components().map((c) => [c.id, c])));
  protected readonly departments = computed(() =>
    [...(safeValue(this.lookups)?.departments ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
  );
  private readonly departmentNames = computed(
    () => new Map(this.departments().map((d) => [d.id, d.name])),
  );
  private readonly people = computed(() => {
    const l = safeValue(this.lookups);
    const map = new Map<number, Person>();
    for (const e of l?.employeeRecords ?? []) {
      map.set(e.id, {
        name: `${e.firstName} ${e.lastName}`,
        code: e.employeeCode,
        departmentId: e.departmentId,
      });
    }
    for (const ref of l?.employees ?? []) {
      if (!map.has(ref.id)) {
        map.set(ref.id, { name: ref.displayName, code: ref.employeeCode, departmentId: null });
      }
    }
    return map;
  });
  protected readonly employeeOptions = computed(() =>
    [...this.people().entries()]
      .map(([id, p]) => ({ id, label: p.code ? `${p.code} · ${p.name}` : p.name }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  protected readonly items = computed(() => safeValue(this.page)?.items ?? []);
  protected readonly total = computed(() => safeValue(this.page)?.total ?? 0);
  protected readonly pageError = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
  protected readonly locked = computed(() => safeValue(this.summary)?.locked ?? false);
  protected readonly runStatus = computed(() => safeValue(this.summary)?.runStatus ?? null);

  /** Totals of the month (all items, whatever the other filters). */
  protected readonly totals = computed(() => {
    const rows = (safeValue(this.summary)?.components ?? []).map((t) => ({
      ...t,
      name: this.componentById().get(t.componentId)?.name ?? `Component #${t.componentId}`,
    }));
    const of = (type: string) => rows.filter((r) => r.componentType === type);
    const sum = (list: typeof rows) => round2(list.reduce((s, r) => s + r.amount, 0));
    const earnings = sum(of('Earning'));
    const deductions = sum(of('Deduction'));
    return {
      rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
      count: rows.reduce((s, r) => s + r.count, 0),
      earnings,
      deductions,
      net: round2(earnings - deductions),
    };
  });

  /** The month's totals beside the title (all items, whatever the other filters). */
  protected readonly summaryItems = computed<ListSummaryItem[]>(() => {
    const t = this.totals();
    const currency = this.currency();
    return [
      { label: 'Items', value: t.count, tone: 'primary' },
      {
        label: 'Earnings',
        value: `+${this.money(t.earnings)}`,
        tone: 'success',
        hint: `Earnings (${currency})`,
      },
      {
        label: 'Deductions',
        value: `−${this.money(t.deductions)}`,
        tone: 'danger',
        hint: `Deductions (${currency})`,
      },
      {
        label: 'Net effect',
        value: this.money(t.net),
        tone: 'info',
        hint: `Net effect (${currency})`,
      },
    ];
  });

  /** Filters in the Filter drawer that are applied (the month stays in the toolbar). */
  protected readonly filterCount = computed(
    () =>
      [this.departmentId(), this.componentId(), this.employeeId()].filter((v) => v !== null).length,
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const department = this.departmentId();
    if (department !== null) {
      chips.push({
        key: 'department',
        name: 'Department',
        label: this.departmentNames().get(department) ?? `#${department}`,
      });
    }
    const component = this.componentId();
    if (component !== null) {
      chips.push({
        key: 'component',
        name: 'Component',
        label: this.componentById().get(component)?.name ?? `#${component}`,
      });
    }
    const employee = this.employeeId();
    if (employee !== null) {
      chips.push({
        key: 'employee',
        name: 'Employee',
        label: this.employeeOptions().find((e) => e.id === employee)?.label ?? `#${employee}`,
      });
    }
    return chips;
  });

  protected readonly busy = signal(false);

  // ---- Row helpers -----------------------------------------------------------------------

  protected person(item: PayItem): Person {
    return (
      this.people().get(item.employeeId) ?? {
        name: `Employee #${item.employeeId}`,
        code: '',
        departmentId: null,
      }
    );
  }

  protected departmentOf(item: PayItem): string {
    const id = this.person(item).departmentId;
    return id === null ? '—' : (this.departmentNames().get(id) ?? '—');
  }

  protected component(item: PayItem): SalaryComponent | undefined {
    return this.componentById().get(item.componentId);
  }

  protected isOwn(item: PayItem): boolean {
    return item.employeeId === this.user.current().employeeId;
  }

  protected canChange(item: PayItem): boolean {
    return this.canEdit() && !item.locked && !this.isOwn(item);
  }

  protected money(value: number): string {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  protected stepMonth(step: number): void {
    this.month.set(addMonths(`${this.month()}-01`, step).slice(0, 7));
  }

  protected setMonth(value: string): void {
    if (/^\d{4}-\d{2}$/.test(value)) this.month.set(value);
  }

  protected removeChip(key: string): void {
    if (key === 'department') this.departmentId.set(null);
    if (key === 'component') this.componentId.set(null);
    if (key === 'employee') this.employeeId.set(null);
  }

  protected clearFilters(): void {
    this.departmentId.set(null);
    this.componentId.set(null);
    this.employeeId.set(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  // ---- Actions ---------------------------------------------------------------------------

  protected add(): void {
    this.openForm(null);
  }

  protected edit(item: PayItem): void {
    this.openForm(item);
  }

  private openForm(item: PayItem | null): void {
    const person = item ? this.person(item) : null;
    const data: PayItemFormData = {
      item,
      employeeLabel: person ? `${person.name}${person.code ? ` (${person.code})` : ''}` : '',
      month: this.month(),
      components: this.components().filter(
        (c) => c.status === 'Active' || c.id === item?.componentId,
      ),
      currency: this.currency(),
    };
    this.dialog
      .open<PayItemFormDialogComponent, PayItemFormData, PayItem>(PayItemFormDialogComponent, {
        data,
        width: '480px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(filter(Boolean))
      .subscribe(() => this.done(item ? 'Pay item saved.' : 'Pay item added.'));
  }

  protected generateBonus(): void {
    this.dialog
      .open<GenerateAttendanceBonusDialogComponent, GenerateAttendanceBonusData, number>(
        GenerateAttendanceBonusDialogComponent,
        {
          data: { month: this.month(), currency: this.currency() },
          width: '960px',
          maxWidth: '96vw',
        },
      )
      .afterClosed()
      .pipe(filter((changes) => changes !== undefined))
      .subscribe((changes) =>
        this.done(`Attendance bonus saved: ${changes} change${changes === 1 ? '' : 's'}.`),
      );
  }

  protected remove(item: PayItem): void {
    const label = `${this.component(item)?.name ?? 'Item'}, ${this.person(item).name}, ${this.periodName()}`;
    this.confirm
      .confirmDelete('Pay item', label)
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.busy.set(true);
        this.api.delete(item.id).subscribe({
          next: () => {
            this.busy.set(false);
            this.done('Pay item deleted.');
          },
          error: (error: unknown) => {
            this.busy.set(false);
            this.toast.error(error);
            this.reload();
          },
        });
      });
  }

  private done(message: string): void {
    this.toast.success(message);
    this.reload();
  }

  protected reload(): void {
    this.page.reload();
    this.summary.reload();
  }
}
