import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AdjustmentBulkRequest,
  AdjustmentBulkResult,
  ATTENDANCE_STATUSES,
  ApprovalStatus,
  AttendanceAdjustment,
  AttendanceRecord,
  OvertimeRecord,
  Shift,
} from '../../core/models/attendance.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  AttendanceAdjustmentDataService,
  OvertimeDataService,
} from '../../core/services/data/attendance-data.services';
import { OvertimeLimits } from '../../core/models/overtime-policy.models';
import {
  ADJUSTMENT_REASON_MAX_LENGTH,
  MAX_BULK_ADJUSTMENT_EMPLOYEES,
  employedOn,
  missingTimes,
} from '../../core/utilities/attendance-adjustment';
import { deriveAttendance, minutesBetween } from '../../core/utilities/attendance-calc';
import { minuteRange, overtimeRangeText } from '../../core/utilities/overtime-calc';
import { MOCK_ATTENDANCE_ADJUSTMENTS } from '../../mock-data/attendance/adjustments.mock';
import { MOCK_OVERTIME_RECORDS } from '../../mock-data/attendance/overtime.mock';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { mockError } from '../mock-response';
import { OvertimeContextMockService } from '../payroll/overtime-policy-mock.service';
import { persistedSignal } from '../persistence';
import { AttendanceRecordMockService, ShiftMockService } from './attendance-mock.services';

type Decision = Exclude<ApprovalStatus, 'Pending'>;

const MISSING_DAY_TIMES =
  'A day without an attendance record needs both a check-in and a check-out time.';
const MISSING_CHECK_IN_TODAY = 'Today has no attendance record yet: enter the check-in time.';

/** "HH:mm" or null (seconds dropped, blank = not set), like the API's request binding. */
const timeOf = (value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text === '' ? null : text.slice(0, 5);
};

/**
 * Collects field errors like the API's `Violations`: every problem is reported at once, and the
 * message is the summary of the only violation, or a generic one when there are several.
 */
class Violations {
  readonly fields: Record<string, string> = {};
  private summary = '';
  private count = 0;

  add(field: string, message: string, summary = message): void {
    this.fields[field] ??= message;
    this.summary = summary;
    this.count++;
  }

  /** `message` replaces the summary (e.g. the main problem of a missing day). */
  throwIfAny(message?: string): void {
    if (this.count > 0) {
      throw mockError(
        'Validation',
        message ?? (this.count === 1 ? this.summary : 'One or more validation errors occurred.'),
        this.fields,
      );
    }
  }
}

/**
 * Adjustment requests, with the same rules and messages as the API:
 *
 * - A request corrects the employee's record of the date. A day without a record can be requested
 *   too, with both times (today: the check-in, the check-out may follow by punch): approving
 *   creates the record (not on approved full-day leave).
 * - The date is today or earlier, within the employment period; one Pending request per employee
 *   and date; the check-out is after the check-in unless the shift is a night shift.
 * - `createMany` (attendance:Approve) makes Pending requests for many employees on one date,
 *   filling missing times only; employees it cannot help are skipped with the reason.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceAdjustmentMockService
  extends InMemoryCrudService<AttendanceAdjustment>
  implements AttendanceAdjustmentDataService
{
  private readonly attendance = inject(AttendanceRecordMockService);
  private readonly shifts = inject(ShiftMockService);
  private readonly employees = inject(EmployeeMockService);
  private readonly overtimeContext = inject(OvertimeContextMockService);
  private readonly user = inject(CurrentUserService);

  protected readonly entityLabel = 'Adjustment request';
  protected readonly activityCategory = 'attendance';
  protected override readonly searchFields = ['reason'] as const;

  constructor() {
    super(MOCK_ATTENDANCE_ADJUSTMENTS, 'attendance_adjustments');
    // Seeded approvals are already reflected in the attendance records.
    for (const adjustment of this.store().filter((a) => a.status === 'Approved')) {
      const record = this.attendance.findById(adjustment.recordId ?? -1);
      if (record) this.applyToRecord(adjustment, record);
    }
  }

  protected override describe(entity: AttendanceAdjustment): string {
    return `ADJ-${String(entity.id).padStart(4, '0')}`;
  }

  protected override prepare(candidate: AttendanceAdjustment, isNew: boolean): void {
    const record = this.attendance.recordOn(candidate.employeeId, candidate.date);
    candidate.recordId = record?.id ?? null;
    candidate.currentCheckIn = record?.checkIn ?? null;
    candidate.currentCheckOut = record?.checkOut ?? null;
    if (isNew) {
      candidate.status = 'Pending';
      candidate.requestedOn = todayIso();
      candidate.decidedBy = null;
      candidate.decidedOn = null;
      candidate.remarks = '';
    } else {
      // The form sends placeholders for server-owned fields; keep what was stored.
      candidate.requestedOn = this.findById(candidate.id)?.requestedOn ?? candidate.requestedOn;
    }
    candidate.requestedCheckIn ||= null;
    candidate.requestedCheckOut ||= null;
  }

  protected override validate(candidate: AttendanceAdjustment, isNew: boolean): void {
    if (!isNew && this.findById(candidate.id)?.status !== 'Pending') {
      this.conflictError('Only pending requests can be changed.');
    }
    // Same order as the API: employee, date, employment, leave on a missing day, the request's own
    // rules, then the pending duplicate.
    const employee = this.employees.findById(candidate.employeeId);
    if (!employee) {
      this.validationError('The selected employee does not exist.', {
        employeeId: 'Choose an employee.',
      });
    }
    if (!candidate.date) {
      this.validationError('Date is required.', { date: 'Date is required.' });
    }
    if (candidate.date > todayIso()) {
      this.validationError('The date cannot be in the future.', {
        date: 'Choose today or an earlier date.',
      });
    }
    if (!employedOn(employee, candidate.date)) {
      this.validationError('The employee was not employed on this date.', {
        date: 'Choose a date within the employment period.',
      });
    }
    const hasRecord = candidate.recordId !== null;
    if (!hasRecord && this.attendance.onFullDayLeave(candidate.employeeId, candidate.date)) {
      this.validationError('The employee is on approved leave on this date.', {
        date: 'This date is approved leave.',
      });
    }
    this.checkRequest(candidate, hasRecord);
    if (this.hasPending(candidate.employeeId, candidate.date, candidate.id)) {
      this.validationError('A pending request already exists for this employee and date.', {
        date: 'A pending request already exists for this date.',
      });
    }
  }

  /**
   * The request's own rules, all reported at once like the API's domain check: a reason; something
   * requested (a day without a record: both times, today only the check-in); a check-out after the
   * check-in unless the shift is a night shift. A missing time on a day without a record is the main
   * problem: its message is used whatever else fails.
   */
  private checkRequest(candidate: AttendanceAdjustment, hasRecord: boolean): void {
    const violations = new Violations();
    if (!candidate.reason?.trim()) violations.add('reason', 'Reason is required.');
    const openDay = candidate.date === todayIso();
    const missingTime =
      !hasRecord && (!candidate.requestedCheckIn || (!openDay && !candidate.requestedCheckOut));
    if (hasRecord) {
      if (
        !candidate.requestedCheckIn &&
        !candidate.requestedCheckOut &&
        !candidate.requestedStatus
      ) {
        violations.add(
          'requestedCheckIn',
          'Enter a time or choose a status.',
          'Request at least one change: a time or a status.',
        );
      }
    } else {
      if (!candidate.requestedCheckIn) {
        violations.add(
          'requestedCheckIn',
          'Enter the check-in time: this date has no attendance record.',
        );
      }
      if (!candidate.requestedCheckOut && !openDay) {
        violations.add(
          'requestedCheckOut',
          'Enter the check-out time: this date has no attendance record.',
        );
      }
    }
    const shift = this.shiftOf(candidate.employeeId, candidate.date, candidate.recordId);
    const checkIn = candidate.requestedCheckIn ?? candidate.currentCheckIn;
    const checkOut = candidate.requestedCheckOut ?? candidate.currentCheckOut;
    if (checkIn && checkOut && !shift?.isNightShift && checkOut <= checkIn) {
      violations.add(
        'requestedCheckOut',
        'Must be after the check-in time.',
        'The check-out time must be after the check-in time.',
      );
    }
    violations.throwIfAny(
      missingTime ? (openDay ? MISSING_CHECK_IN_TODAY : MISSING_DAY_TIMES) : undefined,
    );
  }

  protected override beforeDelete(entity: AttendanceAdjustment): void {
    if (entity.status !== 'Pending') {
      this.conflictError('Only pending requests can be deleted.');
    }
  }

  decide(id: number, decision: Decision, remarks: string): Observable<AttendanceAdjustment> {
    return this.respond(() => {
      const request = this.require(id);
      if (request.status !== 'Pending') {
        this.conflictError(`This request was already ${request.status.toLowerCase()}.`);
      }
      // The record the request was made for, else one made since (e.g. by a punch).
      const record =
        this.attendance.findById(request.recordId ?? -1) ??
        this.attendance.recordOn(request.employeeId, request.date) ??
        null;
      if (decision === 'Approved' && !record) {
        if (!request.requestedCheckIn) {
          this.conflictError('The attendance record of this request no longer exists.');
        }
        const employee = this.employees.findById(request.employeeId);
        if (!employee || !employedOn(employee, request.date)) {
          this.conflictError('The employee was not employed on this date.');
        }
        if (this.attendance.onFullDayLeave(request.employeeId, request.date)) {
          this.conflictError('The employee is on approved leave on this date.');
        }
      }
      const decided: AttendanceAdjustment = {
        ...request,
        status: decision,
        decidedBy: this.user.current().displayName,
        decidedOn: todayIso(),
        remarks: remarks.trim() || `${decision}.`,
      };
      if (decision === 'Approved') {
        decided.recordId = this.applyToRecord(decided, record);
      }
      this.store.update((items) => items.map((a) => (a.id === id ? decided : a)));
      this.activity.record(
        'attendance',
        `${this.describe(decided)} ${decision.toLowerCase()} for ${decided.date}`,
      );
      return decided;
    });
  }

  createMany(request: AdjustmentBulkRequest): Observable<AdjustmentBulkResult> {
    return this.respond(() => {
      const today = todayIso();
      const ids = [...new Set(request.employeeIds ?? [])].sort((a, b) => a - b);
      const date = request.date ?? '';
      const checkIn = timeOf(request.requestedCheckIn);
      const checkOut = timeOf(request.requestedCheckOut);
      const reason = (request.reason ?? '').trim();

      // Whole-request rules, in the API's two steps: nothing is saved when one fails.
      // 1. The shape of the request.
      const shape = new Violations();
      const given = request.employeeIds ?? [];
      if (given.length === 0) {
        shape.add('employeeIds', 'Choose at least one employee.');
      } else if (given.length > MAX_BULK_ADJUSTMENT_EMPLOYEES) {
        shape.add(
          'employeeIds',
          `Choose at most ${MAX_BULK_ADJUSTMENT_EMPLOYEES} employees at a time.`,
        );
      } else if (given.some((id) => !(id > 0))) {
        shape.add('employeeIds', 'Every employee id must be a positive number.');
      }
      if (!date) shape.add('date', 'Date is required.');
      if (!checkIn) shape.add('requestedCheckIn', 'Enter the check-in time.');
      if (checkOut && checkIn === checkOut) {
        shape.add('requestedCheckOut', 'Must be different from the check-in time.');
      }
      if (request.requestedStatus && !ATTENDANCE_STATUSES.includes(request.requestedStatus)) {
        const all = ATTENDANCE_STATUSES;
        shape.add(
          'requestedStatus',
          `Requested status must be ${all.slice(0, -1).join(', ')} or ${all[all.length - 1]}.`,
        );
      }
      if (!reason) {
        shape.add('reason', 'Reason is required.');
      } else if (reason.length > ADJUSTMENT_REASON_MAX_LENGTH) {
        shape.add('reason', `Reason must be at most ${ADJUSTMENT_REASON_MAX_LENGTH} characters.`);
      }
      shape.throwIfAny();
      // 2. The employees exist, the date is not in the future, and only today may leave the
      // check-out out.
      const found = new Violations();
      const missing = ids.filter((id) => !this.employees.findById(id)).length;
      if (missing > 0) {
        found.add(
          'employeeIds',
          `${missing} of the selected employees ${missing === 1 ? 'was' : 'were'} not found.`,
        );
      }
      if (date > today) {
        found.add('date', 'Choose today or an earlier date.', 'The date cannot be in the future.');
      }
      if (!checkOut && date < today) {
        found.add(
          'requestedCheckOut',
          'Enter the check-out time.',
          'The check-out time can be left empty only for today.',
        );
      }
      found.throwIfAny();

      // Each employee: a Pending request with the missing times, or skipped with the reason.
      const employees: AdjustmentBulkResult['employees'] = [];
      for (const employeeId of ids) {
        const skip = (message: string) =>
          employees.push({ employeeId, outcome: 'Skipped', adjustmentId: null, message });
        const employee = this.employees.findById(employeeId)!;
        const record = this.attendance.recordOn(employeeId, date);
        if (!employedOn(employee, date)) {
          skip('Not employed on this date.');
          continue;
        }
        if (this.attendance.onFullDayLeave(employeeId, date)) {
          skip('On approved leave on this date.');
          continue;
        }
        if (this.hasPending(employeeId, date)) {
          skip('A pending request already exists for this date.');
          continue;
        }
        if (record?.checkIn && record.checkOut) {
          skip('Already has a check-in and a check-out on this date.');
          continue;
        }
        // Without a check-out time only a missing check-in can be filled.
        if (!checkOut && record?.checkIn) {
          skip('Already has a check-in on this date.');
          continue;
        }
        const times = missingTimes(record, checkIn!, checkOut);
        const finalIn = times.requestedCheckIn ?? record?.checkIn ?? null;
        const finalOut = times.requestedCheckOut ?? record?.checkOut ?? null;
        const shift = this.shiftOf(employeeId, date, record?.id ?? null);
        if (finalIn && finalOut && !shift?.isNightShift && finalOut <= finalIn) {
          skip("Check-out must be after check-in for this employee's shift.");
          continue;
        }
        const adjustment: AttendanceAdjustment = {
          id: this.nextId(),
          employeeId,
          date,
          recordId: null,
          currentCheckIn: null,
          currentCheckOut: null,
          ...times,
          requestedStatus: request.requestedStatus || null,
          reason,
          status: 'Pending',
          requestedOn: today,
          decidedBy: null,
          decidedOn: null,
          remarks: '',
        };
        this.prepare(adjustment, true);
        this.store.update((items) => [...items, adjustment]);
        employees.push({
          employeeId,
          outcome: 'Created',
          adjustmentId: adjustment.id,
          message: null,
        });
      }
      const created = employees.filter((e) => e.outcome === 'Created').length;
      if (created > 0) {
        this.activity.record(
          'attendance',
          `${created} adjustment request${created === 1 ? '' : 's'} filed for ${date}`,
        );
      }
      return { date, created, skipped: employees.length - created, employees };
    });
  }

  private hasPending(employeeId: number, date: string, exceptId?: number): boolean {
    return this.store().some(
      (a) =>
        a.id !== exceptId &&
        a.status === 'Pending' &&
        a.employeeId === employeeId &&
        a.date === date,
    );
  }

  /**
   * The shift of the record, else the shift a punch would open the day with: the scheduled shift
   * of the date (fixed or a rotation step), else (a rotation's days off) the employee's current one,
   * as the API does.
   */
  private shiftOf(employeeId: number, date: string, recordId: number | null): Shift | null {
    const record = this.attendance.findById(recordId ?? -1);
    if (record) return this.shifts.findById(record.shiftId ?? -1) ?? null;
    const employee = this.employees.findById(employeeId);
    if (!employee) return null;
    return (
      this.overtimeContext.shiftOn(employee, date) ??
      this.shifts.findById(employee.shiftId ?? -1) ??
      null
    );
  }

  /**
   * Applies the requested times / status to the attendance record using the shared rules. Without
   * a record (a missing day) it creates one first. Returns the record's id.
   *
   * Like the API, a punch wins over a time that was missing when the request was filed: a requested
   * time is dropped when the snapshot had none and the record has one now. A time the record
   * already had at filing is a correction and still applies. When nothing is left to apply and no
   * status was requested, the record is left exactly as it is (sources and remarks too). A time
   * the adjustment sets becomes Manual; a time it keeps keeps its source.
   */
  private applyToRecord(
    adjustment: AttendanceAdjustment,
    existing: AttendanceRecord | null,
  ): number {
    const punched = (snapshot: string | null, now: string | null | undefined) => !snapshot && !!now;
    const wantIn = punched(adjustment.currentCheckIn, existing?.checkIn)
      ? null
      : adjustment.requestedCheckIn;
    const wantOut = punched(adjustment.currentCheckOut, existing?.checkOut)
      ? null
      : adjustment.requestedCheckOut;
    if (existing && !wantIn && !wantOut && !adjustment.requestedStatus) return existing.id;
    const record =
      existing ??
      this.attendance.addRecord({
        employeeId: adjustment.employeeId,
        date: adjustment.date,
        shiftId: this.shiftOf(adjustment.employeeId, adjustment.date, null)?.id ?? null,
        checkIn: null,
        checkOut: null,
        workedMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
        status: 'Absent',
        checkInSource: null,
        checkOutSource: null,
        isAdjusted: false,
        remarks: '',
      });
    const shift = this.shifts.findById(record.shiftId ?? -1) ?? this.shifts.records()[0];
    const checkIn = wantIn ?? record.checkIn;
    const checkOut = wantOut ?? record.checkOut;
    const employee = this.employees.findById(adjustment.employeeId);
    const derived = deriveAttendance(
      shift,
      checkIn,
      checkOut,
      adjustment.requestedStatus,
      this.attendance.leaveHalfOn(record.employeeId, record.date),
      (employee && this.overtimeContext.policyOn(employee, adjustment.date))?.punchThresholdMinutes,
    );
    // Same rule as a punch: a day off worked is Present, and never late or early.
    const dayOff =
      record.status === 'Weekend' || record.status === 'Holiday'
        ? record.status
        : this.attendance.dayOffOf(record);
    if (dayOff) {
      derived.lateMinutes = 0;
      derived.earlyLeaveMinutes = 0;
      derived.status = adjustment.requestedStatus ?? (checkIn ? 'Present' : dayOff);
    }
    this.attendance.patchRecord(record.id, {
      ...derived,
      checkIn,
      checkOut,
      ...(wantIn ? { checkInSource: 'Manual' as const } : {}),
      ...(wantOut ? { checkOutSource: 'Manual' as const } : {}),
      isAdjusted: true,
      remarks: `Adjusted (${this.describe(adjustment)})`,
    });
    return record.id;
  }
}

@Injectable({ providedIn: 'root' })
export class OvertimeMockService
  extends InMemoryCrudService<OvertimeRecord>
  implements OvertimeDataService
{
  private readonly user = inject(CurrentUserService);
  private readonly employees = inject(EmployeeMockService);
  private readonly overtimeContext = inject(OvertimeContextMockService);
  /** ISO time (UTC) of each decision of this session, to tell late approvals from earlier ones. */
  private readonly decisions = persistedSignal<Record<number, string>>(
    'overtime_decisions',
    () => ({}),
  );

  protected readonly entityLabel = 'Overtime entry';
  protected readonly activityCategory = 'attendance';
  protected override readonly searchFields = ['reason'] as const;

  constructor() {
    super(MOCK_OVERTIME_RECORDS, 'overtime_records');
  }

  /** `dateFrom` / `dateTo` are a range, as in the API; the other filters are exact. */
  protected override matchesFilters(
    item: OvertimeRecord,
    { dateFrom, dateTo, ...exact }: Record<string, unknown>,
  ): boolean {
    return (
      (!dateFrom || item.date >= String(dateFrom)) &&
      (!dateTo || item.date <= String(dateTo)) &&
      super.matchesFilters(item, exact)
    );
  }

  protected override describe(entity: OvertimeRecord): string {
    return `OT-${String(entity.id).padStart(4, '0')}`;
  }

  protected override prepare(candidate: OvertimeRecord, isNew: boolean): void {
    candidate.minutes =
      candidate.startTime && candidate.endTime
        ? minutesBetween(candidate.startTime, candidate.endTime)
        : 0;
    if (isNew) {
      candidate.status = 'Pending';
      candidate.requestedOn = todayIso();
      candidate.decidedBy = null;
      candidate.decidedOn = null;
      candidate.remarks = '';
    } else {
      candidate.requestedOn = this.findById(candidate.id)?.requestedOn ?? candidate.requestedOn;
    }
  }

  protected override validate(candidate: OvertimeRecord, isNew: boolean): void {
    if (!isNew && this.findById(candidate.id)?.status !== 'Pending') {
      this.conflictError('Only pending entries can be changed.');
    }
    if (candidate.date > todayIso()) {
      this.validationError('The date cannot be in the future.', {
        date: 'Choose today or an earlier date.',
      });
    }
    const { minMinutes, maxMinutes } = this.overtimeContext.limits(
      candidate.employeeId,
      candidate.date,
    );
    if (candidate.minutes < minMinutes || candidate.minutes > maxMinutes) {
      const range = overtimeRangeText(minMinutes, maxMinutes);
      this.validationError(`Overtime must be between ${range}.`, {
        endTime: `Duration must be between ${range}.`,
      });
    }
    this.refuseShiftOverlap(candidate);
    const duplicate = this.store().some(
      (o) =>
        o.id !== candidate.id && o.employeeId === candidate.employeeId && o.date === candidate.date,
    );
    if (duplicate) {
      this.validationError('Overtime is already recorded for this employee on that date.', {
        date: 'Already recorded for this date.',
      });
    }
  }

  /** Overtime cannot overlap a shift the employee works (the day before, the date and the day after). */
  private refuseShiftOverlap(candidate: OvertimeRecord): void {
    const employee = this.employees.findById(candidate.employeeId);
    if (!employee) return;
    const overtime = minuteRange(candidate.startTime, candidate.endTime);
    for (const offset of [-1, 0, 1]) {
      const date = addDays(candidate.date, offset);
      const shift = this.overtimeContext.shiftOn(employee, date);
      if (!shift || this.overtimeContext.dayOf(employee, date).dayType !== 'Normal') continue;
      const work = minuteRange(shift.startTime, shift.endTime);
      const start = work.start + offset * 1440;
      const end = work.end + offset * 1440;
      if (overtime.start < end && start < overtime.end) {
        const message = `Overtime cannot overlap the shift (${shift.startTime} to ${shift.endTime}).`;
        this.validationError(message, { startTime: message });
      }
    }
  }

  limits(employeeId: number, date: string): Observable<OvertimeLimits> {
    return this.respond(() => this.overtimeContext.limits(employeeId, date));
  }

  /** When the entry was decided, or null when it was decided before this was recorded. */
  decidedAt(id: number): string | null {
    return this.decisions()[id] ?? null;
  }

  protected override beforeDelete(entity: OvertimeRecord): void {
    if (entity.status !== 'Pending') {
      this.conflictError('Only pending entries can be deleted.');
    }
  }

  decide(id: number, decision: Decision, remarks: string): Observable<OvertimeRecord> {
    return this.respond(() => {
      const entry = this.require(id);
      if (entry.status !== 'Pending') {
        this.conflictError(`This entry was already ${entry.status.toLowerCase()}.`);
      }
      const decided: OvertimeRecord = {
        ...entry,
        status: decision,
        decidedBy: this.user.current().displayName,
        decidedOn: todayIso(),
        remarks: remarks.trim() || `${decision}.`,
      };
      this.store.update((items) => items.map((o) => (o.id === id ? decided : o)));
      this.decisions.update((all) => ({ ...all, [id]: new Date().toISOString() }));
      this.activity.record('attendance', `${this.describe(decided)} ${decision.toLowerCase()}`);
      return decided;
    });
  }
}
