import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, concatMap, filter, from, map, of, toArray } from 'rxjs';
import {
  AdjustmentBulkResult,
  ApprovalStatus,
  AttendanceAdjustment,
  Shift,
} from '../../../core/models/attendance.models';
import { CURRENT_EMPLOYMENT_STATUSES, fullName } from '../../../core/models/employee.models';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  AttendanceAdjustmentDataService,
  ShiftDataService,
} from '../../../core/services/data/attendance-data.services';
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
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { downloadCsv, toCsv } from '../../../shared/utilities/csv';
import { parseIsoDate, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  OrganizationLookupService,
  employeeOptions,
} from '../../organization/organization-lookups';
import {
  AdjustmentBulkData,
  AdjustmentBulkDialogComponent,
  BulkEmployee,
} from './adjustment-bulk-dialog.component';
import {
  AdjustmentDetailsData,
  AdjustmentDetailsDialogComponent,
  AdjustmentDetailsResult,
} from './adjustment-details-dialog.component';
import {
  AdjustmentFormData,
  AdjustmentFormDialogComponent,
} from './adjustment-form-dialog.component';
import {
  AdjustmentChange,
  AdjustmentEffect,
  adjustmentChanges,
  adjustmentEffects,
  adjustmentRef,
} from './adjustment-utils';

type Tab = 'Pending' | 'Approved' | 'Rejected' | 'All';

/** Rows per page at first. */
const PAGE_SIZE = 10;
/** How long an approval can be undone before it is sent. */
const UNDO_MS = 6000;

interface Row {
  request: AttendanceAdjustment;
  ref: string;
  name: string;
  code: string;
  date: Date;
  changes: AdjustmentChange[];
  effects: AdjustmentEffect[];
  decidable: boolean;
}

/**
 * Attendance adjustment requests: Pending first with inline approve / reject, recorded against
 * requested times with the effect of each request, an Undo window after approving, details with a
 * comparison table and history, and a request dialog that shows the recorded day and the effect.
 */
@Component({
  selector: 'app-adjustments-page',
  host: { class: 'list-page' },
  imports: [
    DatePipe,
    MatButtonModule,
    MatCheckboxModule,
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
    StatusBadgeComponent,
  ],
  templateUrl: './adjustments-page.component.html',
  styleUrls: [
    '../approvals/approval-page.scss',
    './adjustment-effects.scss',
    './adjustments-page.component.scss',
  ],
})
export class AdjustmentsPageComponent {
  private readonly adjustments = inject(AttendanceAdjustmentDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly shiftsApi = inject(ShiftDataService);
  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);
  private readonly user = inject(CurrentUserService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  // UX only; the server enforces.
  protected readonly canCreate = computed(() => this.permissions.can('attendance:Create'));
  protected readonly canApprove = computed(() => this.permissions.can('attendance:Approve'));
  protected readonly canDelete = computed(() => this.permissions.can('attendance:Delete'));

  /** The Status filter's choices ("All" is the empty choice). */
  protected readonly statusOptions: Exclude<Tab, 'All'>[] = ['Pending', 'Approved', 'Rejected'];
  /** The Status filter: Pending first. */
  protected readonly tab = signal<Tab>('Pending');
  protected readonly search = signal('');
  protected readonly pageSize = signal(PAGE_SIZE);
  /** Back to the first page whenever the search or the status changes. */
  protected readonly pageIndex = linkedSignal({
    source: () => [this.search(), this.tab()],
    computation: () => 0,
  });

  protected readonly requests = rxResource({ stream: () => this.adjustments.getAll() });
  /** The people the role may see; never fails (falls back to an empty list). */
  protected readonly people = rxResource({ stream: () => this.lookupService.people() });
  /** Shift rules, for telling whether a correction removes a late mark; optional. */
  private readonly shifts = rxResource({
    stream: () => this.shiftsApi.getAll().pipe(catchError(() => of([] as Shift[]))),
  });

  /** Approvals shown as done while their Undo window is open; sent when it closes. */
  private readonly held = signal<ReadonlySet<number>>(new Set());

  private readonly names = computed(
    () => new Map((safeValue(this.people)?.employees ?? []).map((e) => [e.id, e])),
  );

  /** Each employee's shift (from the full employee records, when the role can read them). */
  private readonly shiftOf = computed(() => {
    const shifts = new Map((safeValue(this.shifts) ?? []).map((s) => [s.id, s]));
    return new Map(
      (safeValue(this.people)?.employeeRecords ?? []).map((e) => [
        e.id,
        e.shiftId == null ? null : (shifts.get(e.shiftId) ?? null),
      ]),
    );
  });

  constructor() {
    this.openRequestedForm();
  }

  /**
   * `?employeeId=&date=` (from "Request an adjustment" on an attendance record): opens the request
   * form for that employee and day once the people lookup has loaded, then drops the parameters.
   */
  private openRequestedForm(): void {
    const params = this.route.snapshot.queryParamMap;
    const employeeId = Number(params.get('employeeId'));
    const date = params.get('date') ?? '';
    if (!params.has('employeeId') && !params.has('date')) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { employeeId: null, date: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    if (!(employeeId > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !this.canCreate()) return;
    let opened = false;
    const ready = effect(() => {
      if (opened || this.people.isLoading()) return;
      opened = true;
      untracked(() => this.openForm({ employeeId, date }));
      ready.destroy();
    });
  }

  private effectsOf(a: AttendanceAdjustment): AdjustmentEffect[] {
    return adjustmentEffects(a, this.shiftOf().get(a.employeeId) ?? null);
  }

  /** Every request, held approvals applied, newest first. */
  protected readonly all = computed(() => {
    const held = this.held();
    const me = this.user.current().displayName;
    return [...(safeValue(this.requests) ?? [])]
      .map((a) =>
        held.has(a.id)
          ? { ...a, status: 'Approved' as const, decidedBy: me, decidedOn: todayIso() }
          : a,
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  });

  protected readonly counts = computed(() => {
    const all = this.all();
    const count = (status: string) => all.filter((a) => a.status === status).length;
    return {
      Pending: count('Pending'),
      Approved: count('Approved'),
      Rejected: count('Rejected'),
      All: all.length,
    } satisfies Record<Tab, number>;
  });

  protected readonly stats = computed(() => {
    const all = this.all();
    const month = todayIso().slice(0, 7);
    const pending = all.filter((a) => a.status === 'Pending');
    const effects = pending.map((a) => this.effectsOf(a));
    const having = (...kinds: string[]) =>
      effects.filter((list) => list.some((e) => kinds.includes(e.kind))).length;
    return {
      pending: pending.length,
      missing: having('missing-in', 'missing-out'),
      lateRemoved: having('late-removed'),
      decided: all.filter((a) => a.status !== 'Pending' && (a.decidedOn ?? '').startsWith(month))
        .length,
    };
  });

  protected readonly filtered = computed<Row[]>(() => {
    const tab = this.tab();
    const term = this.search().trim().toLowerCase();
    const names = this.names();
    const own = this.auth.session()?.employeeId ?? null;
    const held = this.held();
    const canApprove = this.canApprove();
    return this.all()
      .filter((a) => tab === 'All' || a.status === tab)
      .map((a) => {
        const person = names.get(a.employeeId);
        return {
          request: a,
          ref: adjustmentRef(a),
          name: person?.displayName ?? `Employee #${a.employeeId}`,
          code: person?.employeeCode ?? '',
          date: parseIsoDate(a.date),
          changes: adjustmentChanges(a),
          effects: this.effectsOf(a),
          // Nobody decides their own request (the server refuses it too).
          decidable:
            canApprove && a.status === 'Pending' && !held.has(a.id) && a.employeeId !== own,
        };
      })
      .filter(
        (row) =>
          !term ||
          row.name.toLowerCase().includes(term) ||
          row.code.toLowerCase().includes(term) ||
          row.ref.toLowerCase().includes(term) ||
          row.request.reason.toLowerCase().includes(term),
      );
  });

  /** The rows of the current page (every row while Print prints them all). */
  protected readonly visible = computed(() =>
    this.printer.printingAll()
      ? this.filtered()
      : pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /**
   * Counts beside the title: every request, then what waits and what was decided this month.
   * Total and Waiting are shortcuts to the Status filter.
   */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const s = this.stats();
    return [
      { label: 'Total requests', value: this.counts().All, tone: 'primary', filter: 'All' },
      {
        label: 'Waiting',
        value: s.pending,
        tone: 'warning',
        filter: 'Pending',
        hint: `Waiting for approval; ${s.lateRemoved} would remove a late mark`,
      },
      { label: 'Missing punches', value: s.missing, tone: 'danger' },
      { label: 'Decided this month', value: s.decided, tone: 'success' },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(() => (this.tab() === 'All' ? 0 : 1));
  protected readonly chips = computed<FilterChip[]>(() =>
    this.tab() === 'All' ? [] : [{ key: 'status', name: 'Status', label: this.tab() }],
  );

  // ---- Selection (approve / reject many) -------------------------------------------------

  /** Ids ticked by the user; only those still decidable and shown count (see `selectedRows`). */
  private readonly selected = signal<ReadonlySet<number>>(new Set());
  /** A many-request decision is being sent. */
  protected readonly deciding = signal(false);
  /** Rows on the page the user may decide: the ones with a checkbox. */
  protected readonly selectable = computed(() => this.visible().filter((row) => row.decidable));
  protected readonly selectedRows = computed(() => {
    const ids = this.selected();
    return this.selectable().filter((row) => ids.has(row.request.id));
  });
  protected readonly allSelected = computed(
    () => this.selectable().length > 0 && this.selectedRows().length === this.selectable().length,
  );

  protected isSelected(row: Row): boolean {
    return this.selected().has(row.request.id);
  }

  protected toggle(row: Row): void {
    const next = new Set(this.selected());
    if (!next.delete(row.request.id)) next.add(row.request.id);
    this.selected.set(next);
  }

  protected toggleAll(): void {
    this.selected.set(
      this.allSelected() ? new Set() : new Set(this.selectable().map((row) => row.request.id)),
    );
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
  }

  protected readonly loadError = computed(() =>
    this.requests.error() ? errorMessage(this.requests.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected setTab(tab: Tab): void {
    this.tab.set(tab);
    this.clearSelection();
  }

  /** A summary count was chosen: its status, or every status when it was already chosen. */
  protected onSummaryFilter(value: string | null): void {
    this.setTab((value ?? 'All') as Tab);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.clearSelection();
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  // ---- Actions ------------------------------------------------------------------

  protected openDetails(row: Row, rejecting = false): void {
    const a = row.request;
    const data: AdjustmentDetailsData = {
      request: a,
      name: row.name,
      code: row.code,
      changes: row.changes,
      effects: row.effects,
      // Not while a decision on many requests is being sent: a row is never decided twice.
      canDecide: row.decidable && !this.deciding(),
      canDelete: this.canDelete() && a.status === 'Pending' && !this.held().has(a.id),
      rejecting,
    };
    this.dialog
      .open<AdjustmentDetailsDialogComponent, AdjustmentDetailsData, AdjustmentDetailsResult>(
        AdjustmentDetailsDialogComponent,
        {
          data,
          width: '480px',
          maxWidth: '96vw',
          autoFocus: rejecting ? 'first-tabbable' : 'dialog',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is AdjustmentDetailsResult => !!result))
      .subscribe((result) => {
        if (result.action === 'approve') this.approve(row, result.remarks);
        if (result.action === 'reject') this.reject(row, result.remarks);
        if (result.action === 'delete') this.remove(row);
      });
  }

  /** Shows the approval at once and sends it (which applies it) when the Undo window closes. */
  protected approve(row: Row, remarks = ''): void {
    if (this.deciding()) return;
    const id = row.request.id;
    this.held.update((s) => new Set(s).add(id));
    this.toast
      .successWithAction(`${row.ref} for ${row.name} approved and applied.`, 'Undo', UNDO_MS)
      .subscribe((undone) => {
        if (undone) {
          this.release(id);
          this.toast.info(`Approval of ${row.ref} undone. It is pending again.`);
          return;
        }
        this.adjustments.decide(id, 'Approved', remarks).subscribe({
          next: (saved) => {
            this.replace(saved);
            this.release(id);
          },
          error: (error: unknown) => {
            this.release(id);
            this.toast.error(error);
            this.requests.reload();
          },
        });
      });
  }

  private reject(row: Row, remarks: string): void {
    if (this.deciding()) return;
    this.adjustments.decide(row.request.id, 'Rejected', remarks).subscribe({
      next: (saved) => {
        this.replace(saved);
        this.toast.success(`${row.ref} for ${row.name} rejected. The record stays unchanged.`);
      },
      error: (error: unknown) => this.toast.error(error),
    });
  }

  private remove(row: Row): void {
    const a = row.request;
    this.confirm
      .confirmDelete('Adjustment request', `${row.ref} · ${row.name} · ${a.date}`)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.adjustments.delete(a.id).subscribe({
          next: () => {
            if (this.requests.hasValue()) {
              this.requests.value.update((list) => list.filter((x) => x.id !== a.id));
            }
            this.toast.success(`${row.ref} deleted.`);
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  /**
   * Approves or rejects the selected requests one after another with the same remarks (required to
   * reject, as for one request), then reports once and reloads the list.
   */
  protected decideSelected(decision: Exclude<ApprovalStatus, 'Pending'>): void {
    const rows = this.selectedRows();
    if (!rows.length || this.deciding()) return;
    const n = rows.length;
    const requests = `${n} request${n === 1 ? '' : 's'}`;
    const approving = decision === 'Approved';
    this.confirm
      .prompt({
        title: `${approving ? 'Approve' : 'Reject'} ${requests}?`,
        message: approving
          ? 'Each request is applied to its attendance record.'
          : 'The attendance records stay unchanged. The remarks are shown to each employee.',
        label: approving ? 'Remarks (optional)' : 'Remarks',
        required: !approving,
        confirmText: approving ? 'Approve' : 'Reject',
        destructive: !approving,
      })
      .pipe(filter((remarks): remarks is string => remarks !== null))
      .subscribe((remarks) => {
        if (!approving && !remarks.trim()) return;
        this.deciding.set(true);
        from(rows.map((row) => row.request.id))
          .pipe(
            concatMap((id) =>
              this.adjustments.decide(id, decision, remarks).pipe(
                map(() => null),
                catchError((error: unknown) => of(errorMessage(error))),
              ),
            ),
            toArray(),
          )
          .subscribe((outcomes) => {
            this.deciding.set(false);
            this.clearSelection();
            this.requests.reload();
            const failures = outcomes.filter((m): m is string => m !== null);
            const done = n - failures.length;
            if (!failures.length) {
              this.toast.success(`${decision} ${requests}.`);
            } else {
              this.toast.error(`${decision} ${done}, ${failures.length} failed: ${failures[0]}`);
            }
          });
      });
  }

  /** Bulk adjustment for many employees on one date (attendance:Approve); then the list reloads. */
  protected openBulk(): void {
    const people = safeValue(this.people);
    const records = people?.employeeRecords ?? [];
    // The full records give the department and branch filters; otherwise only the names.
    const employees: BulkEmployee[] = records.length
      ? records
          .filter((e) => CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus))
          .map((e) => ({
            id: e.id,
            employeeCode: e.employeeCode,
            name: fullName(e),
            departmentId: e.departmentId,
            branchId: e.branchId,
          }))
      : (people?.employees ?? []).map((e) => ({
          id: e.id,
          employeeCode: e.employeeCode,
          name: e.displayName,
          departmentId: null,
          branchId: null,
        }));
    employees.sort((a, b) => a.name.localeCompare(b.name));
    this.dialog
      .open<AdjustmentBulkDialogComponent, AdjustmentBulkData, AdjustmentBulkResult>(
        AdjustmentBulkDialogComponent,
        {
          data: { employees },
          width: '640px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is AdjustmentBulkResult => !!result))
      .subscribe((result) => {
        this.requests.reload();
        if (result.created > 0) this.setTab('Pending');
      });
  }

  protected openForm(initial?: AdjustmentFormData['initial']): void {
    const data: AdjustmentFormData = {
      initial,
      employees: employeeOptions(safeValue(this.people)?.employees ?? []),
      shiftOf: (employeeId) => this.shiftOf().get(employeeId) ?? null,
      hasPending: (employeeId, date) =>
        this.all().some(
          (a) => a.status === 'Pending' && a.employeeId === employeeId && a.date === date,
        ),
    };
    this.dialog
      .open<AdjustmentFormDialogComponent, AdjustmentFormData, AttendanceAdjustment>(
        AdjustmentFormDialogComponent,
        { data, width: '560px', maxWidth: '96vw', disableClose: true, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .pipe(filter((saved): saved is AttendanceAdjustment => !!saved))
      .subscribe((saved) => {
        if (this.requests.hasValue()) {
          this.requests.value.update((list) => [saved, ...list]);
        } else {
          this.requests.reload();
        }
        this.setTab('Pending');
        this.toast.success(`${adjustmentRef(saved)} submitted for approval.`);
      });
  }

  protected print(): void {
    this.printer.printAllRows();
  }

  /** Saves the rows of the current tab and search as CSV. */
  protected exportCsv(): void {
    const rows = this.filtered();
    if (!rows.length) {
      this.toast.info('There is nothing to export.');
      return;
    }
    const csv = toCsv(
      [
        'Request',
        'Employee code',
        'Employee',
        'Date',
        'Recorded check-in',
        'Recorded check-out',
        'Requested check-in',
        'Requested check-out',
        'Requested status',
        'Reason',
        'Status',
        'Requested on',
        'Decided by',
        'Decided on',
        'Remarks',
      ],
      rows.map(({ request: a, ref, name, code }) => [
        ref,
        code,
        name,
        a.date,
        a.currentCheckIn ?? '',
        a.currentCheckOut ?? '',
        a.requestedCheckIn ?? '',
        a.requestedCheckOut ?? '',
        a.requestedStatus ?? '',
        a.reason,
        a.status,
        a.requestedOn,
        a.decidedBy ?? '',
        a.decidedOn ?? '',
        a.remarks,
      ]),
    );
    downloadCsv(`adjustments-${this.tab().toLowerCase()}-${todayIso()}.csv`, csv);
    this.toast.success(`Exported ${rows.length} request${rows.length === 1 ? '' : 's'}.`);
  }

  private replace(saved: AttendanceAdjustment): void {
    if (this.requests.hasValue()) {
      this.requests.value.update((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    }
  }

  private release(id: number): void {
    this.held.update((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  }
}
