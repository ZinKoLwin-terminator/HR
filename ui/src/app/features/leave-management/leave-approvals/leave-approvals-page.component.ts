import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { catchError, filter, forkJoin, map, of, switchMap } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { Holiday } from '../../../core/models/attendance.models';
import { Employee } from '../../../core/models/employee.models';
import {
  DatedLeaveApplication,
  LeaveApplication,
  LeaveBalance,
  LeaveStatus,
  LeaveType,
  UnpaidLeavePreview,
  hasDates,
} from '../../../core/models/leave.models';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import {
  LeaveApplicationDataService,
  LeaveBalanceDataService,
  LeaveDecision,
  LeaveTypeDataService,
} from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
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
  LeaveApplicationDetailsData,
  LeaveApplicationDetailsDialogComponent,
  LeaveApplicationDetailsResult,
} from '../leave-applications/leave-application-details-dialog.component';
import {
  canCancelApproved,
  dateRangeLabel,
  daysText,
  leaveDays,
  remarksText,
  shortDate,
  statusLabel,
} from '../leave-applications/leave-application-utils';
import { LeaveDayCellsComponent } from '../leave-applications/leave-day-cells.component';
import { UnpaidDaysNoticeComponent } from '../leave-applications/unpaid-days-notice.component';
import {
  BalanceView,
  Countdown,
  TeamCover,
  TeamMember,
  actorName,
  balanceView,
  canDecide,
  countdown,
  coverTitle,
  num,
  queueOrder,
  teamCover,
} from './leave-approval-utils';

/** " · afternoon", " · half day" or nothing. */
function halfDayText(a: LeaveApplication): string {
  if (!a.halfDay) return '';
  return a.halfDayPeriod ? ` · ${a.halfDayPeriod.toLowerCase()}` : ' · half day';
}

/** How long a decision can be undone before it is sent. */
const UNDO_MS = 6000;
/** History rows per page at first. */
const PAGE_SIZE = 10;
/** The decision tab's statuses, as the Decision filter lists them. */
const DECIDED: readonly Decided[] = ['Approved', 'Rejected', 'Cancelled'];
const REMARKS_MAX = 250;

type Tab = 'waiting' | 'history';
type Decided = Extract<LeaveStatus, 'Approved' | 'Rejected' | 'Cancelled'>;
type HistoryFilter = 'all' | Decided;

interface Person {
  name: string;
  code: string;
  companyId: number | null;
  departmentId: number | null;
}

interface Held {
  decision: LeaveDecision;
  remarks: string;
}

interface QueueRow {
  app: DatedLeaveApplication;
  person: Person;
  type: LeaveType | undefined;
  color: string;
  typeName: string;
  daysLine: string;
  when: string;
  countdown: Countdown;
  cover: TeamCover | null;
  balance: BalanceView | null;
  missingDocument: boolean;
  decidable: boolean;
}

interface HistoryRow {
  app: DatedLeaveApplication;
  person: Person;
  type: LeaveType | undefined;
  color: string;
  typeName: string;
  when: string;
  by: string;
  on: string;
  remarks: string | null;
}

/**
 * Leave approvals: a queue of waiting requests (the soonest start first) beside a review panel with
 * the days, balance and team cover, where the request is approved or rejected. A decision waits for
 * the Undo window of its toast before it is sent. The second tab is the decision history.
 */
@Component({
  selector: 'app-leave-approvals-page',
  host: { class: 'list-page' },
  imports: [
    NgTemplateOutlet,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    AvatarComponent,
    EmptyStateComponent,
    ExcelActionsComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    LeaveDayCellsComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
    UnpaidDaysNoticeComponent,
  ],
  templateUrl: './leave-approvals-page.component.html',
  styleUrl: './leave-approvals-page.component.scss',
})
export class LeaveApprovalsPageComponent {
  private readonly applicationsApi = inject(LeaveApplicationDataService);
  private readonly balancesApi = inject(LeaveBalanceDataService);
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly holidaysApi = inject(HolidayDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);
  private readonly user = inject(CurrentUserService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;

  /** `?tab=history` opens the decision history. */
  readonly tab = input<string>();

  protected readonly view = linkedSignal<Tab>(() =>
    this.tab() === 'history' ? 'history' : 'waiting',
  );
  protected readonly search = signal('');
  protected readonly historyFilter = signal<HistoryFilter>('all');
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly remarksMax = REMARKS_MAX;
  protected readonly decided = DECIDED;

  private readonly remarksBox = viewChild<ElementRef<HTMLTextAreaElement>>('remarksBox');
  private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

  // ---- Data -----------------------------------------------------------------------------

  protected readonly applications = rxResource({
    stream: () => this.applicationsApi.getAll(),
  });

  /** Full records with employees:View (every approver role has it): department for team cover. */
  private readonly peopleRes = rxResource({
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
  private readonly orgRes = rxResource({ stream: () => this.lookupService.organization() });
  private readonly typesRes = rxResource({
    stream: () => this.typesApi.getAll().pipe(catchError(() => of([] as LeaveType[]))),
  });
  private readonly holidaysRes = rxResource({
    stream: () => this.holidaysApi.getAll().pipe(catchError(() => of([] as Holiday[]))),
  });

  private readonly holidays = computed(() => safeValue(this.holidaysRes) ?? []);
  private readonly typeById = computed(
    () => new Map((safeValue(this.typesRes) ?? []).map((t) => [t.id, t])),
  );
  private readonly departmentName = computed(
    () => new Map((safeValue(this.orgRes)?.departments ?? []).map((d) => [d.id, d.name])),
  );

  private readonly personById = computed(
    () =>
      new Map(
        (safeValue(this.peopleRes) ?? []).map((e) => [
          e.id,
          {
            name: personName(e),
            code: e.employeeCode,
            companyId: 'companyId' in e ? e.companyId : null,
            departmentId: 'departmentId' in e ? e.departmentId : null,
          } satisfies Person,
        ]),
      ),
  );

  private readonly members = computed(() => {
    const members = new Map<number, TeamMember>();
    for (const e of safeValue(this.peopleRes) ?? []) {
      members.set(e.id, {
        id: e.id,
        name: personName(e),
        departmentId: 'departmentId' in e ? e.departmentId : null,
        employmentStatus: 'employmentStatus' in e ? e.employmentStatus : null,
      });
    }
    return members;
  });

  /** Decisions shown as made while their Undo window is open; sent when it closes. */
  private readonly held = signal<ReadonlyMap<number, Held>>(new Map());

  /** Every application with the held decisions applied. */
  private readonly effective = computed<LeaveApplication[]>(() => {
    const held = this.held();
    const me = this.user.current().displayName;
    const today = todayIso();
    return (safeValue(this.applications) ?? []).map((a) => {
      const h = held.get(a.id);
      return h
        ? {
            ...a,
            status: h.decision,
            actionedOn: today,
            actionedByName: me,
            approverRemarks: h.remarks || null,
          }
        : a;
    });
  });

  /** Balances of everyone waiting, for the year each request starts in. */
  private readonly balanceKeys = computed(() =>
    [
      ...new Set(
        (safeValue(this.applications) ?? [])
          .filter((a) => a.status === 'Submitted' && hasDates(a))
          .map((a) => `${a.employeeId}:${a.startDate!.slice(0, 4)}`),
      ),
    ]
      .sort()
      .join(','),
  );
  private readonly balancesRes = rxResource({
    params: () => this.balanceKeys(),
    stream: ({ params }) => {
      const keys = params ? params.split(',') : [];
      if (!keys.length) return of(new Map<string, LeaveBalance[]>());
      return forkJoin(
        keys.map((key) => {
          const [employeeId, year] = key.split(':').map(Number);
          return this.balancesApi.getForEmployee(employeeId, year).pipe(
            catchError(() => of([] as LeaveBalance[])),
            map((lines) => [key, lines] as const),
          );
        }),
      ).pipe(map((entries) => new Map<string, LeaveBalance[]>(entries)));
    },
  });

  /** True while the requests or the balances are loading. */
  protected readonly refreshing = computed(
    () => this.applications.isLoading() || this.balancesRes.isLoading(),
  );

  private balanceFor(a: DatedLeaveApplication): LeaveBalance | undefined {
    return safeValue(this.balancesRes)
      ?.get(`${a.employeeId}:${a.startDate.slice(0, 4)}`)
      ?.find((b) => b.leaveTypeId === a.leaveTypeId);
  }

  private personOf(employeeId: number): Person {
    return (
      this.personById().get(employeeId) ?? {
        name: `Employee #${employeeId}`,
        code: '',
        companyId: null,
        departmentId: null,
      }
    );
  }

  private matches(a: LeaveApplication, person: Person, type: LeaveType | undefined): boolean {
    const term = this.search().trim().toLowerCase();
    return (
      !term ||
      person.name.toLowerCase().includes(term) ||
      person.code.toLowerCase().includes(term) ||
      a.applicationNo.toLowerCase().includes(term) ||
      (a.reason ?? '').toLowerCase().includes(term) ||
      (type?.name.toLowerCase().includes(term) ?? false)
    );
  }

  // ---- Waiting queue ----------------------------------------------------------------------

  /** Every waiting request, the soonest start first, before the search. */
  private readonly waiting = computed<QueueRow[]>(() => {
    const today = todayIso();
    const all = this.effective();
    const types = this.typeById();
    const members = this.members();
    const own = this.auth.session()?.employeeId ?? null;
    return all
      .filter((a): a is DatedLeaveApplication => a.status === 'Submitted' && hasDates(a))
      .sort(queueOrder)
      .map((app) => {
        const type = types.get(app.leaveTypeId);
        return {
          app,
          person: this.personOf(app.employeeId),
          type,
          color: type?.color ?? '#6b7280',
          typeName: type?.name ?? `Leave type #${app.leaveTypeId}`,
          daysLine: `${daysText(app.days)}${halfDayText(app)}`,
          when: dateRangeLabel(app.startDate, app.endDate),
          countdown: countdown(app.startDate, today),
          cover: teamCover(app, all, members),
          balance: balanceView(app, this.balanceFor(app)),
          missingDocument: !!type?.requiresDocument && !app.documentName,
          decidable: canDecide(app, own),
        };
      });
  });

  protected readonly queue = computed(() =>
    this.waiting().filter((r) => this.matches(r.app, r.person, r.type)),
  );

  protected readonly waitingCount = computed(() => this.waiting().length);

  private readonly selectedId = signal<number | null>(null);

  /** The request under review: the one picked, else the first of the queue. */
  protected readonly selected = computed<QueueRow | null>(() => {
    const queue = this.queue();
    return queue.find((r) => r.app.id === this.selectedId()) ?? queue[0] ?? null;
  });

  protected readonly position = computed(() => {
    const row = this.selected();
    return row ? this.waiting().findIndex((r) => r.app.id === row.app.id) + 1 : 0;
  });

  protected readonly days = computed(() => {
    const row = this.selected();
    if (!row) return null;
    const a = row.app;
    return leaveDays(
      a.startDate,
      a.endDate,
      a.halfDay,
      this.weekendDays,
      this.holidays(),
      row.person.companyId,
    );
  });

  /** The days an approval makes unpaid (sandwich rule); asked only for leave types it covers. */
  private readonly unpaidRes = rxResource({
    params: () => {
      const row = this.selected();
      return row?.type?.sandwichRule ? row.app.id : undefined;
    },
    stream: ({ params }) =>
      this.applicationsApi
        .unpaidDaysOnApproval(params)
        .pipe(catchError(() => of([] as UnpaidLeavePreview[]))),
  });
  protected readonly unpaidDays = computed(() => safeValue(this.unpaidRes) ?? []);

  protected readonly selectedDepartment = computed(() => {
    const id = this.selected()?.person.departmentId;
    return id == null ? null : (this.departmentName().get(id) ?? null);
  });

  /** Remarks typed for each request, kept while moving around the queue. */
  private readonly drafts = signal<ReadonlyMap<number, string>>(new Map());
  protected readonly remarks = computed(() => {
    const id = this.selected()?.app.id;
    return id === undefined ? '' : (this.drafts().get(id) ?? '');
  });
  /** The request whose rejection was refused for want of remarks. */
  private readonly remarksErrorFor = signal<number | null>(null);
  protected readonly remarksError = computed(
    () => this.remarksErrorFor() === this.selected()?.app.id && !this.remarks().trim(),
  );

  // ---- Decision history -------------------------------------------------------------------

  private readonly history = computed<HistoryRow[]>(() => {
    const types = this.typeById();
    return this.effective()
      .filter(
        (a): a is DatedLeaveApplication =>
          (DECIDED as readonly LeaveStatus[]).includes(a.status) && hasDates(a),
      )
      .sort(
        (a, b) =>
          (b.actionedOn ?? '').localeCompare(a.actionedOn ?? '') ||
          b.appliedOn.localeCompare(a.appliedOn) ||
          b.id - a.id,
      )
      .map((app) => {
        const person = this.personOf(app.employeeId);
        const type = types.get(app.leaveTypeId);
        const approver = app.approverId
          ? (this.personById().get(app.approverId)?.name ?? null)
          : null;
        return {
          app,
          person,
          type,
          color: type?.color ?? '#6b7280',
          typeName: type?.name ?? `Leave type #${app.leaveTypeId}`,
          when: `${dateRangeLabel(app.startDate, app.endDate)} · ${daysText(app.days)}`,
          by: actorName(app, person.name, approver) ?? '—',
          on: app.actionedOn ? shortDate(app.actionedOn) : '',
          remarks: remarksText(app),
        };
      });
  });

  protected readonly historyCounts = computed(() => {
    const counts: Record<HistoryFilter, number> = {
      all: 0,
      Approved: 0,
      Rejected: 0,
      Cancelled: 0,
    };
    for (const row of this.history()) {
      if (!this.matches(row.app, row.person, row.type)) continue;
      counts.all++;
      counts[row.app.status as Decided]++;
    }
    return counts;
  });

  protected readonly historyFiltered = computed(() => {
    const status = this.historyFilter();
    return this.history().filter(
      (r) => (status === 'all' || r.app.status === status) && this.matches(r.app, r.person, r.type),
    );
  });

  protected readonly historyRows = computed(() =>
    pageSlice(this.historyFiltered(), this.pageIndex(), this.pageSize()),
  );

  // ---- Header and filters -----------------------------------------------------------------

  /**
   * Counts beside the title, before the search: waiting, then the decisions by status.
   * Waiting opens the waiting list; a decision opens the history filtered to it.
   */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const decided: Record<Decided, number> = { Approved: 0, Rejected: 0, Cancelled: 0 };
    for (const row of this.history()) decided[row.app.status as Decided]++;
    return [
      { label: 'Waiting', value: this.waitingCount(), tone: 'warning', filter: 'waiting' },
      { label: 'Approved', value: decided.Approved, tone: 'success', filter: 'Approved' },
      { label: 'Rejected', value: decided.Rejected, tone: 'danger', filter: 'Rejected' },
      { label: 'Cancelled', value: decided.Cancelled, tone: 'neutral', filter: 'Cancelled' },
    ];
  });

  /** The summary count that matches the view: Waiting, a decision, or none (all history). */
  protected readonly summaryFilter = computed<string | null>(() => {
    if (this.view() === 'waiting') return 'waiting';
    const status = this.historyFilter();
    return status === 'all' ? null : status;
  });

  /** Filters in the Filter drawer that are applied (decision history only). */
  protected readonly filterCount = computed(() =>
    this.view() === 'history' && this.historyFilter() !== 'all' ? 1 : 0,
  );

  protected readonly chips = computed<FilterChip[]>(() =>
    this.filterCount() ? [{ key: 'decision', name: 'Decision', label: this.historyFilter() }] : [],
  );

  // ---- Export -----------------------------------------------------------------------------

  protected readonly excelFilters = computed(() => {
    if (this.view() === 'waiting') return { status: 'Submitted' };
    const status = this.historyFilter();
    return { status: status === 'all' ? [...DECIDED] : status };
  });
  protected readonly excelSummary = computed(() => {
    if (this.view() === 'waiting') return ['Status: Waiting'];
    const status = this.historyFilter();
    return [`Status: ${status === 'all' ? DECIDED.join(', ') : status}`];
  });

  protected readonly errorText = computed(() =>
    this.applications.error() ? errorMessage(this.applications.error()) : '',
  );

  // ---- Template helpers -------------------------------------------------------------------

  protected readonly num = num;
  protected readonly coverTitle = coverTitle;
  protected readonly statusText = statusLabel;
  protected appliedText(a: LeaveApplication): string {
    return `Applied ${shortDate(a.appliedOn)}`;
  }
  protected yearRange(a: DatedLeaveApplication): string {
    return dateRangeLabel(a.startDate, a.endDate, true);
  }

  protected setView(view: Tab): void {
    this.view.set(view);
    this.pageIndex.set(0);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected setHistoryFilter(value: HistoryFilter): void {
    this.historyFilter.set(value);
    this.pageIndex.set(0);
  }

  /**
   * A summary count was chosen. Waiting opens the waiting list (choosing it again keeps it);
   * a decision opens the history filtered to it, and choosing it again shows all history.
   */
  protected onSummaryFilter(value: string | null): void {
    if (value === 'waiting') {
      this.setView('waiting');
    } else if (value === null) {
      if (this.view() === 'history') this.setHistoryFilter('all');
    } else {
      this.setView('history');
      this.setHistoryFilter(value as Decided);
    }
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** The Refresh button: reads the requests and the balances again, keeping the tab and selection. */
  protected refreshData(): void {
    this.applications.reload();
    this.balancesRes.reload();
  }

  protected select(row: QueueRow): void {
    this.selectedId.set(row.app.id);
    // One column on narrow screens: bring the review panel into view.
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1023.98px)').matches) {
      queueMicrotask(() =>
        this.panel()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }),
      );
    }
  }

  /** Arrow keys move through the queue. */
  protected onQueueKey(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const queue = this.queue();
    const index = queue.findIndex((r) => r.app.id === this.selected()?.app.id);
    const next = queue[index + (event.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    this.selectedId.set(next.app.id);
    const list = (event.currentTarget as HTMLElement).closest('ul');
    queueMicrotask(() => list?.querySelector<HTMLElement>(`[data-id="${next.app.id}"]`)?.focus());
  }

  protected setRemarks(value: string): void {
    const id = this.selected()?.app.id;
    if (id === undefined) return;
    this.drafts.update((m) => new Map(m).set(id, value));
  }

  // ---- Decisions --------------------------------------------------------------------------

  /** Shows the decision at once, moves on to the next request and sends it when Undo has passed. */
  protected decide(decision: LeaveDecision): void {
    const row = this.selected();
    if (!row || !row.decidable) return;
    const id = row.app.id;
    const remarks = this.remarks().trim();
    if (decision === 'Rejected' && !remarks) {
      this.remarksErrorFor.set(id);
      this.remarksBox()?.nativeElement.focus();
      return;
    }
    this.remarksErrorFor.set(null);

    const queue = this.queue();
    const index = queue.findIndex((r) => r.app.id === id);
    const next = queue[index + 1] ?? queue[index - 1] ?? null;
    this.held.update((m) => new Map(m).set(id, { decision, remarks }));
    this.selectedId.set(next?.app.id ?? null);

    const no = row.app.applicationNo;
    const verb = decision === 'Approved' ? 'approved' : 'rejected';
    this.toast
      .successWithAction(`${row.typeName} for ${row.person.name} ${verb}.`, 'Undo', UNDO_MS)
      .subscribe((undone) => {
        if (undone) {
          this.release(id);
          this.selectedId.set(id);
          this.view.set('waiting');
          this.toast.info(`Decision on ${no} undone. It is waiting again.`);
          return;
        }
        this.applicationsApi.decide(id, decision, remarks).subscribe({
          next: (saved) => {
            this.replace(saved);
            this.release(id);
            this.reloadNeighbours(row.type);
            this.drafts.update((m) => {
              const rest = new Map(m);
              rest.delete(id);
              return rest;
            });
          },
          error: (error: unknown) => {
            this.release(id);
            this.toast.error(error);
            this.applications.reload();
          },
        });
      });
  }

  private replace(saved: LeaveApplication): void {
    if (this.applications.hasValue()) {
      this.applications.value.update((list) => list.map((a) => (a.id === saved.id ? saved : a)));
    }
  }

  /** The sandwich rule can change other leave of the employee too: read it all again. */
  private reloadNeighbours(type: LeaveType | undefined): void {
    if (!type?.sandwichRule) return;
    this.refreshData();
    this.unpaidRes.reload();
  }

  private release(id: number): void {
    this.held.update((m) => {
      const rest = new Map(m);
      rest.delete(id);
      return rest;
    });
  }

  // ---- History details --------------------------------------------------------------------

  protected openDetails(row: HistoryRow): void {
    const a = row.app;
    if (this.held().has(a.id)) return;
    const data: LeaveApplicationDetailsData = {
      application: a,
      person: row.person,
      type: row.type,
      approverName: row.by === 'Employee' ? row.person.name : row.by,
      days: leaveDays(
        a.startDate,
        a.endDate,
        a.halfDay,
        this.weekendDays,
        this.holidays(),
        row.person.companyId,
      ),
      canEdit: false,
      canDelete: false,
      canSubmit: false,
      canWithdraw: false,
      canCancel: this.permissions.can('leave:Create') && canCancelApproved(a, todayIso()),
      unpaidDaysChanged: () => this.refreshData(),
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
      .pipe(
        filter((result) => result === 'cancel'),
        switchMap(() =>
          this.confirm.prompt({
            title: 'Cancel this leave?',
            message: `${a.applicationNo} will be cancelled and its days returned to the balance.`,
            label: 'Reason (optional)',
            required: false,
            confirmText: 'Cancel leave',
            destructive: true,
            maxLength: REMARKS_MAX,
          }),
        ),
        filter((answer): answer is string => answer !== null),
        switchMap((answer) => this.applicationsApi.cancel(a.id, answer)),
      )
      .subscribe({
        next: (saved) => {
          this.replace(saved);
          this.reloadNeighbours(row.type);
          this.toast.success(`${a.applicationNo} cancelled.`);
        },
        error: (error: unknown) => this.toast.error(error),
      });
  }
}
