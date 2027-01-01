import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PageEvent } from '@angular/material/paginator';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Observable, catchError, filter, map, of, switchMap } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { Holiday } from '../../../core/models/attendance.models';
import { Employee } from '../../../core/models/employee.models';
import { LeaveApplication, LeaveType } from '../../../core/models/leave.models';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import {
  LeaveApplicationDataService,
  LeaveTypeDataService,
} from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { PeriodFilterComponent } from '../../../shared/components/period-filter/period-filter.component';
import { DateRange, periodOptions, presetRange } from '../../../shared/utilities/date-presets';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ExcelActionsComponent } from '../../../shared/components/excel/excel-actions.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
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
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  EmployeeRef,
  OrganizationLookupService,
  personName,
} from '../../organization/organization-lookups';
import {
  STATUS_TABS,
  StatusTab,
  canCancelApproved,
  NO_DATES,
  dateRangeLabel,
  dayPartText,
  daysText,
  leaveDays,
  overlapsRange,
  shortDate,
  startsSoon,
  statusLabel,
} from './leave-application-utils';
import {
  LeaveApplicationDetailsData,
  LeaveApplicationDetailsDialogComponent,
  LeaveApplicationDetailsResult,
} from './leave-application-details-dialog.component';
import {
  LeaveApplicationFormData,
  LeaveApplicationFormDialogComponent,
  LeaveApplicationFormResult,
} from './leave-application-form-dialog.component';

/** Rows per page at first. */
const PAGE_SIZE = 10;

/** The Period presets of the list: leave lies ahead as often as behind. */
type LeavePeriod = 'all' | 'today' | 'thisWeek' | 'thisMonth' | 'nextMonth' | 'lastMonth';
const LEAVE_PERIODS = periodOptions([
  'all',
  'today',
  'thisWeek',
  'thisMonth',
  'nextMonth',
  'lastMonth',
]);

export interface PersonInfo {
  name: string;
  code: string;
  companyId: number | null;
}

interface Row {
  app: LeaveApplication;
  person: PersonInfo;
  type: LeaveType | undefined;
  when: string;
  daysLine: string;
  soon: string | null;
  applied: string;
}

/** Leave applications: status tabs, a searchable list, details and the apply / edit form. */
@Component({
  selector: 'app-leave-applications-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    AvatarComponent,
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
    PeriodFilterComponent,
    SearchFieldComponent,
  ],
  templateUrl: './leave-applications-page.component.html',
  styleUrl: './leave-applications-page.component.scss',
})
export class LeaveApplicationsPageComponent {
  private readonly applicationsApi = inject(LeaveApplicationDataService);
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly holidaysApi = inject(HolidayDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;

  // UX only; the server enforces. Applying, submitting and withdrawing are leave:Create (every
  // employee); changing or deleting a draft follows leave:Edit / leave:Delete like the API.
  protected readonly canCreate = computed(() => this.permissions.can('leave:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('leave:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('leave:Delete'));
  /** Approvers (HR, managers) follow who is off today; employees see all their own requests. */
  private readonly canApprove = computed(() => this.permissions.can('leave:Approve'));

  /** The Status filter's choices (every status; "All" is the empty choice). */
  protected readonly statusOptions = STATUS_TABS.filter((t) => t.value !== 'all');
  /** `?q=` from the address, e.g. an employee code from the leave balances details. */
  readonly q = input<string | undefined>();

  protected readonly tab = signal<StatusTab>('all');
  protected readonly search = linkedSignal(() => this.q() ?? '');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly periods = LEAVE_PERIODS;
  /**
   * Which leave dates are shown: a preset or `custom` (the calendar). Approvers open on today,
   * unless a `?q=` link asks for someone's applications; everyone else opens on all dates.
   */
  protected readonly period = linkedSignal<boolean, LeavePeriod | 'custom'>({
    source: () => this.canApprove() && !this.q(),
    computation: (onToday) => (onToday ? 'today' : 'all'),
  });
  /** The dates picked on the calendar while the period is `custom`. */
  protected readonly customRange = signal<DateRange>(presetRange('today'));
  /**
   * The applied range: an application counts when its dates overlap it; no dates = all, undated
   * drafts included.
   */
  protected readonly range = computed<DateRange>(() => {
    const period = this.period();
    return period === 'custom' ? this.customRange() : presetRange(period);
  });

  protected readonly applications = rxResource({
    stream: () => this.applicationsApi.getAll(),
  });

  /** Employees, types and holidays: each falls back to an empty list (a 403 included). */
  protected readonly people = rxResource({
    stream: () =>
      this.lookupService
        .people()
        .pipe(
          map((p) =>
            p.employeeRecords.length
              ? (p.employeeRecords as (Employee | EmployeeRef)[])
              : p.employees,
          ),
        ),
  });
  private readonly typesRes = rxResource({
    stream: () => this.typesApi.getAll().pipe(catchError(() => of([] as LeaveType[]))),
  });
  private readonly holidaysRes = rxResource({
    stream: () => this.holidaysApi.getAll().pipe(catchError(() => of([] as Holiday[]))),
  });

  private readonly employees = computed(() => safeValue(this.people) ?? []);
  private readonly types = computed(() => safeValue(this.typesRes) ?? []);
  private readonly holidays = computed(() => safeValue(this.holidaysRes) ?? []);

  private readonly personById = computed(
    () =>
      new Map(
        this.employees().map((e) => [
          e.id,
          {
            name: personName(e),
            code: e.employeeCode,
            companyId: 'companyId' in e ? e.companyId : null,
          } satisfies PersonInfo,
        ]),
      ),
  );
  private readonly typeById = computed(() => new Map(this.types().map((t) => [t.id, t])));

  private readonly all = computed<Row[]>(() => {
    const today = todayIso();
    const people = this.personById();
    const types = this.typeById();
    return [...(safeValue(this.applications) ?? [])]
      .sort((a, b) => b.id - a.id)
      .map((app) => ({
        app,
        person: people.get(app.employeeId) ?? {
          name: `Employee #${app.employeeId}`,
          code: '',
          companyId: null,
        },
        type: types.get(app.leaveTypeId),
        when: dateRangeLabel(app.startDate, app.endDate) || NO_DATES,
        daysLine: app.startDate
          ? `${daysText(app.days)}${app.halfDay ? ` · ${dayPartText(app)}` : ''}`
          : '',
        soon: startsSoon(app, today),
        applied: shortDate(app.appliedOn),
      }));
  });

  /** The rows of the date range; the tab counts and the list both start from these. */
  private readonly inRange = computed(() => {
    const { from, to } = this.range();
    return this.all().filter((r) => overlapsRange(r.app, from, to));
  });

  protected readonly counts = computed(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const row of this.inRange()) {
      counts['all']++;
      counts[row.app.status] = (counts[row.app.status] ?? 0) + 1;
    }
    return counts;
  });

  protected readonly filtered = computed(() => {
    const tab = this.tab();
    const term = this.search().trim().toLowerCase();
    return this.inRange().filter(
      (r) =>
        (tab === 'all' || r.app.status === tab) &&
        (!term ||
          r.person.name.toLowerCase().includes(term) ||
          r.person.code.toLowerCase().includes(term) ||
          r.app.applicationNo.toLowerCase().includes(term) ||
          (r.app.reason ?? '').toLowerCase().includes(term) ||
          (r.type?.name.toLowerCase().includes(term) ?? false)),
    );
  });

  /** The current page; every matching row while the list is printed. */
  protected readonly rows = computed(() =>
    this.printer.printingAll()
      ? this.filtered()
      : pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title, over the leave dates shown; each one is a Status shortcut. */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const counts = this.counts();
    return [
      { label: 'Total applications', value: counts['all'] ?? 0, tone: 'primary', filter: 'all' },
      { label: 'Waiting', value: counts['Submitted'] ?? 0, tone: 'warning', filter: 'Submitted' },
      { label: 'Approved', value: counts['Approved'] ?? 0, tone: 'success', filter: 'Approved' },
      { label: 'Rejected', value: counts['Rejected'] ?? 0, tone: 'danger', filter: 'Rejected' },
    ];
  });

  /** Filters in the Filter drawer that are applied (the leave dates stay in the toolbar). */
  protected readonly filterCount = computed(() => (this.tab() === 'all' ? 0 : 1));

  protected readonly chips = computed<FilterChip[]>(() =>
    this.tab() === 'all'
      ? []
      : [{ key: 'status', name: 'Status', label: statusLabel(this.tab() as never) }],
  );

  /** The export overlaps the same leave dates as the list (API and mock alike). */
  protected readonly excelFilters = computed(() => {
    const { from, to } = this.range();
    return {
      ...(this.tab() === 'all' ? {} : { status: this.tab() }),
      ...(from && to ? { dateFrom: from, dateTo: to } : {}),
    };
  });
  protected readonly excelSummary = computed(() => {
    const { from, to } = this.range();
    const summary: string[] = [];
    if (from && to) {
      const dates = from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`;
      const preset = LEAVE_PERIODS.find((p) => p.key === this.period() && p.key !== 'custom');
      summary.push(`Leave dates: ${preset ? `${preset.label} (${dates})` : dates}`);
    }
    if (this.tab() !== 'all') summary.push(`Status: ${statusLabel(this.tab() as never)}`);
    return summary;
  });
  protected readonly errorText = computed(() =>
    this.applications.error() ? errorMessage(this.applications.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected statusText = statusLabel;

  protected setTab(tab: StatusTab): void {
    this.tab.set(tab);
    this.pageIndex.set(0);
  }

  /** A summary count was chosen: its status, or every status when it was already chosen. */
  protected onSummaryFilter(value: string | null): void {
    this.setTab((value ?? 'all') as StatusTab);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'status') this.setTab('all');
  }

  protected clearFilters(): void {
    this.setTab('all');
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** "Custom range" starts the calendar on the dates shown so far (today when there were none). */
  protected setPeriod(choice: LeavePeriod | 'custom'): void {
    if (choice === 'custom') {
      const { from, to } = this.range();
      this.customRange.set(from && to ? { from, to } : presetRange('today'));
    }
    this.period.set(choice);
    this.pageIndex.set(0);
  }

  /** From the calendar (custom period). */
  protected setRange({ from, to }: DateRange): void {
    if (!from || !to) return;
    this.customRange.set({ from, to });
    this.pageIndex.set(0);
  }

  // ---- Actions ------------------------------------------------------------------

  protected print(): void {
    this.printer.printAllRows();
  }

  protected openDetails(row: Row): void {
    const a = row.app;
    const today = todayIso();
    const data: LeaveApplicationDetailsData = {
      application: a,
      person: row.person,
      type: row.type,
      approverName: this.approverName(a),
      days: leaveDays(
        a.startDate,
        a.endDate,
        a.halfDay,
        this.weekendDays,
        this.holidays(),
        row.person.companyId,
        a.halfDayPeriod,
      ),
      canEdit: this.canEdit(),
      canDelete: this.canDelete(),
      canSubmit: this.canCreate(),
      canWithdraw: this.canCreate(),
      canCancel: this.canCreate() && canCancelApproved(a, today),
      unpaidDaysChanged: () => this.refresh(),
    };
    this.dialog
      .open<
        LeaveApplicationDetailsDialogComponent,
        LeaveApplicationDetailsData,
        LeaveApplicationDetailsResult
      >(LeaveApplicationDetailsDialogComponent, {
        data,
        width: '680px',
        maxWidth: '96vw',
        autoFocus: 'dialog',
      })
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(a);
        if (result === 'delete') this.remove(a);
        if (result === 'submit') this.submit(a);
        if (result === 'withdraw' || result === 'cancel') this.cancel(a, result);
      });
  }

  protected openForm(application: LeaveApplication | null = null): void {
    const data: LeaveApplicationFormData = {
      application,
      employees: this.employees(),
      types: this.types(),
      holidays: this.holidays(),
      weekendDays: this.weekendDays,
      ownEmployeeId: this.auth.session()?.employeeId ?? null,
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
        // Never let the saved application vanish behind the date range.
        const { from, to } = this.range();
        if (!overlapsRange(result.application, from, to)) this.setPeriod('all');
        this.refresh();
      });
  }

  private submit(a: LeaveApplication): void {
    this.run(
      this.confirm.confirm({
        title: 'Submit for approval?',
        message: `Send ${a.applicationNo} (${daysText(a.days)}) to the approver? You can't change it afterwards.`,
        confirmText: 'Submit',
      }),
      () => this.applicationsApi.submit(a.id),
      `${a.applicationNo} submitted for approval.`,
    );
  }

  private cancel(a: LeaveApplication, kind: 'withdraw' | 'cancel'): void {
    const withdraw = kind === 'withdraw';
    this.run(
      this.confirm.prompt({
        title: withdraw ? 'Withdraw this request?' : 'Cancel this leave?',
        message: withdraw
          ? `${a.applicationNo} will be withdrawn: the approver no longer sees it and its days return to the balance.`
          : `${a.applicationNo} will be cancelled and its days returned to the balance.`,
        label: 'Reason (optional)',
        required: false,
        confirmText: withdraw ? 'Withdraw request' : 'Cancel leave',
        destructive: true,
        maxLength: 250,
      }),
      (remarks) => this.applicationsApi.cancel(a.id, remarks ?? ''),
      withdraw ? `${a.applicationNo} withdrawn.` : `${a.applicationNo} cancelled.`,
    );
  }

  private remove(a: LeaveApplication): void {
    this.run(
      this.confirm.confirmDelete('Draft', a.applicationNo),
      () => this.applicationsApi.delete(a.id),
      `${a.applicationNo} deleted.`,
    );
  }

  /** Asks first; on a yes runs the call, then reports and reloads. */
  private run<T>(
    ask: Observable<T>,
    call: (answer: T) => Observable<unknown>,
    success: string,
  ): void {
    ask
      .pipe(
        filter((answer) => answer !== false && answer !== null),
        switchMap((answer) => call(answer)),
      )
      .subscribe({
        next: () => {
          this.toast.success(success);
          this.refresh();
        },
        error: (error: unknown) => this.toast.error(error),
      });
  }

  private approverName(a: LeaveApplication): string | null {
    return (
      a.actionedByName ||
      (a.approverId ? (this.personById().get(a.approverId)?.name ?? null) : null)
    );
  }

  private refresh(): void {
    this.applications.reload();
  }
}
