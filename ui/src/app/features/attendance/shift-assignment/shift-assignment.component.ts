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
import {
  RotationPattern,
  Shift,
  ShiftAssignmentResult,
} from '../../../core/models/attendance.models';
import { PagedResult, isAppError } from '../../../core/models/common.models';
import {
  EmployeeFilter,
  EmployeeListItem,
  ScheduledShift,
} from '../../../core/models/employee.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  RotationPatternDataService,
  ShiftAssignmentDataService,
  ShiftDataService,
} from '../../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import {
  EmployeeShiftState,
  MAX_ROTATION_ANCHOR_DAYS_BEFORE,
  MAX_SHIFT_ASSIGNMENT_EMPLOYEES,
  ShiftAssignmentTarget,
  assignmentTarget,
  cancelsScheduledMove,
  isUnchangedShiftAssignment,
  keptRotationAnchor,
  laterMoves,
  latestShiftStart,
  rotationAnchorError,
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
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { ISO_DATE_FORMATS, IsoDateAdapter } from '../../../shared/forms/iso-date-adapter';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { addDays, todayIso } from '../../../shared/utilities/date.util';
import { ListQuery } from '../../../shared/utilities/list-query';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';

/** Fallback colours for shifts that have none (the API's lookup carries no colour). */
const SHIFT_PALETTE = ['#1e3a8a', '#0d9488', '#2563eb', '#d97706', '#7c3aed', '#db2777'];

/** A choice of the Shift filter: count of employees on it. */
interface ShiftCard {
  shift: Shift;
  color: string;
  count: number | null;
}

/** What the selection bar assigns: one fixed shift, or a rotation pattern. */
type AssignKind = 'shift' | 'rotation';

/**
 * Assign a shift or a rotation pattern to one or many employees at once, from today or a later
 * date. A rotation's cycle start (anchor) defaults to the start date. Several moves may wait for one
 * employee: the Since column lists them all, each with its own cancel button.
 */
@Component({
  selector: 'app-shift-assignment',
  host: { class: 'list-page' },
  imports: [
    AppDatePipe,
    CellTemplateDirective,
    DataTableComponent,
    EmptyStateComponent,
    ErrorBannerComponent,
    ExcelActionsComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatSelectModule,
    PageHeaderComponent,
    RefreshButtonComponent,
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
  private readonly patternsApi = inject(RotationPatternDataService);
  private readonly settings = inject(AppSettingsService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly toast = inject(UiNotificationService);
  private readonly confirm = inject(ConfirmDialogService);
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
        patterns: this.patternsApi.getAll().pipe(catchError(() => of([] as RotationPattern[]))),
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
  private readonly allPatterns = computed(() => safeValue(this.lookups)?.patterns ?? []);
  /** Every pattern for the picker, active first; inactive ones are listed but can't be chosen. */
  protected readonly pickerPatterns = computed(() =>
    [...this.allPatterns()].sort(
      (a, b) =>
        Number(a.status !== 'Active') - Number(b.status !== 'Active') ||
        a.code.localeCompare(b.code),
    ),
  );
  private readonly patternById = computed(
    () => new Map(this.allPatterns().map((p) => [p.id, p] as const)),
  );
  private readonly shiftById = computed(
    () => new Map(this.allShifts().map((s, i) => [s.id, { shift: s, color: colorOf(s, i) }])),
  );

  /** Employees per active shift, for the Shift filter (unfiltered; reloaded after every assignment). */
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
  /** The Shift filter's value: a shift id, `none` (no shift yet) or null (all employees). */
  protected readonly shiftChoice = computed<number | 'none' | null>(() =>
    this.showingWithoutShift() ? 'none' : this.activeShiftId(),
  );

  /** Counts beside the title (unfiltered). */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const without = this.withoutShift();
    return [
      { label: 'Total employees', value: this.totalEmployees(), tone: 'primary' },
      { label: 'Active shifts', value: this.shifts().length, tone: 'info' },
      {
        label: 'No shift yet',
        value: without,
        tone: (without ?? 0) > 0 ? 'warning' : 'neutral',
        hint: 'Employees who still need a shift',
      },
    ];
  });

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(() => {
    const f = this.query.filters();
    return [f.departmentId, f.branchId, f.shiftId, f.withoutShift || null].filter(
      (v) => v !== null && v !== undefined,
    ).length;
  });

  protected readonly chips = computed<FilterChip[]>(() => {
    const f = this.query.filters();
    const label = (options: { value: unknown; label: string }[], value: unknown) =>
      options.find((o) => o.value === value)?.label ?? String(value);
    const chips: FilterChip[] = [];
    if (f.withoutShift) chips.push({ key: 'shift', name: 'Shift', label: 'No shift yet' });
    if (f.shiftId != null) {
      const shift = this.shiftById().get(f.shiftId)?.shift;
      chips.push({ key: 'shift', name: 'Shift', label: shift?.name ?? `Shift #${f.shiftId}` });
    }
    if (f.departmentId != null) {
      chips.push({
        key: 'departmentId',
        name: 'Department',
        label: label(this.departmentOptions(), f.departmentId),
      });
    }
    if (f.branchId != null) {
      chips.push({
        key: 'branchId',
        name: 'Branch',
        label: label(this.branchOptions(), f.branchId),
      });
    }
    return chips;
  });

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
  /** True while the employees or the counts are loading. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.counts.isLoading());

  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  /** Shift and scheduled moves of every employee seen so far, so a selection can span pages. */
  private readonly knownShift = signal<ReadonlyMap<number, EmployeeShiftState>>(new Map());
  protected readonly targetShiftId = signal<number | null>(null);
  protected readonly kind = signal<AssignKind>('shift');
  protected readonly targetPatternId = signal<number | null>(null);
  /**
   * The cycle start that keeps the phase: when the chosen pattern is the one every selected
   * employee is on (or moving to) with one shared anchor. Null otherwise.
   */
  protected readonly keptAnchor = computed(() => {
    if (this.kind() !== 'rotation') return null;
    const patternId = this.targetPatternId();
    const known = this.knownShift();
    const states: EmployeeShiftState[] = [];
    for (const id of this.selected()) {
      const state = known.get(id);
      if (!state) return null;
      states.push(state);
    }
    const cycleDays = this.patternById().get(patternId ?? -1)?.cycleDays ?? 0;
    return keptRotationAnchor(states, patternId, cycleDays, this.effectiveFrom());
  });
  /**
   * The cycle start (yyyy-MM-dd); null: the start date (the server's default). Prefilled with
   * {@link keptAnchor}, so assigning the same pattern again keeps the cycle (and is skipped)
   * instead of restarting it; the user can still change it.
   */
  protected readonly anchor = linkedSignal<string | null>(() => this.keptAnchor());
  /** True while the cycle start is the one that keeps the current cycle. */
  protected readonly keepsCycle = computed(
    () => this.keptAnchor() !== null && this.anchor() === this.keptAnchor(),
  );
  /** The "Cycle starts" input (null while empty or not a date); mirrors `anchor`. */
  protected readonly anchorControl = new FormControl<string | null>(null);
  /** The server's message about the cycle start. */
  protected readonly anchorServerError = signal('');
  protected readonly anchorMessage = computed(
    () => this.anchorServerError() || rotationAnchorError(this.anchor(), this.effectiveFrom()),
  );
  protected readonly anchorErrorState: ErrorStateMatcher = {
    isErrorState: () => !!this.anchorMessage(),
  };
  /** Earliest cycle start the picker offers: 366 days before the start date. */
  protected readonly earliestAnchor = computed(() => {
    const from = this.effectiveFrom() ?? this.today();
    return addDays(from, -MAX_ROTATION_ANCHOR_DAYS_BEFORE);
  });
  /** What the bar would assign; null until a shift or a pattern is chosen. */
  protected readonly target = computed<ShiftAssignmentTarget | null>(() => {
    const from = this.effectiveFrom() ?? this.today();
    if (this.kind() === 'shift') {
      const shiftId = this.targetShiftId();
      return shiftId === null ? null : assignmentTarget({ shiftId, effectiveFrom: from });
    }
    const rotationPatternId = this.targetPatternId();
    return rotationPatternId === null
      ? null
      : assignmentTarget({
          shiftId: null,
          rotationPatternId,
          rotationAnchorDate: this.anchor(),
          effectiveFrom: from,
        });
  });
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
  /** The chosen pattern's steps in short ("WH-AM 7d · WH-PM 7d"). */
  protected readonly targetPatternSteps = computed(() => {
    const pattern = this.patternById().get(this.targetPatternId() ?? -1);
    return pattern ? this.stepsText(pattern) : '';
  });

  /**
   * Selected employees the assignment would change (a preview: the server decides). The others
   * are already on the chosen shift on that date.
   */
  protected readonly toAssign = computed(() => {
    const target = this.target();
    return [...this.selected()].filter((id) => !this.wouldSkip(id, target));
  });

  /**
   * "Now: 2 on Warehouse morning, 1 on no shift · 2 skipped, already on it · 1 has a later move that
   * stays" (the new shift then only lasts until that move starts).
   */
  protected readonly selectionSummary = computed(() => {
    const known = this.knownShift();
    const target = this.target();
    const from = this.effectiveFrom();
    const tally = new Map<string, number>();
    let skipped = 0;
    let later = 0;
    for (const id of this.selected()) {
      if (this.wouldSkip(id, target)) {
        skipped++;
        continue;
      }
      const state = known.get(id);
      if (target && from && state && laterMoves(state, from).length > 0) later++;
      const shiftId = state?.shiftId ?? null;
      const name =
        state?.rotationPatternId != null
          ? this.patternName(state.rotationPatternId)
          : shiftId === null
            ? 'no shift'
            : this.shiftName(shiftId);
      tally.set(name, (tally.get(name) ?? 0) + 1);
    }
    const now = [...tally].map(([name, n]) => `${n} on ${name}`).join(', ');
    const parts = [now ? `Now: ${now}` : ''];
    if (skipped) parts.push(`${skipped} skipped, already on it`);
    if (later) {
      parts.push(
        later === 1 ? '1 has a later move that stays' : `${later} have later moves that stay`,
      );
    }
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
    this.anchorControl.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.setAnchor(value));
    // A prefilled cycle start shows in the field too.
    effect(() => {
      const anchor = this.anchor();
      if (this.anchorControl.value !== anchor) {
        this.anchorControl.setValue(anchor, { emitEvent: false });
      }
    });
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
            rotationPatternId: row.rotationPatternId,
            rotationAnchorDate: row.rotationAnchorDate,
            scheduledShifts: row.scheduledShifts,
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

  /** The rotation in force today, or null when the row is a fixed shift (or none). */
  protected rotationOf(
    row: EmployeeListItem,
  ): RotationPattern | { id: number; code: string; name: string } | null {
    if (row.rotationPatternId === null) return null;
    return (
      this.patternById().get(row.rotationPatternId) ?? {
        id: row.rotationPatternId,
        code: `#${row.rotationPatternId}`,
        name: 'Rotation',
      }
    );
  }

  protected patternName(id: number): string {
    const pattern = this.patternById().get(id);
    return pattern ? `${pattern.code} · ${pattern.name}` : `Rotation #${id}`;
  }

  /** What a scheduled move goes to: a rotation, a shift, or no shift. */
  protected moveName(move: ScheduledShift): string {
    if (move.rotationPatternId !== null)
      return `rotation ${this.patternName(move.rotationPatternId)}`;
    return move.shiftId === null ? 'no shift' : this.shiftName(move.shiftId);
  }

  /** Accessible name of a move's cancel button. */
  protected cancelMoveLabel(row: EmployeeListItem, move: ScheduledShift): string {
    const date = this.settings.formatDate(move.effectiveFrom);
    return `Cancel the move of ${row.fullName} to ${this.moveName(move)} on ${date}`;
  }

  /** Cancels one scheduled move after a confirmation; the other moves and the current shift stay. */
  protected cancelMove(row: EmployeeListItem, move: ScheduledShift): void {
    if (this.saving()) return;
    const date = this.settings.formatDate(move.effectiveFrom);
    this.confirm
      .confirm({
        title: 'Cancel scheduled move?',
        message: `${row.fullName} will not move to ${this.moveName(move)} on ${date}. The current shift and other scheduled moves stay.`,
        confirmText: 'Cancel move',
        cancelText: 'Keep move',
        destructive: true,
      })
      .subscribe((confirmed) => {
        if (!confirmed || this.saving()) return;
        this.saving.set(true);
        this.assignmentsApi.cancelScheduled(row.id, move.effectiveFrom).subscribe({
          next: () => {
            this.saving.set(false);
            this.toast.success('1 scheduled move cancelled');
            this.updatedIds.set(new Set([row.id]));
            this.page.reload();
          },
          error: (error: unknown) => {
            this.saving.set(false);
            this.toast.error(error);
            this.page.reload();
          },
        });
      });
  }

  protected stepsText(pattern: Pick<RotationPattern, 'steps'>): string {
    return [...pattern.steps]
      .sort((a, b) => a.sequence - b.sequence)
      .map(
        (s) =>
          `${s.shiftId === null ? 'Off' : (this.shiftById().get(s.shiftId)?.shift.code ?? `#${s.shiftId}`)} ${s.days}d`,
      )
      .join(' · ');
  }

  protected setKind(kind: AssignKind): void {
    this.kind.set(kind);
    this.anchorServerError.set('');
  }

  protected setAnchor(value: string | null): void {
    this.anchor.set(value);
    if (this.anchorControl.value !== value) {
      this.anchorControl.setValue(value, { emitEvent: false });
    }
    this.anchorServerError.set('');
  }

  private wouldSkip(id: number, target: ShiftAssignmentTarget | null): boolean {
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

  /** A shift (or every employee, with null) lists that shift's employees. */
  protected showShift(shiftId: number | null): void {
    this.query.setFilter('withoutShift', null);
    this.query.setFilter('shiftId', shiftId);
  }

  /** "No shift yet" lists the employees who still need a shift. */
  protected showWithoutShift(): void {
    this.query.setFilter('shiftId', null);
    this.query.setFilter('withoutShift', true);
  }

  /** From the Shift filter. */
  protected setShiftChoice(choice: number | 'none' | null): void {
    if (choice === 'none') this.showWithoutShift();
    else this.showShift(choice);
  }

  protected removeChip(key: string): void {
    if (key === 'shift') this.showShift(null);
    if (key === 'departmentId' || key === 'branchId') this.query.setFilter(key, null);
  }

  /** Clears the Filter drawer's filters (the search stays). */
  protected clearFilters(): void {
    this.showShift(null);
    this.query.setFilter('departmentId', null);
    this.query.setFilter('branchId', null);
  }

  /** The Refresh button: reads the employees and the counts again, keeping filters and selection. */
  protected refreshData(): void {
    this.page.reload();
    this.counts.reload();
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
    this.targetPatternId.set(null);
    this.setAnchor(null);
    this.today.set(todayIso());
    this.setEffectiveFrom(this.today());
    this.dateTouched.set(false);
  }

  /** Bulk assign from the selection bar: the whole selection, from the chosen date. */
  protected assign(): void {
    const target = this.target();
    const from = this.effectiveFrom();
    if (target === null || from === null || this.tooMany() || this.toAssign().length === 0) {
      return;
    }
    if (target.rotationPatternId !== null && this.anchorMessage()) return;
    this.save([...this.selected()], target, from, true);
  }

  /** True when the row already is on the fixed shift (a rotation is never "on" one shift). */
  protected isOnShift(row: EmployeeListItem, shift: Shift): boolean {
    return row.rotationPatternId === null && row.shiftId === shift.id;
  }

  /** "Change" (or "Assign") on one row: the new shift starts today. */
  protected change(row: EmployeeListItem, shift: Shift): void {
    if (this.isOnShift(row, shift) || shift.status !== 'Active') return;
    const today = todayIso();
    this.save(
      [row.id],
      assignmentTarget({ shiftId: shift.id, effectiveFrom: today }),
      today,
      false,
    );
  }

  private save(
    ids: number[],
    target: ShiftAssignmentTarget,
    effectiveFrom: string,
    bulk: boolean,
  ): void {
    if (ids.length === 0 || this.saving()) return;
    this.saving.set(true);
    this.dateError.set('');
    this.anchorServerError.set('');
    // Shifts before the save: tells a cancelled scheduled move apart from a real move.
    const before = this.knownShift();
    const request = {
      employeeIds: ids,
      shiftId: target.shiftId,
      rotationPatternId: target.rotationPatternId,
      // Null asks for the default: the start date.
      rotationAnchorDate: target.rotationPatternId === null ? null : this.anchor(),
      effectiveFrom,
    };
    this.assignmentsApi.assign(request).subscribe({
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
        const fields = isAppError(error) ? error.fieldErrors : undefined;
        const dateError = fields?.['effectiveFrom'];
        const anchorError = fields?.['rotationAnchorDate'];
        if (bulk && (dateError || anchorError)) {
          this.dateError.set(dateError ?? '');
          this.anchorServerError.set(anchorError ?? '');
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
   * already on it". An employee who would be on the shift anyway and comes back Assigned only lost the
   * move that started on that date: they are counted as a cancelled move, not as moving.
   */
  private describe(
    result: ShiftAssignmentResult,
    before: ReadonlyMap<number, EmployeeShiftState>,
  ): string {
    const target: ShiftAssignmentTarget = {
      shiftId: result.shiftId,
      rotationPatternId: result.rotationPatternId,
      rotationAnchorDate: result.rotationAnchorDate,
    };
    const cancelled = result.employees.filter((e) => {
      const state = before.get(e.employeeId);
      return (
        e.outcome === 'Assigned' &&
        !!state &&
        cancelsScheduledMove(state, target, result.effectiveFrom)
      );
    }).length;
    const moved = Math.max(0, result.assigned + result.scheduled - cancelled);
    const parts: string[] = [];
    if (moved > 0) {
      const when =
        result.effectiveFrom <= todayIso()
          ? 'today'
          : this.settings.formatDate(result.effectiveFrom);
      const name =
        result.rotationPatternId !== null
          ? `rotation ${this.patternName(result.rotationPatternId)}`
          : result.shiftId === null
            ? 'no shift'
            : this.shiftName(result.shiftId);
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
