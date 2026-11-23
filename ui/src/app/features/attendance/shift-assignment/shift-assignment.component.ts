import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { DateAdapter, ErrorStateMatcher, MAT_DATE_FORMATS } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatSelectModule } from '@angular/material/select';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { Shift, ShiftAssignmentResult } from '../../../core/models/attendance.models';
import { PagedResult, isAppError } from '../../../core/models/common.models';
import { EmployeeFilter, EmployeeListItem } from '../../../core/models/employee.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import {
  ShiftAssignmentDataService,
  ShiftDataService,
} from '../../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import {
  EmployeeShiftState,
  MAX_SHIFT_ASSIGNMENT_EMPLOYEES,
  isUnchangedShiftAssignment,
  latestShiftStart,
  shiftStartError,
} from '../../../core/utilities/shift-assignment';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { CellTemplateDirective } from '../../../shared/components/data-table/cell-template.directive';
import { DataTableComponent } from '../../../shared/components/data-table/data-table.component';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { ExcelActionsComponent } from '../../../shared/components/excel/excel-actions.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { ISO_DATE_FORMATS, IsoDateAdapter } from '../../../shared/forms/iso-date-adapter';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { todayIso } from '../../../shared/utilities/date.util';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';

/** Fallback colours for shifts that have none (the API's lookup carries no colour). */
const SHIFT_PALETTE = ['#1e3a8a', '#0d9488', '#2563eb', '#d97706', '#7c3aed', '#db2777'];

/** A shift card: count of employees on it. */
interface ShiftCard {
  shift: Shift;
  color: string;
  count: number | null;
}

/** Assign a shift to one or many employees at once, from today or a later date. */
@Component({
  selector: 'app-shift-assignment',
  imports: [
    AppDatePipe,
    CellTemplateDirective,
    DataTableComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    ExcelActionsComponent,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    PageHeaderComponent,
    ReactiveFormsModule,
    SearchFieldComponent,
  ],
  providers: [
    { provide: DateAdapter, useClass: IsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ISO_DATE_FORMATS },
  ],
  templateUrl: './shift-assignment.component.html',
  styleUrl: './shift-assignment.component.scss',
})
export class ShiftAssignmentComponent {
  /** Assigning a shift edits the employee: employees:Edit (UX only; the server enforces). */
  protected readonly permissions = inject(PermissionService);
  private readonly employeesApi = inject(EmployeeDataService);
  private readonly assignmentsApi = inject(ShiftAssignmentDataService);
  private readonly shiftsApi = inject(ShiftDataService);
  private readonly settings = inject(AppSettingsService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly toast = inject(UiNotificationService);
  private readonly appConfig = inject(APP_CONFIG);

  protected readonly canEdit = computed(() => this.permissions.can('employees:Edit'));
  protected readonly maxEmployees = MAX_SHIFT_ASSIGNMENT_EMPLOYEES;
  protected readonly pageSizeOptions = this.appConfig.pageSizeOptions;
  protected readonly query = new ListQuery<EmployeeFilter>({
    pageSize: this.appConfig.defaultPageSize,
    sort: { active: 'employeeCode', direction: 'asc' },
  });

  private readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        org: this.lookupService.organization(),
        shifts: this.shiftsApi.getAll().pipe(catchError(() => of([] as Shift[]))),
      }),
  });
  protected readonly departmentOptions = computed(() =>
    options(safeValue(this.lookups)?.org.departments ?? [], (d) => d.name),
  );
  protected readonly branchOptions = computed(() =>
    options(safeValue(this.lookups)?.org.branches ?? [], (b) => b.name),
  );
  private readonly allShifts = computed(() => safeValue(this.lookups)?.shifts ?? []);
  /** Shifts that can be assigned. */
  protected readonly shifts = computed(() => this.allShifts().filter((s) => s.status === 'Active'));
  /** Every shift for the pickers, active first; inactive ones are listed but can't be chosen. */
  protected readonly pickerShifts = computed(() =>
    [...this.allShifts()].sort(
      (a, b) => Number(a.status !== 'Active') - Number(b.status !== 'Active'),
    ),
  );
  private readonly shiftById = computed(
    () => new Map(this.allShifts().map((s, i) => [s.id, { shift: s, color: colorOf(s, i) }])),
  );

  /** Employees per active shift, for the cards (unfiltered; reloaded after every assignment). */
  private readonly counts = rxResource({
    params: () => this.shifts().map((s) => s.id),
    stream: ({ params: ids }) => {
      const total = (shiftId: number | null): Observable<number> =>
        this.employeesApi
          .query({ pageIndex: 0, pageSize: 1, filters: shiftId === null ? {} : { shiftId } })
          .pipe(map((r) => r.total));
      const without = this.employeesApi
        .query({ pageIndex: 0, pageSize: 1, filters: { withoutShift: true } })
        .pipe(map((r) => r.total));
      return forkJoin({
        all: total(null),
        without,
        perShift: ids.length ? forkJoin(ids.map((id) => total(id))) : of([] as number[]),
      }).pipe(
        map(({ all, without, perShift }) => ({
          all,
          without,
          byShift: new Map(ids.map((id, i) => [id, perShift[i]])),
        })),
      );
    },
  });
  protected readonly totalEmployees = computed(() => safeValue(this.counts)?.all ?? null);
  protected readonly shiftCards = computed<ShiftCard[]>(() => {
    const counts = safeValue(this.counts)?.byShift;
    return this.shifts().map((shift) => ({
      shift,
      color: this.shiftById().get(shift.id)?.color ?? SHIFT_PALETTE[0],
      count: counts?.get(shift.id) ?? null,
    }));
  });
  /** Employees with no shift. */
  protected readonly withoutShift = computed(() => safeValue(this.counts)?.without ?? null);
  protected readonly activeShiftId = computed(() => this.query.filters().shiftId ?? null);
  protected readonly showingWithoutShift = computed(
    () => this.query.filters().withoutShift === true,
  );

  protected readonly page = rxResource({
    params: () => this.query.request(),
    stream: ({ params }) => this.employeesApi.query(params),
  });
  protected readonly result = linkedSignal<
    PagedResult<EmployeeListItem> | undefined,
    PagedResult<EmployeeListItem> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  /** Shift and scheduled move of every employee seen so far, so a selection can span pages. */
  private readonly knownShift = signal<ReadonlyMap<number, EmployeeShiftState>>(new Map());
  protected readonly targetShiftId = signal<number | null>(null);
  /** Today in the organization's time zone: the earliest start date. */
  protected readonly today = signal(todayIso());
  protected readonly latestStart = computed(() => latestShiftStart(this.today()));
  /** First day of the new shift (yyyy-MM-dd); null while the typed date is not valid. */
  protected readonly effectiveFrom = signal<string | null>(this.today());
  /** The "Starts on" input (null while the typed text is not a date); mirrors `effectiveFrom`. */
  protected readonly dateControl = new FormControl<string | null>(this.today());
  /** The server's message about the start date, shown under the field. */
  protected readonly dateError = signal('');
  /** The field has lost focus once: an empty or half-typed date is reported from then on. */
  protected readonly dateTouched = signal(false);
  /**
   * What is shown under "Starts on": the server's message, else the same check made here first. The
   * button stays available for a date out of range, because the server's "today" decides.
   */
  protected readonly dateMessage = computed(() => {
    if (this.dateError()) return this.dateError();
    const from = this.effectiveFrom();
    if (from === null && !this.dateTouched()) return '';
    return shiftStartError(from, this.today());
  });
  /** Puts "Starts on" in its error state (red outline, aria-invalid) while there is a message. */
  protected readonly dateErrorState: ErrorStateMatcher = {
    isErrorState: () => !!this.dateMessage(),
  };
  protected readonly tooMany = computed(
    () => this.selected().size > MAX_SHIFT_ASSIGNMENT_EMPLOYEES,
  );
  protected readonly saving = signal(false);
  /** Employees changed by the last assignment: their rows show "Updated". */
  protected readonly updatedIds = signal<ReadonlySet<number>>(new Set());
  protected readonly targetShiftName = computed(
    () => this.shifts().find((s) => s.id === this.targetShiftId())?.name ?? '',
  );

  /**
   * Selected employees the assignment would change (a preview: the server decides). The others
   * are already on the chosen shift, or already moving to it on that date.
   */
  protected readonly toAssign = computed(() => {
    const target = this.targetShiftId();
    return [...this.selected()].filter((id) => !this.wouldSkip(id, target));
  });

  /** "Now: 2 on Warehouse morning, 1 on no shift · 2 skipped, already on it" */
  protected readonly selectionSummary = computed(() => {
    const known = this.knownShift();
    const target = this.targetShiftId();
    const tally = new Map<string, number>();
    let skipped = 0;
    for (const id of this.selected()) {
      if (this.wouldSkip(id, target)) {
        skipped++;
        continue;
      }
      const shiftId = known.get(id)?.shiftId ?? null;
      const name = shiftId === null ? 'no shift' : this.shiftName(shiftId);
      tally.set(name, (tally.get(name) ?? 0) + 1);
    }
    const now = [...tally].map(([name, n]) => `${n} on ${name}`).join(', ');
    const parts = [now ? `Now: ${now}` : ''];
    if (skipped) parts.push(`${skipped} skipped, already on it`);
    return parts.filter(Boolean).join(' · ');
  });

  protected readonly columns: TableColumn<EmployeeListItem>[] = [
    {
      key: 'fullName',
      header: 'Employee',
      sortable: true,
      nowrap: true,
      badge: (row) => initials(row.fullName),
      subtitle: (row) => row.employeeCode,
    },
    {
      key: 'departmentName',
      header: 'Department · Branch',
      sortable: true,
      hideBelow: 'md',
      subtitle: (row) => row.branchName,
    },
    { key: 'shiftName', header: 'Current shift', sortable: true },
    { key: 'shiftSince', header: 'Since', hideBelow: 'md' },
    { key: 'change', header: '', align: 'end', width: '96px' },
  ];
  protected readonly visibleColumns = computed(() =>
    this.canEdit() ? this.columns : this.columns.filter((c) => c.key !== 'change'),
  );
  protected readonly rowLabel = (row: EmployeeListItem) => row.fullName;

  constructor() {
    this.dateControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.setEffectiveFrom(value));
    effect(() => {
      const value = safeValue(this.page);
      if (value && value.pageIndex !== this.query.pageIndex()) {
        this.query.pageIndex.set(value.pageIndex);
      }
    });
    effect(() => {
      const rows = this.result()?.items ?? [];
      this.knownShift.update((known) => {
        const next = new Map(known);
        for (const row of rows) {
          next.set(row.id, {
            shiftId: row.shiftId,
            nextShiftId: row.nextShiftId,
            nextShiftFrom: row.nextShiftFrom,
          });
        }
        return next;
      });
    });
  }

  protected shiftOf(row: EmployeeListItem): { shift: Shift; color: string } | null {
    return row.shiftId === null ? null : (this.shiftById().get(row.shiftId) ?? null);
  }

  protected shiftName(id: number): string {
    return this.shiftById().get(id)?.shift.name ?? `Shift #${id}`;
  }

  private wouldSkip(id: number, target: number | null): boolean {
    const from = this.effectiveFrom();
    const state = this.knownShift().get(id);
    return (
      target !== null && from !== null && !!state && isUnchangedShiftAssignment(state, target, from)
    );
  }

  protected setFilter<K extends keyof EmployeeFilter>(
    key: K,
    value: EmployeeFilter[K] | null,
  ): void {
    this.query.setFilter(key, value);
  }

  protected value<K extends keyof EmployeeFilter>(key: K): EmployeeFilter[K] | null {
    return (this.query.filters()[key] ?? null) as EmployeeFilter[K] | null;
  }

  /** A shift card (or "All employees", with null) lists that shift's employees. */
  protected showShift(shiftId: number | null): void {
    this.query.setFilter('withoutShift', null);
    this.query.setFilter('shiftId', shiftId);
  }

  /** The "No shift yet" card lists the employees who still need a shift. */
  protected showWithoutShift(): void {
    this.query.setFilter('shiftId', null);
    this.query.setFilter('withoutShift', true);
  }

  protected setEffectiveFrom(value: string | null): void {
    this.effectiveFrom.set(value);
    if (this.dateControl.value !== value) {
      this.dateControl.setValue(value, { emitEvent: false });
    }
    this.dateError.set('');
  }

  protected clearSelection(): void {
    this.selected.set(new Set());
    this.targetShiftId.set(null);
    this.today.set(todayIso());
    this.setEffectiveFrom(this.today());
    this.dateTouched.set(false);
  }

  /** Bulk assign from the selection bar: the whole selection, from the chosen date. */
  protected assign(): void {
    const shiftId = this.targetShiftId();
    const from = this.effectiveFrom();
    if (shiftId === null || from === null || this.tooMany() || this.toAssign().length === 0) {
      return;
    }
    this.save([...this.selected()], shiftId, from, true);
  }

  /** "Change" (or "Assign") on one row: the new shift starts today. */
  protected change(row: EmployeeListItem, shift: Shift): void {
    if (row.shiftId === shift.id || shift.status !== 'Active') return;
    this.save([row.id], shift.id, todayIso(), false);
  }

  private save(ids: number[], shiftId: number, effectiveFrom: string, bulk: boolean): void {
    if (ids.length === 0 || this.saving()) return;
    this.saving.set(true);
    this.dateError.set('');
    // Shifts before the save: tells a cancelled scheduled move apart from a real move.
    const before = this.knownShift();
    this.assignmentsApi.assign({ employeeIds: ids, shiftId, effectiveFrom }).subscribe({
      next: (result) => {
        this.saving.set(false);
        this.toast.success(this.describe(result, before));
        this.updatedIds.set(
          new Set(result.employees.filter((e) => e.outcome !== 'Skipped').map((e) => e.employeeId)),
        );
        if (bulk) this.clearSelection();
        this.page.reload();
        this.counts.reload();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        const dateError = isAppError(error) ? error.fieldErrors?.['effectiveFrom'] : undefined;
        if (bulk && dateError) {
          this.dateError.set(dateError);
        } else {
          this.toast.error(error);
        }
        this.page.reload();
        this.counts.reload();
      },
    });
  }

  /**
   * "2 employees move to Warehouse Morning from today · 1 scheduled move cancelled · 1 skipped,
   * already on it". An employee who was already on the shift and comes back Assigned only lost a
   * move scheduled elsewhere: they are counted as a cancelled move, not as moving.
   */
  private describe(
    result: ShiftAssignmentResult,
    before: ReadonlyMap<number, EmployeeShiftState>,
  ): string {
    const cancelled = result.employees.filter(
      (e) => e.outcome === 'Assigned' && before.get(e.employeeId)?.shiftId === result.shiftId,
    ).length;
    const moved = Math.max(0, result.assigned + result.scheduled - cancelled);
    const parts: string[] = [];
    if (moved > 0) {
      const when =
        result.effectiveFrom <= todayIso()
          ? 'today'
          : this.settings.formatDate(result.effectiveFrom);
      const name = this.shiftName(result.shiftId);
      parts.push(`${moved} employee${moved === 1 ? ' moves' : 's move'} to ${name} from ${when}`);
    }
    if (cancelled > 0) {
      parts.push(`${cancelled} scheduled move${cancelled === 1 ? '' : 's'} cancelled`);
    }
    const skipped = result.skipped ? `${result.skipped} skipped, already on it` : '';
    if (parts.length === 0) {
      return `No change: ${skipped || 'nothing to assign'}.`;
    }
    if (skipped) parts.push(skipped);
    return parts.join(' · ');
  }
}

function colorOf(shift: Shift, index: number): string {
  return /^#[0-9a-f]{3,8}$/i.test(shift.color ?? '')
    ? shift.color
    : SHIFT_PALETTE[index % SHIFT_PALETTE.length];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
