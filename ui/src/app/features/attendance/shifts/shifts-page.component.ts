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
import { describeWorkDays } from '../../../core/constants/weekdays';
import { Shift } from '../../../core/models/attendance.models';
import { Employee } from '../../../core/models/employee.models';
import { ShiftDataService } from '../../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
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
import { ShiftDayBarComponent } from './shift-day-bar.component';
import {
  ShiftDetailsData,
  ShiftDetailsDialogComponent,
  ShiftDetailsResult,
} from './shift-details-dialog.component';
import { ShiftFormData, ShiftFormDialogComponent } from './shift-form-dialog.component';
import {
  DAY_LETTERS,
  contrastText,
  coverage,
  daySegments,
  formatDuration,
  toMinutes,
  workDaysLabel,
  workMinutes,
} from './shift-utils';

type StatusFilter = 'all' | Shift['status'];
type View = 'list' | 'timeline';

/** Rows per page of the list at first. */
const PAGE_SIZE = 10;

/** Shift management: list and 24-hour timeline, with details and add / edit dialogs. */
@Component({
  selector: 'app-shifts-page',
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
    ShiftDayBarComponent,
  ],
  templateUrl: './shifts-page.component.html',
  styleUrl: './shifts-page.component.scss',
})
export class ShiftsPageComponent {
  private readonly shiftsApi = inject(ShiftDataService);
  private readonly employeesApi = inject(EmployeeDataService);
  private readonly permissions = inject(PermissionService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // Creating or changing a shift needs attendance:Edit on the server (not Create, which is the
  // employee's own punches and requests). UX only; the server enforces.
  protected readonly canEdit = computed(() => this.permissions.can('attendance:Edit'));
  protected readonly canDelete = computed(() => this.permissions.can('attendance:Delete'));

  protected readonly search = signal('');
  protected readonly status = signal<StatusFilter>('all');
  protected readonly view = signal<View>('list');

  /** The Status filter's choices ("All" is the empty choice). */
  protected readonly statusOptions: Shift['status'][] = ['Active', 'Inactive'];
  protected readonly pageSize = signal(PAGE_SIZE);
  /** Back to the first page whenever the search or a filter changes. */
  protected readonly pageIndex = linkedSignal({
    source: () => [this.search(), this.status()],
    computation: () => 0,
  });
  protected readonly days = DAY_LETTERS;
  protected readonly hourMarks = [
    '00:00',
    '03:00',
    '06:00',
    '09:00',
    '12:00',
    '15:00',
    '18:00',
    '21:00',
    '24:00',
  ];

  protected readonly shifts = rxResource({ stream: () => this.shiftsApi.getAll() });

  /**
   * Employees, for the per-shift head count: only with employees:View, so other roles get no 403.
   * `null` (no permission, or the request failed) hides the counts.
   */
  protected readonly employees = rxResource({
    stream: () =>
      this.permissions.can('employees:View')
        ? this.employeesApi.getAll().pipe(catchError(() => of(null)))
        : of(null as Employee[] | null),
  });

  /** True while the shifts or the head counts are loading. */
  protected readonly refreshing = computed(
    () => this.shifts.isLoading() || this.employees.isLoading(),
  );

  /** Employees per shift id, or null when the counts are not available. */
  protected readonly assigned = computed(() => {
    const people = safeValue(this.employees);
    if (!people) {
      return null;
    }
    const counts = new Map<number, number>();
    for (const e of people) {
      if (e.shiftId !== null) counts.set(e.shiftId, (counts.get(e.shiftId) ?? 0) + 1);
    }
    return counts;
  });

  /** All shifts, earliest start first. */
  protected readonly all = computed(() =>
    [...(safeValue(this.shifts) ?? [])].sort(
      (a, b) => toMinutes(a.startTime) - toMinutes(b.startTime) || a.name.localeCompare(b.name),
    ),
  );

  protected readonly rows = computed(() => {
    const term = this.search().trim().toLowerCase();
    const status = this.status();
    return this.all().filter(
      (s) =>
        (status === 'all' || s.status === status) &&
        (!term || s.code.toLowerCase().includes(term) || s.name.toLowerCase().includes(term)),
    );
  });

  /**
   * The list's rows of the current page (every row while Print prints them all; the timeline
   * always shows every row).
   */
  protected readonly pageRows = computed(() =>
    this.printer.printingAll()
      ? this.rows()
      : pageSlice(this.rows(), this.pageIndex(), this.pageSize()),
  );

  /** Counts beside the title. */
  protected readonly listSummary = computed<ListSummaryItem[]>(() => [
    { label: 'Total shifts', value: this.all().length, tone: 'primary', filter: 'all' },
    { label: 'Active', value: this.statusCount('Active'), tone: 'success', filter: 'Active' },
    { label: 'Inactive', value: this.statusCount('Inactive'), tone: 'neutral', filter: 'Inactive' },
  ]);

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(() => (this.status() === 'all' ? 0 : 1));
  protected readonly filterChips = computed<FilterChip[]>(() =>
    this.status() === 'all' ? [] : [{ key: 'status', name: 'Status', label: this.status() }],
  );

  /** Timeline summary of the active shifts. */
  protected readonly summary = computed(() => {
    const active = this.all().filter((s) => s.status === 'Active');
    const counts = this.assigned();
    const cover = coverage(active);
    return {
      activeShifts: active.length,
      employees: counts ? active.reduce((sum, s) => sum + (counts.get(s.id) ?? 0), 0) : null,
      hours: cover.hours,
      gaps: cover.gaps,
    };
  });

  protected readonly errorText = computed(() =>
    this.shifts.error() ? errorMessage(this.shifts.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected statusCount(status: Shift['status']): number {
    return this.all().filter((s) => s.status === status).length;
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.status.set((value ?? 'all') as StatusFilter);
  }

  protected clearFilters(): void {
    this.status.set('all');
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  protected countOf(shift: Shift): number | null {
    return this.assigned()?.get(shift.id) ?? (this.assigned() ? 0 : null);
  }

  protected workTime(shift: Shift): string {
    return formatDuration(workMinutes(shift.startTime, shift.endTime, shift.breakMinutes));
  }

  protected segments(shift: Shift) {
    return daySegments(shift.startTime, shift.endTime);
  }

  protected daysText(shift: Shift): string {
    return describeWorkDays(shift.workDays);
  }

  protected daysLabel(shift: Shift): string {
    return workDaysLabel(shift.workDays);
  }

  protected textOn(color: string): string {
    return contrastText(color);
  }

  // ---- Actions ------------------------------------------------------------------

  protected print(): void {
    this.printer.printAllRows();
  }

  protected openDetails(shift: Shift): void {
    const data: ShiftDetailsData = {
      shift,
      employees: this.countOf(shift),
      canEdit: this.canEdit(),
      canDelete: this.canDelete(),
    };
    this.dialog
      .open<ShiftDetailsDialogComponent, ShiftDetailsData, ShiftDetailsResult>(
        ShiftDetailsDialogComponent,
        { data, width: '600px', maxWidth: '96vw', autoFocus: 'dialog' },
      )
      .afterClosed()
      .subscribe((result) => {
        if (result === 'edit') this.openForm(shift);
        if (result === 'delete') this.remove(shift);
      });
  }

  protected openForm(shift: Shift | null = null): void {
    this.dialog
      .open<ShiftFormDialogComponent, ShiftFormData, Shift>(ShiftFormDialogComponent, {
        data: { shift },
        width: '640px',
        maxWidth: '96vw',
        disableClose: true,
        autoFocus: 'first-tabbable',
      })
      .afterClosed()
      .pipe(filter((saved): saved is Shift => !!saved))
      .subscribe((saved) => {
        this.toast.success(`Shift "${saved.name}" ${shift ? 'updated' : 'created'} successfully.`);
        this.refresh();
      });
  }

  private remove(shift: Shift): void {
    this.confirm
      .confirmDelete('Shift', shift.name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.shiftsApi.delete(shift.id).subscribe({
          next: () => {
            this.toast.success(`Shift "${shift.name}" deleted.`);
            this.refresh();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  /** Reads the shifts and the head counts again (after a save, and from the Refresh button). */
  protected refresh(): void {
    this.shifts.reload();
    this.employees.reload();
  }
}
