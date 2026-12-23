import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MonthPickerDirective } from '../../../shared/forms/month-picker';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { EMPTY, Observable, catchError, expand, filter, map, of, reduce, switchMap } from 'rxjs';
import { Fine, FineFilter, FineState, FineType } from '../../../core/models/fine.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  FineDataService,
  FineTypeDataService,
} from '../../../core/services/data/fine-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { FINE_STATE_TONES, isFree } from '../../../core/utilities/fines';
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
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { addMonths, endOfMonth, startOfMonth, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { FineFormData, FineFormDialogComponent } from './fine-form-dialog.component';
import { GenerateFinesData, GenerateFinesDialogComponent } from './generate-fines-dialog.component';

/** Rows per page at first. */
const PAGE_SIZE = 10;
/** The largest page the API serves; bulk approval reads the pending fines in pages of it. */
const BULK_PAGE = 200;
const MAX_BULK = 1000;
/** The Total fines summary count: no State filter. */
const ALL_STATES = 'all';

/** The fines of the staff: list, totals by employee, entering, generating and deciding. */
@Component({
  selector: 'app-staff-fines-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatDatepickerModule,
    MonthPickerDirective,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatSelectModule,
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
    StatusBadgeComponent,
  ],
  templateUrl: './staff-fines-page.component.html',
  styleUrl: './staff-fines-page.component.scss',
})
export class StaffFinesPageComponent {
  private readonly api = inject(FineDataService);
  private readonly typesApi = inject(FineTypeDataService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly user = inject(CurrentUserService);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  /** UX only (the server enforces). */
  protected readonly canCreate = computed(() => this.permissions.can('fines:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('fines:Edit'));
  protected readonly canApprove = computed(() => this.permissions.can('fines:Approve'));

  // ---- Filters ---------------------------------------------------------------------------

  protected readonly tones = FINE_STATE_TONES;
  protected readonly view = signal<'list' | 'staff'>('list');
  /** yyyy-MM, or empty for every month. */
  protected readonly month = signal(todayIso().slice(0, 7));
  protected readonly state = signal<FineState | null>(null);
  protected readonly typeId = signal<number | null>(null);
  /** The search term (the search field debounces it). */
  protected readonly search = signal('');
  /** Set by choosing a row of the staff view. */
  protected readonly employee = signal<{ id: number; name: string } | null>(null);

  private readonly filters = computed<Partial<FineFilter>>(() => {
    const month = this.month();
    return {
      fineTypeId: this.typeId(),
      employeeId: this.employee()?.id ?? null,
      dateFrom: month ? `${month}-01` : null,
      dateTo: month ? endOfMonth(`${month}-01`) : null,
    };
  });
  private readonly listFilters = computed(() => ({ ...this.filters(), state: this.state() }));
  /** Any change of the filters starts at the first page. */
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly pageIndex = linkedSignal({
    source: () => [this.listFilters(), this.search(), this.pageSize()],
    computation: () => 0,
  });

  // ---- Data ------------------------------------------------------------------------------

  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: this.pageSize(),
      search: this.search(),
      filters: this.listFilters(),
      sort: { active: 'date', direction: 'desc' as const },
    }),
    stream: ({ params }) => this.api.query(params),
  });
  protected readonly totals = rxResource({
    params: () => ({ search: this.search(), filters: this.filters() }),
    stream: ({ params }) => this.api.summary(params.search, params.filters),
  });
  protected readonly staff = rxResource({
    params: () =>
      this.view() === 'staff' ? { search: this.search(), filters: this.filters() } : undefined,
    stream: ({ params }) => this.api.byEmployee(params.search, params.filters),
  });
  /** The Refresh button turns while the list, the totals or the staff view loads. */
  protected readonly refreshing = computed(
    () => this.page.isLoading() || this.totals.isLoading() || this.staff.isLoading(),
  );
  private readonly typeList = rxResource({
    stream: () => this.typesApi.getAll().pipe(catchError(() => of([] as FineType[]))),
  });

  protected readonly types = computed(() => safeValue(this.typeList) ?? []);
  /** Approved fines of these types are not deducted until the type has an approval number. */
  protected readonly unapprovedTypes = computed(() =>
    this.types()
      .filter((t) => t.status === 'Active' && !t.approvalReference)
      .map((t) => t.name)
      .join(', '),
  );
  protected readonly fines = computed(() => safeValue(this.page)?.items ?? []);
  protected readonly total = computed(() => safeValue(this.page)?.total ?? 0);
  protected readonly chips = computed(() => safeValue(this.totals) ?? []);
  protected readonly pendingCount = computed(
    () => this.chips().find((c) => c.state === 'Pending')?.count ?? 0,
  );
  protected readonly staffRows = computed(() => safeValue(this.staff) ?? []);

  /**
   * Counts beside the title, over the month, type, employee and search (every state). Each one
   * is a shortcut to the State filter of the list view.
   */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const totals = safeValue(this.totals);
    const count = (state: FineState) => totals?.find((c) => c.state === state)?.count ?? 0;
    const item = (label: string, state: FineState, tone: ListSummaryItem['tone']) => ({
      label,
      value: totals ? count(state) : null,
      tone,
      filter: state,
    });
    return [
      {
        label: 'Total fines',
        value: totals ? totals.reduce((sum, c) => sum + c.count, 0) : null,
        tone: 'primary',
        filter: ALL_STATES,
      },
      item('Pending', 'Pending', 'warning'),
      item('Approved', 'Approved', 'success'),
      item('In payroll', 'In payroll', 'info'),
    ];
  });

  /** The summary count that matches the list's State filter; none in the staff view. */
  protected readonly summaryFilter = computed<string | null>(() =>
    this.view() === 'list' ? (this.state() ?? ALL_STATES) : null,
  );

  /** Filters in the Filter drawer that apply to the view shown (the month stays in the toolbar). */
  protected readonly filterCount = computed(
    () =>
      (this.view() === 'list' && this.state() ? 1 : 0) +
      (this.typeId() ? 1 : 0) +
      (this.employee() ? 1 : 0),
  );

  protected readonly filterChips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const state = this.state();
    const typeId = this.typeId();
    const employee = this.employee();
    if (state && this.view() === 'list') chips.push({ key: 'state', name: 'State', label: state });
    if (typeId) {
      const label = this.types().find((t) => t.id === typeId)?.name ?? `Type #${typeId}`;
      chips.push({ key: 'type', name: 'Fine type', label });
    }
    if (employee) chips.push({ key: 'employee', name: 'Employee', label: employee.name });
    return chips;
  });
  protected readonly pageError = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
  protected readonly staffError = computed(() =>
    this.staff.error() ? errorMessage(this.staff.error()) : '',
  );
  protected readonly busy = signal(false);

  // ---- Selection -------------------------------------------------------------------------

  /** Cleared whenever the rows change. */
  protected readonly selected = linkedSignal<readonly Fine[], ReadonlySet<number>>({
    source: () => this.fines(),
    computation: () => new Set(),
  });
  protected readonly selectable = computed(() => this.fines().filter((f) => f.state === 'Pending'));
  protected readonly allSelected = computed(
    () => this.selectable().length > 0 && this.selected().size === this.selectable().length,
  );

  protected toggle(id: number): void {
    const next = new Set(this.selected());
    if (!next.delete(id)) next.add(id);
    this.selected.set(next);
  }

  protected toggleAll(): void {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.selectable().map((f) => f.id)));
  }

  // ---- Row rules (the service decides; these only hide what cannot work) -------------------

  protected isOwn(f: Fine): boolean {
    return f.employeeId === this.user.current().employeeId;
  }

  protected canChange(f: Fine): boolean {
    return this.canEdit() && f.state === 'Pending' && f.lateMinutes === null && !this.isOwn(f);
  }

  protected canDecide(f: Fine): boolean {
    return this.canApprove() && !this.isOwn(f);
  }

  protected canWaive(f: Fine): boolean {
    return this.canDecide(f) && (f.state === 'Pending' || f.state === 'Approved') && isFree(f);
  }

  protected canReopen(f: Fine): boolean {
    return this.canDecide(f) && ['Approved', 'Waived', 'Rejected'].includes(f.state) && isFree(f);
  }

  protected hasActions(f: Fine): boolean {
    return (
      this.canChange(f) ||
      this.canWaive(f) ||
      this.canReopen(f) ||
      (this.canDecide(f) && f.state === 'Pending')
    );
  }

  // ---- Template helpers ------------------------------------------------------------------

  protected money(value: number): string {
    return value.toLocaleString('en-US');
  }

  protected removeChip(key: string): void {
    if (key === 'state') this.state.set(null);
    if (key === 'type') this.typeId.set(null);
    if (key === 'employee') this.employee.set(null);
  }

  /**
   * A summary count was chosen: the list view with that state, or every state when it was
   * already chosen (or Total was).
   */
  protected onSummaryFilter(value: string | null): void {
    this.view.set('list');
    this.state.set(value === null || value === ALL_STATES ? null : (value as FineState));
  }

  /** "Clear all" (the drawer's and the chips'): state, type and employee; the month stays. */
  protected clearFilters(): void {
    this.state.set(null);
    this.typeId.set(null);
    this.employee.set(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected stepMonth(step: number): void {
    const from = this.month() ? `${this.month()}-01` : startOfMonth(todayIso());
    this.month.set(addMonths(from, step).slice(0, 7));
  }

  protected showStaff(id: number, name: string): void {
    this.employee.set({ id, name });
    this.view.set('list');
  }

  // ---- Actions ---------------------------------------------------------------------------

  protected add(): void {
    this.openForm(null);
  }

  protected edit(fine: Fine): void {
    this.openForm(fine);
  }

  private openForm(fine: Fine | null): void {
    const data: FineFormData = {
      fine,
      types: this.types().filter(
        (t) => t.kind === 'Manual' && (t.status === 'Active' || t.id === fine?.fineTypeId),
      ),
      currency: this.currency(),
    };
    this.dialog
      .open<FineFormDialogComponent, FineFormData, Fine>(FineFormDialogComponent, {
        data,
        width: '480px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(filter(Boolean))
      .subscribe(() => this.done(fine ? 'Fine saved.' : 'Fine added. Approve it to deduct it.'));
  }

  protected generate(): void {
    const data: GenerateFinesData = {
      month: this.month() || todayIso().slice(0, 7),
      currency: this.currency(),
    };
    this.dialog
      .open<GenerateFinesDialogComponent, GenerateFinesData, number>(GenerateFinesDialogComponent, {
        data,
        width: '760px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(filter((count): count is number => count !== undefined))
      .subscribe((count) => this.done(`${count} attendance fine(s) updated.`));
  }

  protected approveSelected(): void {
    this.approveIds([...this.selected()]);
  }

  protected approveOne(fine: Fine): void {
    this.approveIds([fine.id]);
  }

  /** Every pending fine of the current filters, on all pages. */
  protected approveAllPending(): void {
    this.confirm
      .confirm({
        title: 'Approve all pending fines?',
        message: `${this.pendingCount()} pending fine(s) of ${this.month() || 'every month'} with the current filters will be approved. The next payroll deducts them.`,
        confirmText: 'Approve all',
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.pendingIds()),
      )
      .subscribe({
        next: (ids) => this.approveIds(ids),
        error: (error: unknown) => this.toast.error(error),
      });
  }

  private pendingIds(): Observable<number[]> {
    const read = (pageIndex: number) =>
      this.api.query({
        pageIndex,
        pageSize: BULK_PAGE,
        search: this.search(),
        filters: { ...this.filters(), state: 'Pending' },
      });
    return read(0).pipe(
      expand((page) =>
        (page.pageIndex + 1) * page.pageSize < Math.min(page.total, MAX_BULK)
          ? read(page.pageIndex + 1)
          : EMPTY,
      ),
      reduce((ids, page) => [...ids, ...page.items.map((f) => f.id)], [] as number[]),
      map((ids) => ids.slice(0, MAX_BULK)),
    );
  }

  private approveIds(ids: readonly number[]): void {
    if (!ids.length) return;
    this.busy.set(true);
    this.api.approve(ids).subscribe({
      next: ({ approved, skipped }) => {
        this.busy.set(false);
        if (skipped.length) {
          const [first] = skipped;
          this.toast.error({
            code: 'Conflict',
            message: `${approved} approved, ${skipped.length} left out. ${first.employeeCode} ${first.date}: ${first.reason}`,
          });
          this.reload();
        } else {
          this.done(`${approved} fine(s) approved.`);
        }
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  protected reject(fine: Fine): void {
    this.withReason('Reject this fine?', 'Reject', 'Fine rejected.', fine, (reason) =>
      this.api.reject(fine.id, reason),
    );
  }

  protected waive(fine: Fine): void {
    this.withReason('Waive this fine?', 'Waive', 'Fine waived.', fine, (reason) =>
      this.api.waive(fine.id, reason),
    );
  }

  private withReason(
    title: string,
    confirmText: string,
    done: string,
    fine: Fine,
    run: (reason: string) => Observable<Fine>,
  ): void {
    this.confirm
      .prompt({
        title,
        message: `${fine.employeeName}, ${fine.date}: ${fine.typeName} ${this.currency()} ${this.money(fine.amount)}`,
        label: 'Reason',
        required: true,
        confirmText,
      })
      .pipe(filter((text): text is string => text !== null))
      .subscribe((reason) => this.act(run(reason), done));
  }

  protected reopen(fine: Fine): void {
    this.act(this.api.reopen(fine.id), 'Fine is pending again.');
  }

  protected remove(fine: Fine): void {
    this.confirm
      .confirmDelete('Fine', `${fine.typeName}, ${fine.employeeName}, ${fine.date}`)
      .pipe(filter(Boolean))
      .subscribe(() => this.act(this.api.delete(fine.id), 'Fine deleted.'));
  }

  private act(request: Observable<unknown>, message: string): void {
    this.busy.set(true);
    request.subscribe({
      next: () => {
        this.busy.set(false);
        this.done(message);
      },
      error: (error: unknown) => this.failed(error),
    });
  }

  private failed(error: unknown): void {
    this.busy.set(false);
    this.toast.error(error);
    this.reload();
  }

  private done(message: string): void {
    this.toast.success(message);
    this.reload();
  }

  protected reload(): void {
    this.page.reload();
    this.totals.reload();
    this.staff.reload();
  }
}
