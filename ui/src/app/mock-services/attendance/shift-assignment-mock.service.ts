import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import {
  ShiftAssignmentOutcome,
  ShiftAssignmentRequest,
  ShiftAssignmentResult,
} from '../../core/models/attendance.models';
import { Employee } from '../../core/models/employee.models';
import { ShiftAssignmentDataService } from '../../core/services/data/attendance-data.services';
import {
  MAX_SHIFT_ASSIGNMENT_EMPLOYEES,
  isUnchangedShiftAssignment,
  shiftStartError,
} from '../../core/utilities/shift-assignment';
import { todayIso } from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { mockError, mockResponse } from '../mock-response';
import { persistedSignal } from '../persistence';
import { ShiftMockService } from './attendance-mock.services';

/**
 * One step of an employee's shift timeline (mirrors `att.EmployeeShiftAssignment`). `appliedOn` null
 * means scheduled: not yet the employee's current shift. At most one such row per employee.
 */
export interface ShiftAssignmentRow {
  id: number;
  employeeId: number;
  /** Null: the shift was removed from this date. */
  shiftId: number | null;
  effectiveFrom: string;
  appliedOn: string | null;
}

/** What the employee list shows about the timeline. */
export interface ShiftTimeline {
  shiftSince: string | null;
  nextShiftId: number | null;
  nextShiftFrom: string | null;
}

const EXITED = new Set<Employee['employmentStatus']>(['Resigned', 'Terminated']);

/**
 * Effective-dated shift assignment, the same rules as the API:
 *
 *  - all or nothing; 1 to 200 employees, every one existing and not exited; an active shift; a start
 *    date from today up to a year ahead;
 *  - a new assignment always cancels the employee's pending move, and there is at most one;
 *  - today changes the current shift at once (a second change on the same day rewrites today's row,
 *    and changing back to the shift held before today removes it); a later date stores a pending row;
 *  - Skipped when nothing would change: already on the shift with nothing pending, or already
 *    scheduled for the same shift and date. On the shift with a move elsewhere pending: the move is
 *    cancelled and the outcome is Assigned.
 *
 * The API applies due moves with a background job at business midnight. The mock imitates it with
 * {@link takeDue}, which the employee service runs before every read or write. An employee who left
 * keeps the shift they had: their pending move is deleted, on exit and by the job.
 */
@Injectable({ providedIn: 'root' })
export class ShiftAssignmentMockService implements ShiftAssignmentDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly activity = inject(ActivityMockService);
  private readonly injector = inject(Injector);
  /** Resolved lazily: both depend on this service. */
  private readonly employees = () => this.injector.get(EmployeeMockService);
  private readonly shifts = () => this.injector.get(ShiftMockService);

  /** No seed: an employee without rows has been on the current shift since joining. */
  private readonly rows = persistedSignal<ShiftAssignmentRow[]>('shift_assignments', () => []);

  assign(request: ShiftAssignmentRequest): Observable<ShiftAssignmentResult> {
    return mockResponse(() => {
      const employees = this.employees();
      employees.applyDueShifts();
      const today = todayIso();
      const ids = [...new Set(request.employeeIds ?? [])];
      const found = this.validate(request, ids, today);

      const results: ShiftAssignmentResult['employees'] = [];
      const counts: Record<ShiftAssignmentOutcome, number> = {
        Assigned: 0,
        Scheduled: 0,
        Skipped: 0,
      };
      const changed: string[] = [];
      for (const employee of found) {
        const outcome = this.change(employee, request.shiftId, request.effectiveFrom, today);
        results.push({ employeeId: employee.id, outcome });
        counts[outcome]++;
        if (outcome !== 'Skipped') changed.push(employee.employeeCode);
      }

      if (changed.length > 0) {
        const shift = this.shifts().findById(request.shiftId);
        const when = request.effectiveFrom === today ? 'today' : request.effectiveFrom;
        this.activity.record(
          'attendance',
          `Shift "${shift?.name ?? request.shiftId}" from ${when}: ${changed.join(', ')}`,
        );
      }
      return {
        shiftId: request.shiftId,
        effectiveFrom: request.effectiveFrom,
        assigned: counts.Assigned,
        scheduled: counts.Scheduled,
        skipped: counts.Skipped,
        employees: results,
      };
    }, this.latency);
  }

  // ---- For other mock services ------------------------------------------------------------

  /** Since and the pending move of one employee (Since falls back to the joining date). */
  timelineOf(employee: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>): ShiftTimeline {
    let applied: ShiftAssignmentRow | undefined;
    let pending: ShiftAssignmentRow | undefined;
    for (const row of this.rows()) {
      if (row.employeeId !== employee.id) continue;
      if (row.appliedOn === null) pending = row;
      else if (!applied || row.effectiveFrom > applied.effectiveFrom) applied = row;
    }
    return {
      shiftSince:
        applied?.effectiveFrom ?? (employee.shiftId !== null ? employee.joiningDate : null),
      nextShiftId: pending?.shiftId ?? null,
      nextShiftFrom: pending?.effectiveFrom ?? null,
    };
  }

  /**
   * Marks every pending row due on `today` (or earlier) as applied and returns the moves, which the
   * employee service then copies to the employees. Like the API's job, a move applies even when the
   * shift became inactive after it was scheduled; the due move of an employee who has left
   * (Resigned or Terminated) is deleted instead, and their shift stays as it is.
   */
  takeDue(today: string): { employeeId: number; shiftId: number | null }[] {
    const due = this.rows().filter((r) => r.appliedOn === null && r.effectiveFrom <= today);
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
    return applied.map((r) => ({ employeeId: r.employeeId, shiftId: r.shiftId }));
  }

  /**
   * The first row of a new employee: their shift from the joining date (today at the latest). An
   * employee created without a shift gets no row, so Since stays empty, as in the API.
   */
  recordCreate(employee: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>, today: string): void {
    if (employee.shiftId === null) return;
    const from = startOf(employee, today);
    this.rows.update((rows) => upsertApplied(rows, employee.id, employee.shiftId, from));
  }

  /**
   * Records a shift change made today some other way (employee form, Excel import): cancels the
   * pending move and writes today's row. `before` is the employee as it was before the change.
   */
  recordChange(
    before: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>,
    shiftId: number | null,
    today: string,
  ): void {
    this.rows.update((rows) =>
      applyToday(
        rows.filter((r) => !(r.employeeId === before.id && r.appliedOn === null)),
        before,
        shiftId,
        today,
      ),
    );
  }

  /** Deletes the employee's pending move (the employee left: they keep their current shift). */
  cancelPending(employeeId: number): void {
    this.rows.update((rows) =>
      rows.filter((r) => !(r.employeeId === employeeId && r.appliedOn === null)),
    );
  }

  /** Each employee's timeline rows up to `until` (yyyy-MM-dd), oldest first: the work schedule's input. */
  timelinesUntil(until: string): Map<number, ShiftAssignmentRow[]> {
    const byEmployee = new Map<number, ShiftAssignmentRow[]>();
    const rows = this.rows()
      .filter((r) => r.effectiveFrom <= until)
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.id - b.id);
    for (const row of rows) {
      byEmployee.set(row.employeeId, [...(byEmployee.get(row.employeeId) ?? []), row]);
    }
    return byEmployee;
  }

  /** Assignment rows that name the shift (blocks deleting it, like the API's foreign key). */
  countForShift(shiftId: number): number {
    return this.rows().filter((r) => r.shiftId === shiftId).length;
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

    const shift = this.shifts().findById(request.shiftId);
    if (!shift || shift.status !== 'Active') {
      errors['shiftId'] = 'Choose an active shift.';
    }

    const dateError = shiftStartError(request.effectiveFrom, today);
    if (dateError) {
      errors['effectiveFrom'] = dateError;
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
    shiftId: number,
    from: string,
    today: string,
  ): ShiftAssignmentOutcome {
    const pending = this.rows().find((r) => r.employeeId === employee.id && r.appliedOn === null);
    const state = {
      shiftId: employee.shiftId,
      nextShiftId: pending?.shiftId ?? null,
      nextShiftFrom: pending?.effectiveFrom ?? null,
    };
    if (isUnchangedShiftAssignment(state, shiftId, from)) return 'Skipped';

    // Any other assignment replaces the pending move; on the shift already, that is the whole change.
    this.rows.update((rows) => rows.filter((r) => r !== pending));
    if (employee.shiftId === shiftId) return 'Assigned';

    if (from === today) {
      this.rows.update((rows) => applyToday(rows, employee, shiftId, today));
      this.employees().setShift(employee.id, shiftId);
      return 'Assigned';
    }
    this.rows.update((rows) => [
      ...rows,
      { id: nextId(rows), employeeId: employee.id, shiftId, effectiveFrom: from, appliedOn: null },
    ]);
    return 'Scheduled';
  }
}

/** The day a new employee's first shift starts: the joining date, or today if that is later. */
function startOf(employee: Pick<Employee, 'joiningDate'>, today: string): string {
  return employee.joiningDate && employee.joiningDate < today ? employee.joiningDate : today;
}

/**
 * Writes today's applied row for a shift change made today (pending rows already removed).
 *
 *  - An employee without rows (sample data) first gets the row the API's backfill would hold: the
 *    shift they had, from the joining date.
 *  - Changing back to the shift held before today removes today's row, so Since keeps the earlier
 *    date; otherwise today's row is added or rewritten.
 */
function applyToday(
  rows: ShiftAssignmentRow[],
  before: Pick<Employee, 'id' | 'shiftId' | 'joiningDate'>,
  shiftId: number | null,
  today: string,
): ShiftAssignmentRow[] {
  let next = rows;
  const own = () => next.filter((r) => r.employeeId === before.id && r.appliedOn !== null);
  const from = startOf(before, today);
  if (own().length === 0 && before.shiftId !== null && from < today) {
    next = upsertApplied(next, before.id, before.shiftId, from);
  }
  const earlier = own()
    .filter((r) => r.effectiveFrom < today)
    .reduce<ShiftAssignmentRow | undefined>(
      (latest, r) => (!latest || r.effectiveFrom > latest.effectiveFrom ? r : latest),
      undefined,
    );
  if (earlier && earlier.shiftId === shiftId) {
    return next.filter(
      (r) => !(r.employeeId === before.id && r.appliedOn !== null && r.effectiveFrom === today),
    );
  }
  return upsertApplied(next, before.id, shiftId, today);
}

/** Adds an applied row for `date`, or rewrites the one already there (one row per day). */
function upsertApplied(
  rows: ShiftAssignmentRow[],
  employeeId: number,
  shiftId: number | null,
  date: string,
): ShiftAssignmentRow[] {
  const existing = rows.find((r) => r.employeeId === employeeId && r.effectiveFrom === date);
  if (existing) {
    return rows.map((r) =>
      r === existing ? { ...r, shiftId, appliedOn: r.appliedOn ?? date } : r,
    );
  }
  return [...rows, { id: nextId(rows), employeeId, shiftId, effectiveFrom: date, appliedOn: date }];
}

function nextId(rows: readonly ShiftAssignmentRow[]): number {
  return rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
}
