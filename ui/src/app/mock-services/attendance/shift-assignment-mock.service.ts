import { Injectable, Injector, computed, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import {
  ShiftAssignmentOutcome,
  ShiftAssignmentRequest,
  ShiftAssignmentResult,
} from '../../core/models/attendance.models';
import { Employee, ScheduledShift } from '../../core/models/employee.models';
import { ShiftAssignmentDataService } from '../../core/services/data/attendance-data.services';
import {
  EmployeeShiftState,
  MAX_SHIFT_ASSIGNMENT_EMPLOYEES,
  ShiftAssignmentTarget,
  assignmentTarget,
  cancelsScheduledMove,
  isUnchangedShiftAssignment,
  rotationAnchorError,
  sameAssignmentTarget,
  shiftStartError,
} from '../../core/utilities/shift-assignment';
import {
  ScheduleContext,
  ScheduledDay,
  representativeShiftId,
  resolveScheduledDay,
  scheduleContext,
} from '../../core/utilities/shift-rotation';
import { todayIso } from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { mockError, mockResponse } from '../mock-response';
import { persistedSignal } from '../persistence';
import { ShiftMockService } from './attendance-mock.services';
import { RotationPatternMockService } from './rotation-pattern-mock.service';

/**
 * One row of an employee's shift timeline (mirrors `att.EmployeeShiftAssignment`). `appliedOn` null
 * means scheduled: not yet in force. At most one row per employee and date. The kind: Fixed (a shift),
 * Rotation (a pattern and its anchor, no shift) or Removed (neither). Rows saved before rotations
 * existed have no rotation fields: read them as null.
 */
export interface ShiftAssignmentRow {
  id: number;
  employeeId: number;
  /** Null with a rotation, and when the shift was removed from this date. */
  shiftId: number | null;
  rotationPatternId?: number | null;
  /** yyyy-MM-dd, on or before `effectiveFrom`; set with a rotation only. */
  rotationAnchorDate?: string | null;
  effectiveFrom: string;
  appliedOn: string | null;
}

/** What the employee list shows about the timeline. */
export interface ShiftTimeline {
  shiftSince: string | null;
  nextShiftId: number | null;
  nextShiftFrom: string | null;
  rotationPatternId: number | null;
  rotationAnchorDate: string | null;
  nextRotationPatternId: number | null;
  nextRotationAnchorDate: string | null;
  scheduledShifts: ScheduledShift[];
}

/** The kind of a row as an assignment target. */
function targetOf(row: ShiftAssignmentRow): ShiftAssignmentTarget {
  const rotationPatternId = row.rotationPatternId ?? null;
  return rotationPatternId === null
    ? { shiftId: row.shiftId, rotationPatternId: null, rotationAnchorDate: null }
    : {
        shiftId: null,
        rotationPatternId,
        rotationAnchorDate: row.rotationAnchorDate ?? row.effectiveFrom,
      };
}

const FIXED = (shiftId: number | null): ShiftAssignmentTarget => ({
  shiftId,
  rotationPatternId: null,
  rotationAnchorDate: null,
});

/** The API's list of codes in an activity entry: ten named, the rest counted. */
function employeeCodes(codes: readonly string[]): string {
  const listed = 10;
  const named = codes.slice(0, listed).join(', ');
  return codes.length > listed ? `${named} and ${codes.length - listed} more` : named;
}

const EXITED = new Set<Employee['employmentStatus']>(['Resigned', 'Terminated']);

/**
 * Effective-dated shift and rotation assignment, the same rules as the API:
 *
 *  - all or nothing; 1 to 200 employees, every one existing and not exited; exactly one of an
 *    active shift and an active rotation pattern; a start date from today up to a year ahead; a
 *    cycle start (rotation only, default the start date) on or before the start date and at most
 *    366 days earlier;
 *  - several moves may wait, each lasting until the next one starts; an assignment replaces only the
 *    pending move that starts on the same date;
 *  - today changes the current shift at once (a second change on the same day rewrites today's row,
 *    and changing back to the shift held before today removes it); a later date stores a pending row;
 *  - Skipped when nothing would change, comparing the whole kind (shift, pattern and anchor): the
 *    target already applies on that date and no move starts then, or the same target is already
 *    scheduled for that date. When the target already applies and another move starts that day, that
 *    move is cancelled and the outcome is Assigned;
 *  - D3: the employee's shift (`hr.Employee.ShiftId`) of a rotation is the pattern's first working
 *    shift, set once when the row is applied (today, or by the job); never refreshed daily.
 *
 * The API applies due moves with a background job at business midnight. The mock imitates it with
 * {@link takeDue}, which the employee service runs before every read or write. An employee who left
 * keeps the shift they had: their pending moves are deleted, on exit and by the job.
 */
@Injectable({ providedIn: 'root' })
export class ShiftAssignmentMockService implements ShiftAssignmentDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly activity = inject(ActivityMockService);
  private readonly injector = inject(Injector);
  /** Resolved lazily: both depend on this service. */
  private readonly employees = () => this.injector.get(EmployeeMockService);
  private readonly shifts = () => this.injector.get(ShiftMockService);
  private readonly patterns = () => this.injector.get(RotationPatternMockService);

  /** No seed: an employee without rows has been on the current shift since joining. */
  private readonly rows = persistedSignal<ShiftAssignmentRow[]>('shift_assignments', () => []);
  /** Each employee's rows, rebuilt only when the rows change. */
  private readonly rowsByEmployee = computed(() => {
    const map = new Map<number, ShiftAssignmentRow[]>();
    for (const row of this.rows()) {
      const list = map.get(row.employeeId);
      if (list) list.push(row);
      else map.set(row.employeeId, [row]);
    }
    return map;
  });
  /** The default lookups, rebuilt only when the patterns or the shifts change. */
  private readonly defaultContext = computed(() =>
    scheduleContext(this.patterns().records(), this.shifts().records()),
  );

  assign(request: ShiftAssignmentRequest): Observable<ShiftAssignmentResult> {
    return mockResponse(() => {
      const employees = this.employees();
      employees.applyDueShifts();
      const today = todayIso();
      const ids = [...new Set(request.employeeIds ?? [])];
      const found = this.validate(request, ids, today);
      const target = assignmentTarget(request);

      const results: ShiftAssignmentResult['employees'] = [];
      const counts: Record<ShiftAssignmentOutcome, number> = {
        Assigned: 0,
        Scheduled: 0,
        Skipped: 0,
      };
      const changed: string[] = [];
      // By id, like the API (results and the activity entry).
      for (const employee of [...found].sort((a, b) => a.id - b.id)) {
        const outcome = this.change(employee, target, request.effectiveFrom, today);
        results.push({ employeeId: employee.id, outcome });
        counts[outcome]++;
        if (outcome !== 'Skipped') changed.push(employee.employeeCode);
      }

      if (changed.length > 0) {
        const when = request.effectiveFrom === today ? 'today' : request.effectiveFrom;
        // One entry for the whole assignment, the API's text (ActivityMessages.ShiftAssigned /
        // RotationAssigned): the cycle start is not part of it.
        this.activity.record(
          'attendance',
          `${this.label(target)} assigned to ${employeeCodes(changed)} from ${when}`,
        );
      }
      return {
        shiftId: target.shiftId,
        rotationPatternId: target.rotationPatternId,
        rotationAnchorDate: target.rotationAnchorDate,
        effectiveFrom: request.effectiveFrom,
        assigned: counts.Assigned,
        scheduled: counts.Scheduled,
        skipped: counts.Skipped,
        employees: results,
      };
    }, this.latency);
  }

  cancelScheduled(employeeId: number, effectiveFrom: string): Observable<void> {
    return mockResponse(() => {
      const employees = this.employees();
      employees.applyDueShifts();
      const employee = employees.findById(employeeId);
      if (!employee) {
        throw mockError('NotFound', 'The employee was not found. Reload and try again.');
      }
      const move = this.pendingRows(employeeId).find((r) => r.effectiveFrom === effectiveFrom);
      if (!move) {
        throw mockError(
          'NotFound',
          `No shift move is scheduled for ${effectiveFrom}. Reload and try again.`,
        );
      }
      this.rows.update((rows) => rows.filter((r) => r.id !== move.id));
      this.activity.record(
        'attendance',
        `Shift move of ${employee.employeeCode} from ${effectiveFrom} cancelled`,
      );
    }, this.latency);
  }

  // ---- For other mock services ------------------------------------------------------------

  /**
   * Since, the rotation in force today and the pending moves of one employee (Since falls back to
   * the joining date).
   */
  timelineOf(employee: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>): ShiftTimeline {
    const applied = this.appliedRow(employee.id);
    const scheduledShifts = this.pendingRows(employee.id).map((r) => ({
      effectiveFrom: r.effectiveFrom,
      ...targetOf(r),
    }));
    const now = applied ? targetOf(applied) : null;
    const next = scheduledShifts.at(0);
    return {
      shiftSince:
        applied?.effectiveFrom ?? (employee.shiftId !== null ? employee.joiningDate : null),
      nextShiftId: next?.shiftId ?? null,
      nextShiftFrom: next?.effectiveFrom ?? null,
      rotationPatternId: now?.rotationPatternId ?? null,
      rotationAnchorDate: now?.rotationAnchorDate ?? null,
      nextRotationPatternId: next?.rotationPatternId ?? null,
      nextRotationAnchorDate: next?.rotationAnchorDate ?? null,
      scheduledShifts,
    };
  }

  /**
   * The lookups the resolver needs, built once per operation (the patterns with their steps and
   * the shifts). Pass it to {@link scheduledDay} in loops.
   */
  scheduleContext(weekendDays?: readonly number[]): ScheduleContext {
    if (weekendDays === undefined) return this.defaultContext();
    return scheduleContext(this.patterns().records(), this.shifts().records(), weekendDays);
  }

  /**
   * The employee's scheduled day on `date`: the shared resolver over every timeline row of the
   * employee (applied and scheduled), see `core/utilities/shift-rotation.ts`.
   */
  scheduledDay(
    employee: Pick<Employee, 'id' | 'shiftId'>,
    date: string,
    context: ScheduleContext = this.scheduleContext(),
  ): ScheduledDay {
    const timeline = this.rowsByEmployee().get(employee.id) ?? [];
    return resolveScheduledDay(timeline, employee.shiftId ?? null, date, context);
  }

  /**
   * Marks every pending row due on `today` (or earlier) as applied and returns the moves, which the
   * employee service then copies to the employees (earliest first: with several due at once, the
   * latest start date wins). Like the API's job, a move applies even when the
   * shift became inactive after it was scheduled; the due move of an employee who has left
   * (Resigned or Terminated) is deleted instead, and their shift stays as it is.
   */
  takeDue(today: string): { employeeId: number; shiftId: number | null }[] {
    const due = this.rows()
      .filter((r) => r.appliedOn === null && r.effectiveFrom <= today)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    if (due.length === 0) return [];
    const employees = this.employees();
    const hasLeft = (employeeId: number) => {
      const employee = employees.findById(employeeId);
      return !!employee && EXITED.has(employee.employmentStatus);
    };
    const dropped = new Set(due.filter((r) => hasLeft(r.employeeId)).map((r) => r.id));
    const applied = due.filter((r) => !dropped.has(r.id));
    const appliedIds = new Set(applied.map((r) => r.id));
    this.rows.update((rows) =>
      rows
        .filter((r) => !dropped.has(r.id))
        .map((r) => (appliedIds.has(r.id) ? { ...r, appliedOn: today } : r)),
    );
    // D3: a rotation sets the pattern's first working shift (a removed shift sets none).
    return applied.map((r) => ({
      employeeId: r.employeeId,
      shiftId: this.employeeShift(targetOf(r)),
    }));
  }

  /**
   * The first row of a new employee: their shift from the joining date (today at the latest). An
   * employee created without a shift gets no row, so Since stays empty, as in the API.
   */
  recordCreate(employee: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>, today: string): void {
    if (employee.shiftId === null) return;
    const from = startOf(employee, today);
    this.rows.update((rows) => upsertApplied(rows, employee.id, FIXED(employee.shiftId), from));
  }

  /**
   * Records a shift change made today some other way (employee form, Excel import): writes today's
   * row and keeps the pending moves. `before` is the employee as it was before the change.
   */
  recordChange(
    before: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>,
    shiftId: number | null,
    today: string,
  ): void {
    this.rows.update((rows) => applyToday(rows, before, FIXED(shiftId), today));
  }

  /** Deletes the employee's pending moves (the employee left: they keep their current shift). */
  cancelPending(employeeId: number): void {
    this.rows.update((rows) =>
      rows.filter((r) => !(r.employeeId === employeeId && r.appliedOn === null)),
    );
  }

  /** Assignment rows that name the shift (blocks deleting it, like the API's foreign key). */
  countForShift(shiftId: number): number {
    return this.rows().filter((r) => r.shiftId === shiftId).length;
  }

  /** Assignment rows that name the pattern (it is in use: steps fixed, delete refused). */
  countForPattern(patternId: number): number {
    return this.rows().filter((r) => (r.rotationPatternId ?? null) === patternId).length;
  }

  removeForEmployee(employeeId: number): void {
    this.rows.update((rows) => rows.filter((r) => r.employeeId !== employeeId));
  }

  /** Captures the rows; the returned function restores them (all-or-nothing imports). */
  snapshot(): () => void {
    const saved = structuredClone(this.rows());
    return () => this.rows.set(structuredClone(saved));
  }

  // ---- Rules --------------------------------------------------------------------------------

  /** Same field messages as the API. Returns the employees, in request order. */
  private validate(request: ShiftAssignmentRequest, ids: number[], today: string): Employee[] {
    const errors: Record<string, string> = {};
    const employees = this.employees();
    const found: Employee[] = [];

    if (ids.length === 0) {
      errors['employeeIds'] = 'Choose at least one employee.';
    } else if (ids.length > MAX_SHIFT_ASSIGNMENT_EMPLOYEES) {
      errors['employeeIds'] =
        `Choose at most ${MAX_SHIFT_ASSIGNMENT_EMPLOYEES} employees at a time.`;
    } else {
      let missing = 0;
      const left: string[] = [];
      for (const id of ids) {
        const employee = employees.findById(id);
        if (!employee) missing++;
        else if (EXITED.has(employee.employmentStatus)) left.push(employee.employeeCode);
        else found.push(employee);
      }
      if (missing > 0) {
        errors['employeeIds'] =
          `${missing} of the selected employees ${missing === 1 ? 'was' : 'were'} not found.`;
      } else if (left.length > 0) {
        errors['employeeIds'] = `${left.join(', ')} ${left.length === 1 ? 'has' : 'have'} left.`;
      }
    }

    const hasShift = request.shiftId != null;
    const hasPattern = request.rotationPatternId != null;
    if (hasShift === hasPattern) {
      errors['shiftId'] = 'Choose a shift or a rotation.';
    } else if (hasShift) {
      const shift = this.shifts().findById(request.shiftId!);
      if (!shift || shift.status !== 'Active') {
        errors['shiftId'] = 'Choose an active shift.';
      }
    } else {
      const pattern = this.patterns().findById(request.rotationPatternId!);
      if (!pattern || pattern.status !== 'Active') {
        errors['rotationPatternId'] = 'Choose an active rotation.';
      }
    }

    const dateError = shiftStartError(request.effectiveFrom, today);
    if (dateError) {
      errors['effectiveFrom'] = dateError;
    }
    if (request.rotationAnchorDate && !hasPattern) {
      errors['rotationAnchorDate'] = 'Only a rotation has a cycle start.';
    } else if (hasPattern) {
      const anchorError = rotationAnchorError(request.rotationAnchorDate, request.effectiveFrom);
      if (anchorError) errors['rotationAnchorDate'] = anchorError;
    }

    const messages = Object.values(errors);
    if (messages.length > 0) {
      throw mockError('Validation', messages[0], errors);
    }
    return found;
  }

  /** Applies one employee's change and returns its outcome. */
  private change(
    employee: Employee,
    target: ShiftAssignmentTarget,
    from: string,
    today: string,
  ): ShiftAssignmentOutcome {
    const state: EmployeeShiftState = {
      ...this.timelineOf(employee),
      shiftId: employee.shiftId,
    };
    if (isUnchangedShiftAssignment(state, target, from)) return 'Skipped';

    // Only a move that starts on the same date is replaced; on the target already, that is the whole
    // change.
    this.rows.update((rows) =>
      rows.filter(
        (r) => !(r.employeeId === employee.id && r.appliedOn === null && r.effectiveFrom === from),
      ),
    );
    if (cancelsScheduledMove(state, target, from)) return 'Assigned';

    if (from === today) {
      this.rows.update((rows) => applyToday(rows, employee, target, today));
      this.employees().setShift(employee.id, this.employeeShift(target));
      return 'Assigned';
    }
    // A first move keeps the days before it once it applies.
    this.rows.update((all) => withBaseline(all, employee, from, today));
    this.rows.update((rows) => [
      ...rows,
      {
        id: nextId(rows),
        employeeId: employee.id,
        ...target,
        effectiveFrom: from,
        appliedOn: null,
      },
    ]);
    return 'Scheduled';
  }

  /** The employee's shift a target sets: the shift, or the pattern's first working shift (D3). */
  private employeeShift(target: ShiftAssignmentTarget): number | null {
    return target.rotationPatternId === null
      ? target.shiftId
      : representativeShiftId(this.patterns().findById(target.rotationPatternId));
  }

  private label(target: ShiftAssignmentTarget): string {
    if (target.rotationPatternId !== null) {
      const pattern = this.patterns().findById(target.rotationPatternId);
      return `Rotation "${pattern?.name ?? target.rotationPatternId}"`;
    }
    const shift = target.shiftId === null ? undefined : this.shifts().findById(target.shiftId);
    return `Shift "${shift?.name ?? target.shiftId}"`;
  }

  /** The latest applied row: the one in force today. */
  private appliedRow(employeeId: number): ShiftAssignmentRow | undefined {
    let applied: ShiftAssignmentRow | undefined;
    for (const row of this.rows()) {
      if (row.employeeId !== employeeId || row.appliedOn === null) continue;
      if (
        !applied ||
        row.effectiveFrom > applied.effectiveFrom ||
        (row.effectiveFrom === applied.effectiveFrom && row.id > applied.id)
      ) {
        applied = row;
      }
    }
    return applied;
  }

  /** The scheduled moves, earliest first. */
  private pendingRows(employeeId: number): ShiftAssignmentRow[] {
    return (this.rowsByEmployee().get(employeeId) ?? [])
      .filter((r) => r.appliedOn === null)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  }
}

/** The day a new employee's first shift starts: the joining date, or today if that is later. */
function startOf(employee: Pick<Employee, 'joiningDate'>, today: string): string {
  return employee.joiningDate && employee.joiningDate < today ? employee.joiningDate : today;
}

/**
 * The baseline of a first move (the API's `Employee.ChangeSchedule` does the same): an employee
 * with a shift but no applied row (sample data) first gets the row the API's backfill would hold,
 * the shift they had from the joining date. Without it the days before the move have no row and
 * fall back to the employee's current shift, which is the NEW shift once the move applies. Nothing
 * when no day before `effectiveFrom` is left to keep. Pending rows do not count.
 */
function withBaseline(
  rows: ShiftAssignmentRow[],
  before: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>,
  effectiveFrom: string,
  today: string,
): ShiftAssignmentRow[] {
  const from = startOf(before, today);
  const hasApplied = rows.some((r) => r.employeeId === before.id && r.appliedOn !== null);
  if (hasApplied || before.shiftId === null || from >= effectiveFrom) return rows;
  return upsertApplied(rows, before.id, FIXED(before.shiftId), from);
}

/**
 * Writes today's applied row for a change made today (pending rows start later and stay).
 *
 *  - A first move keeps the days before it ({@link withBaseline}).
 *  - Changing back to what was in force before today (the same kind, shift, pattern and anchor)
 *    removes today's row, so Since keeps the earlier date; otherwise today's row is added or
 *    rewritten.
 */
function applyToday(
  rows: ShiftAssignmentRow[],
  before: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>,
  target: ShiftAssignmentTarget,
  today: string,
): ShiftAssignmentRow[] {
  const next = withBaseline(rows, before, today, today);
  const own = () => next.filter((r) => r.employeeId === before.id && r.appliedOn !== null);
  const earlier = own()
    .filter((r) => r.effectiveFrom < today)
    .reduce<ShiftAssignmentRow | undefined>(
      (latest, r) => (!latest || r.effectiveFrom > latest.effectiveFrom ? r : latest),
      undefined,
    );
  if (earlier && sameAssignmentTarget(targetOf(earlier), target)) {
    return next.filter(
      (r) => !(r.employeeId === before.id && r.appliedOn !== null && r.effectiveFrom === today),
    );
  }
  return upsertApplied(next, before.id, target, today);
}

/** Adds an applied row for `date`, or rewrites the one already there (one row per day). */
function upsertApplied(
  rows: ShiftAssignmentRow[],
  employeeId: number,
  target: ShiftAssignmentTarget,
  date: string,
): ShiftAssignmentRow[] {
  const existing = rows.find((r) => r.employeeId === employeeId && r.effectiveFrom === date);
  if (existing) {
    return rows.map((r) =>
      r === existing ? { ...r, ...target, appliedOn: r.appliedOn ?? date } : r,
    );
  }
  return [
    ...rows,
    { id: nextId(rows), employeeId, ...target, effectiveFrom: date, appliedOn: date },
  ];
}

function nextId(rows: readonly ShiftAssignmentRow[]): number {
  return rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
}
