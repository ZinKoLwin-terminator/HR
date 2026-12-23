import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { Router } from '@angular/router';
import { catchError, filter, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { Holiday } from '../../../core/models/attendance.models';
import { Employee } from '../../../core/models/employee.models';
import {
  EmployeeLeaveBalances,
  LeaveBalance,
  LeavePolicy,
  LeaveType,
} from '../../../core/models/leave.models';
import { AuthService } from '../../../core/services/auth.service';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import {
  LeaveBalanceDataService,
  LeavePolicyDataService,
  LeaveTypeDataService,
} from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  balanceAsOf,
  balanceYearOptions,
  matchLeavePolicy,
  monthsBetween,
} from '../../../core/utilities/leave-balance';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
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
import { todayIso } from '../../../shared/utilities/date.util';
import { readAllPages } from '../../../shared/utilities/paged-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';
import {
  LeaveApplicationFormData,
  LeaveApplicationFormDialogComponent,
  LeaveApplicationFormResult,
} from '../leave-applications/leave-application-form-dialog.component';
import {
  LeaveBalanceDetailsData,
  LeaveBalanceDetailsDialogComponent,
  LeaveBalanceDetailsResult,
} from './leave-balance-details-dialog.component';
import {
  BalanceView,
  CellTone,
  LOW_BALANCE_DAYS,
  SUMMARY_CODES,
  TypeUsage,
  cellTone,
  columnTypes,
  days,
  entitlementSource,
  hasLowBalance,
  hasPendingLeave,
  shortTypeName,
  typeUsage,
  usageBar,
} from './leave-balance-utils';

/** Rows per page at first. */
const PAGE_SIZE = 10;
/** Most employees read for a year (the API serves 200 per page). */
const ROW_CAP = 5000;

interface Cell {
  balance: LeaveBalance;
  tone: CellTone;
  bar: { taken: number; pending: number };
}

interface Row {
  data: EmployeeLeaveBalances;
  /** One per column; null when the employee has no balance of that type. */
  cells: (Cell | null)[];
}

/**
 * Leave balances: company-wide use per leave type beside the title, then one row per employee with the days left
 * of each leave type. A row opens every balance of the employee with where its days come from.
 */
@Component({
  selector: 'app-leave-balances',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    AvatarComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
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
    SearchFieldComponent,
  ],
  templateUrl: './leave-balances.component.html',
  styleUrl: './leave-balances.component.scss',
})
export class LeaveBalancesComponent {
  private readonly balancesApi = inject(LeaveBalanceDataService);
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly policiesApi = inject(LeavePolicyDataService);
  private readonly holidaysApi = inject(HolidayDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;

  protected readonly currentYear = new Date().getFullYear();
  protected readonly yearOptions = balanceYearOptions(this.currentYear);
  protected readonly lowDays = LOW_BALANCE_DAYS;
  protected readonly days = days;

  protected readonly year = signal(this.currentYear);
  protected readonly search = signal('');
  protected readonly departmentId = signal<number | null>(null);
  protected readonly view = signal<BalanceView>('all');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);

  // UX only; the server enforces.
  private readonly canApply = computed(() => this.permissions.can('leave:Create'));

  /** The Balance filter's choices ("All" is the empty choice). */
  protected readonly viewOptions: readonly { value: Exclude<BalanceView, 'all'>; label: string }[] =
    [
      { value: 'low', label: 'Low balance' },
      { value: 'pending', label: 'Has pending leave' },
    ];

  /** Every employee's balances for the year (the cards are company-wide; filters apply here). */
  protected readonly balances = rxResource({
    params: () => ({ year: this.year() }),
    stream: ({ params }) =>
      readAllPages(
        (r) =>
          this.balancesApi.query({
            year: params.year,
            search: '',
            departmentId: null,
            branchId: null,
            pageIndex: r.pageIndex,
            pageSize: r.pageSize,
            sort: { active: 'employeeCode', direction: 'asc' },
          }),
        {},
        ROW_CAP,
      ),
  });
  /** Keeps the previous year on screen while the next one loads. */
  private readonly loaded = linkedSignal<
    EmployeeLeaveBalances[] | undefined,
    EmployeeLeaveBalances[] | undefined
  >({
    source: () => safeValue(this.balances)?.items,
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly all = computed(() => this.loaded() ?? []);

  // Lookups: each falls back to an empty list (a 403 included).
  private readonly org = rxResource({ stream: () => this.lookupService.organization() });
  private readonly people = rxResource({ stream: () => this.lookupService.people() });
  private readonly typesRes = rxResource({
    stream: () => this.typesApi.getAll().pipe(catchError(() => of([] as LeaveType[]))),
  });
  private readonly policiesRes = rxResource({
    stream: () => this.policiesApi.getAll().pipe(catchError(() => of([] as LeavePolicy[]))),
  });
  private readonly holidaysRes = rxResource({
    stream: () => this.holidaysApi.getAll().pipe(catchError(() => of([] as Holiday[]))),
  });

  private readonly types = computed(() => safeValue(this.typesRes) ?? []);
  protected readonly departmentOptions = computed(() =>
    options(safeValue(this.org)?.departments ?? [], (d) => d.name),
  );

  /**
   * The table's columns. From the leave types when they are readable, else from the balances
   * themselves (types open to everyone appear in every row).
   */
  protected readonly columns = computed(() => {
    const types = columnTypes(this.types());
    if (types.length) {
      return types.map((t) => ({ id: t.id, label: shortTypeName(t.name), color: t.color }));
    }
    const first = this.all()[0]?.balances ?? [];
    return first
      .filter((b) =>
        this.all().every((r) => r.balances.some((x) => x.leaveTypeId === b.leaveTypeId)),
      )
      .map((b) => ({ id: b.leaveTypeId, label: shortTypeName(b.name), color: b.color }));
  });

  // ---- Summary ----------------------------------------------------------------------

  protected readonly usage = computed(() =>
    SUMMARY_CODES.map((code) => typeUsage(this.all(), code)).filter(
      (u): u is TypeUsage => u !== null,
    ),
  );
  protected readonly lowCount = computed(() => this.all().filter(hasLowBalance).length);

  /** Beside the title, company-wide for the year: employees, use per leave type, low balances. */
  protected readonly summary = computed<ListSummaryItem[]>(() => [
    { label: 'Employees', value: this.all().length, tone: 'primary' },
    ...this.usage().map<ListSummaryItem>((u) => ({
      label: `${u.name} used`,
      value: `${u.percent}%`,
      tone: 'info',
      hint: `${days(u.taken)} of ${days(u.entitled)} days taken company-wide`,
    })),
    {
      label: 'Low balance',
      value: this.lowCount(),
      tone: 'warning',
      hint: `${LOW_BALANCE_DAYS} or fewer annual or casual days left`,
    },
  ]);

  // ---- List -------------------------------------------------------------------------

  protected readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    const dept = this.departmentId();
    const view = this.view();
    return this.all().filter(
      (r) =>
        (dept === null || r.departmentId === dept) &&
        (view === 'all' || (view === 'low' ? hasLowBalance(r) : hasPendingLeave(r))) &&
        (!term ||
          r.employeeName.toLowerCase().includes(term) ||
          r.employeeCode.toLowerCase().includes(term)),
    );
  });

  protected readonly rows = computed<Row[]>(() => {
    const columns = this.columns();
    return pageSlice(this.filtered(), this.pageIndex(), this.pageSize()).map((data) => ({
      data,
      cells: columns.map((c) => {
        const balance = data.balances.find((b) => b.leaveTypeId === c.id);
        return balance ? { balance, tone: cellTone(balance), bar: usageBar(balance) } : null;
      }),
    }));
  });

  /** Filters of the Excel export (the year decides which balances are written). */
  protected readonly excelFilters = computed<Record<string, unknown>>(() => ({
    year: this.year(),
    ...(this.departmentId() === null ? {} : { departmentId: this.departmentId() }),
  }));
  protected readonly excelSummary = computed(() => {
    const dept = this.departmentOptions().find((o) => o.value === this.departmentId());
    return [`Year: ${this.year()}`, ...(dept ? [`Department: ${dept.label}`] : [])];
  });

  /** Filters in the Filter drawer that are applied (the year stays in the toolbar). */
  protected readonly filterCount = computed(
    () => (this.departmentId() === null ? 0 : 1) + (this.view() === 'all' ? 0 : 1),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const dept = this.departmentOptions().find((o) => o.value === this.departmentId());
    if (dept) chips.push({ key: 'department', name: 'Department', label: dept.label });
    const view = this.viewOptions.find((v) => v.value === this.view());
    if (view) chips.push({ key: 'balance', name: 'Balance', label: view.label });
    return chips;
  });

  protected readonly errorText = computed(() =>
    this.balances.error() ? errorMessage(this.balances.error()) : '',
  );

  // ---- Template helpers -------------------------------------------------------------

  protected setYear(value: number | string): void {
    this.year.set(Number(value) || this.currentYear);
    this.pageIndex.set(0);
  }

  protected setDepartment(value: number | null): void {
    this.departmentId.set(value);
    this.pageIndex.set(0);
  }

  protected setView(view: BalanceView): void {
    this.view.set(view);
    this.pageIndex.set(0);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'department') this.setDepartment(null);
    if (key === 'balance') this.setView('all');
  }

  protected clearFilters(): void {
    this.departmentId.set(null);
    this.setView('all');
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** Screen-reader text of a cell: "Annual: 15 of 22 days left, 3 waiting for approval". */
  protected cellLabel(column: { label: string }, b: LeaveBalance): string {
    const pending = b.pending > 0 ? `, ${days(b.pending)} waiting for approval` : '';
    return `${column.label}: ${days(b.available)} of ${days(b.entitled)} days left${pending}`;
  }

  // ---- Details ----------------------------------------------------------------------

  protected openDetails(row: Row): void {
    const data = row.data;
    const year = this.year();
    const record = (safeValue(this.people)?.employeeRecords ?? []).find(
      (e) => e.id === data.employeeId,
    );
    const grade = record
      ? (safeValue(this.org)?.jobGrades.find((g) => g.id === record.jobGradeId) ?? null)
      : null;
    const details: LeaveBalanceDetailsData = {
      row: data,
      year,
      types: this.types(),
      grade,
      employmentType: record?.employmentType ?? null,
      sources: this.sources(data, record, year),
      canApply: this.canApply(),
    };
    this.dialog
      .open<LeaveBalanceDetailsDialogComponent, LeaveBalanceDetailsData, LeaveBalanceDetailsResult>(
        LeaveBalanceDetailsDialogComponent,
        {
          data: details,
          width: '720px',
          maxWidth: '96vw',
          autoFocus: 'dialog',
        },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'applications') {
          void this.router.navigate(['/leave/applications'], {
            queryParams: { q: data.employeeCode },
          });
        }
        if (result === 'apply') this.apply(data.employeeId);
      });
  }

  /** Where each entitlement comes from, when the employee record and the policies are readable. */
  private sources(
    data: EmployeeLeaveBalances,
    record: Employee | undefined,
    year: number,
  ): Map<number, string> {
    const sources = new Map<number, string>();
    const policies = safeValue(this.policiesRes);
    const types = new Map(this.types().map((t) => [t.id, t]));
    if (!record || !policies) return sources;
    const months = monthsBetween(record.joiningDate, balanceAsOf(year, todayIso()));
    for (const b of data.balances) {
      const type = types.get(b.leaveTypeId);
      if (!type) continue;
      sources.set(
        b.leaveTypeId,
        entitlementSource(type, matchLeavePolicy(type.id, policies, record, months)),
      );
    }
    return sources;
  }

  private apply(employeeId: number): void {
    const people = safeValue(this.people);
    const data: LeaveApplicationFormData = {
      application: null,
      employees: people?.employeeRecords.length
        ? people.employeeRecords
        : (people?.employees ?? []),
      types: this.types(),
      holidays: safeValue(this.holidaysRes) ?? [],
      weekendDays: this.weekendDays,
      ownEmployeeId: this.auth.session()?.employeeId ?? null,
      employeeId,
    };
    this.dialog
      .open<
        LeaveApplicationFormDialogComponent,
        LeaveApplicationFormData,
        LeaveApplicationFormResult
      >(LeaveApplicationFormDialogComponent, {
        data,
        width: '680px',
        maxWidth: '96vw',
        disableClose: true,
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((result): result is LeaveApplicationFormResult => !!result))
      .subscribe((result) => {
        const no = result.application.applicationNo;
        this.toast.success(
          result.submitted ? `${no} submitted for approval.` : `${no} saved as a draft.`,
        );
        this.balances.reload();
      });
  }
}
