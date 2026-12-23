import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { catchError, filter, of } from 'rxjs';
import { OvertimeRecord, ShiftRef } from '../../../core/models/attendance.models';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  OvertimeDataService,
  ShiftLookupDataService,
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
  OvertimeDetailsData,
  OvertimeDetailsDialogComponent,
  OvertimeDetailsResult,
} from './overtime-details-dialog.component';
import { OvertimeFormData, OvertimeFormDialogComponent } from './overtime-form-dialog.component';
import { ROW_BAR_FULL_MINUTES, hours } from './overtime-utils';

type Tab = 'Pending' | 'Approved' | 'Rejected' | 'All';

/** Rows per page at first. */
const PAGE_SIZE = 10;
/** How long an approval can be undone before it is sent. */
const UNDO_MS = 6000;

interface Row {
  record: OvertimeRecord;
  name: string;
  code: string;
  date: Date;
  barWidth: number;
  decidable: boolean;
}

/**
 * Overtime requests: Pending first with inline approve / reject, an Undo window after approving,
 * details with the shift for comparison, and an add dialog with a live total.
 */
@Component({
  selector: 'app-overtime-page',
  host: { class: 'list-page' },
  imports: [
    DatePipe,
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
    StatusBadgeComponent,
  ],
  templateUrl: './overtime-page.component.html',
  styleUrls: ['../approvals/approval-page.scss', './overtime-page.component.scss'],
})
export class OvertimePageComponent {
  private readonly overtime = inject(OvertimeDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly shiftLookup = inject(ShiftLookupDataService);
  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);
  private readonly user = inject(CurrentUserService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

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

  protected readonly records = rxResource({ stream: () => this.overtime.getAll() });
  /** The people the role may see; never fails (falls back to an empty list). */
  private readonly people = rxResource({ stream: () => this.lookupService.people() });
  /** Shift names and times, for comparing overtime with the shift; optional. */
  private readonly shifts = rxResource({
    stream: () => this.shiftLookup.getLookup().pipe(catchError(() => of([] as ShiftRef[]))),
  });

  /** Approvals shown as done while their Undo window is open; sent when it closes. */
  private readonly held = signal<ReadonlyMap<number, string>>(new Map());

  private readonly names = computed(
    () => new Map((safeValue(this.people)?.employees ?? []).map((e) => [e.id, e])),
  );

  /** Every entry, held approvals applied, newest first. */
  protected readonly all = computed(() => {
    const held = this.held();
    const me = this.user.current().displayName;
    return [...(safeValue(this.records) ?? [])]
      .map((r) =>
        held.has(r.id)
          ? { ...r, status: 'Approved' as const, decidedBy: me, decidedOn: todayIso() }
          : r,
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  });

  protected readonly counts = computed(() => {
    const all = this.all();
    const count = (status: string) => all.filter((r) => r.status === status).length;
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
    const pending = all.filter((r) => r.status === 'Pending');
    const thisMonth = all.filter((r) => r.date.startsWith(month));
    return {
      pending: pending.length,
      pendingHours: hours(pending.reduce((sum, r) => sum + r.minutes, 0)),
      approvedHours: hours(
        thisMonth.filter((r) => r.status === 'Approved').reduce((sum, r) => sum + r.minutes, 0),
      ),
      people: new Set(thisMonth.filter((r) => r.status !== 'Rejected').map((r) => r.employeeId))
        .size,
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
      .filter((r) => tab === 'All' || r.status === tab)
      .map((r) => {
        const person = names.get(r.employeeId);
        return {
          record: r,
          name: person?.displayName ?? `Employee #${r.employeeId}`,
          code: person?.employeeCode ?? '',
          date: parseIsoDate(r.date),
          barWidth: Math.min(100, (r.minutes / ROW_BAR_FULL_MINUTES) * 100),
          // Nobody decides their own overtime (the server refuses it too).
          decidable:
            canApprove && r.status === 'Pending' && !held.has(r.id) && r.employeeId !== own,
        };
      })
      .filter(
        (row) =>
          !term ||
          row.name.toLowerCase().includes(term) ||
          row.code.toLowerCase().includes(term) ||
          row.record.reason.toLowerCase().includes(term),
      );
  });

  /** The rows of the current page (every row while Print prints them all). */
  protected readonly visible = computed(() =>
    this.printer.printingAll()
      ? this.filtered()
      : pageSlice(this.filtered(), this.pageIndex(), this.pageSize()),
  );

  /**
   * Counts beside the title: every entry, then what waits and what was approved this month.
   * Total and Waiting are shortcuts to the Status filter.
   */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const s = this.stats();
    return [
      { label: 'Total entries', value: this.counts().All, tone: 'primary', filter: 'All' },
      {
        label: 'Waiting',
        value: s.pending,
        tone: 'warning',
        hint: 'Waiting for approval',
        filter: 'Pending',
      },
      { label: 'Pending hours', value: s.pendingHours, tone: 'warning' },
      {
        label: 'Approved this month',
        value: s.approvedHours,
        tone: 'success',
        hint: `${s.people} ${s.people === 1 ? 'person' : 'people'} with overtime this month`,
      },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(() => (this.tab() === 'All' ? 0 : 1));
  protected readonly chips = computed<FilterChip[]>(() =>
    this.tab() === 'All' ? [] : [{ key: 'status', name: 'Status', label: this.tab() }],
  );

  protected readonly loadError = computed(() =>
    this.records.error() ? errorMessage(this.records.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected hours(minutes: number): string {
    return hours(minutes);
  }

  protected setTab(tab: Tab): void {
    this.tab.set(tab);
  }

  /** A summary count was chosen: its status, or every status when it was already chosen. */
  protected onSummaryFilter(value: string | null): void {
    this.setTab((value ?? 'All') as Tab);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  private shiftOf(employeeId: number): ShiftRef | null {
    const record = safeValue(this.people)?.employeeRecords.find((e) => e.id === employeeId);
    const shiftId = record?.shiftId;
    return shiftId == null
      ? null
      : ((safeValue(this.shifts) ?? []).find((s) => s.id === shiftId) ?? null);
  }

  // ---- Actions ------------------------------------------------------------------

  protected openDetails(row: Row, rejecting = false): void {
    const r = row.record;
    const data: OvertimeDetailsData = {
      record: r,
      name: row.name,
      code: row.code,
      shift: this.shiftOf(r.employeeId),
      canDecide: row.decidable,
      canDelete: this.canDelete() && r.status === 'Pending' && !this.held().has(r.id),
      rejecting,
    };
    this.dialog
      .open<OvertimeDetailsDialogComponent, OvertimeDetailsData, OvertimeDetailsResult>(
        OvertimeDetailsDialogComponent,
        {
          data,
          width: '480px',
          maxWidth: '96vw',
          autoFocus: rejecting ? 'first-tabbable' : 'dialog',
        },
      )
      .afterClosed()
      .pipe(filter((result): result is OvertimeDetailsResult => !!result))
      .subscribe((result) => {
        if (result.action === 'approve') this.approve(row, result.remarks);
        if (result.action === 'reject') this.reject(row, result.remarks);
        if (result.action === 'delete') this.remove(row);
      });
  }

  /** Shows the approval at once and sends it when the Undo window closes. */
  protected approve(row: Row, remarks = ''): void {
    const id = row.record.id;
    this.held.update((m) => new Map(m).set(id, remarks));
    this.toast
      .successWithAction(`Overtime for ${row.name} approved.`, 'Undo', UNDO_MS)
      .subscribe((undone) => {
        if (undone) {
          this.release(id);
          this.toast.info(`Approval for ${row.name} undone. It is pending again.`);
          return;
        }
        this.overtime.decide(id, 'Approved', remarks).subscribe({
          next: (saved) => {
            this.replace(saved);
            this.release(id);
          },
          error: (error: unknown) => {
            this.release(id);
            this.toast.error(error);
            this.records.reload();
          },
        });
      });
  }

  private reject(row: Row, remarks: string): void {
    this.overtime.decide(row.record.id, 'Rejected', remarks).subscribe({
      next: (saved) => {
        this.replace(saved);
        this.toast.success(`Overtime for ${row.name} rejected.`);
      },
      error: (error: unknown) => this.toast.error(error),
    });
  }

  private remove(row: Row): void {
    const r = row.record;
    this.confirm
      .confirmDelete('Overtime entry', `${row.name} · ${r.date} · ${r.startTime} – ${r.endTime}`)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.overtime.delete(r.id).subscribe({
          next: () => {
            if (this.records.hasValue()) {
              this.records.value.update((list) => list.filter((x) => x.id !== r.id));
            }
            this.toast.success(`Overtime entry for ${row.name} deleted.`);
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  protected openForm(): void {
    const data: OvertimeFormData = {
      employees: employeeOptions(safeValue(this.people)?.employees ?? []),
      shiftOf: (id) => this.shiftOf(id),
    };
    this.dialog
      .open<OvertimeFormDialogComponent, OvertimeFormData, OvertimeRecord>(
        OvertimeFormDialogComponent,
        { data, width: '560px', maxWidth: '96vw', disableClose: true, autoFocus: 'first-tabbable' },
      )
      .afterClosed()
      .pipe(filter((saved): saved is OvertimeRecord => !!saved))
      .subscribe((saved) => {
        if (this.records.hasValue()) {
          this.records.value.update((list) => [saved, ...list]);
        } else {
          this.records.reload();
        }
        this.setTab('Pending');
        const name = this.names().get(saved.employeeId)?.displayName ?? 'the employee';
        this.toast.success(`Overtime entry for ${name} added (${hours(saved.minutes)}).`);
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
        'Employee code',
        'Employee',
        'Date',
        'Start',
        'End',
        'Hours',
        'Reason',
        'Status',
        'Requested on',
        'Decided by',
        'Decided on',
        'Remarks',
      ],
      rows.map(({ record: r, name, code }) => [
        code,
        name,
        r.date,
        r.startTime,
        r.endTime,
        (r.minutes / 60).toFixed(2),
        r.reason,
        r.status,
        r.requestedOn,
        r.decidedBy ?? '',
        r.decidedOn ?? '',
        r.remarks,
      ]),
    );
    downloadCsv(`overtime-${this.tab().toLowerCase()}-${todayIso()}.csv`, csv);
    this.toast.success(
      `Exported ${rows.length} overtime ${rows.length === 1 ? 'entry' : 'entries'}.`,
    );
  }

  private replace(saved: OvertimeRecord): void {
    if (this.records.hasValue()) {
      this.records.value.update((list) => list.map((x) => (x.id === saved.id ? saved : x)));
    }
  }

  private release(id: number): void {
    this.held.update((m) => {
      const next = new Map(m);
      next.delete(id);
      return next;
    });
  }
}
