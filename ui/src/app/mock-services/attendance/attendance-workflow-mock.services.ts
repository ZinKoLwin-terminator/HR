import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ApprovalStatus,
  AttendanceAdjustment,
  OvertimeRecord,
} from '../../core/models/attendance.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  AttendanceAdjustmentDataService,
  OvertimeDataService,
} from '../../core/services/data/attendance-data.services';
import { OvertimeLimits } from '../../core/models/overtime-policy.models';
import { deriveAttendance, minutesBetween } from '../../core/utilities/attendance-calc';
import { minuteRange, overtimeRangeText } from '../../core/utilities/overtime-calc';
import { MOCK_ATTENDANCE_ADJUSTMENTS } from '../../mock-data/attendance/adjustments.mock';
import { MOCK_OVERTIME_RECORDS } from '../../mock-data/attendance/overtime.mock';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { OvertimeContextMockService } from '../payroll/overtime-policy-mock.service';
import { persistedSignal } from '../persistence';
import { AttendanceRecordMockService, ShiftMockService } from './attendance-mock.services';

type Decision = Exclude<ApprovalStatus, 'Pending'>;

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
      this.applyToRecord(adjustment);
    }
  }

  protected override describe(entity: AttendanceAdjustment): string {
    return `ADJ-${String(entity.id).padStart(4, '0')}`;
  }

  protected override prepare(candidate: AttendanceAdjustment, isNew: boolean): void {
    const record = this.attendance
      .records()
      .find((r) => r.employeeId === candidate.employeeId && r.date === candidate.date);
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
    if (candidate.date > todayIso()) {
      this.validationError('The date cannot be in the future.', {
        date: 'Choose today or an earlier date.',
      });
    }
    if (candidate.recordId === null) {
      this.validationError('There is no attendance record for this employee on that date.', {
        date: 'No attendance record exists for this date.',
      });
    }
    if (!candidate.requestedCheckIn && !candidate.requestedCheckOut && !candidate.requestedStatus) {
      this.validationError('Request at least one change: a time or a status.', {
        requestedCheckIn: 'Enter a time or choose a status.',
      });
    }
    const record = this.attendance.findById(candidate.recordId ?? -1);
    const shift = this.shifts.findById(record?.shiftId ?? -1);
    const checkIn = candidate.requestedCheckIn ?? candidate.currentCheckIn;
    const checkOut = candidate.requestedCheckOut ?? candidate.currentCheckOut;
    if (checkIn && checkOut && !shift?.isNightShift && checkOut <= checkIn) {
      this.validationError('The check-out time must be after the check-in time.', {
        requestedCheckOut: 'Must be after the check-in time.',
      });
    }
    const duplicate = this.store().some(
      (a) =>
        a.id !== candidate.id &&
        a.status === 'Pending' &&
        a.employeeId === candidate.employeeId &&
        a.date === candidate.date,
    );
    if (duplicate) {
      this.validationError('A pending request already exists for this employee and date.', {
        date: 'A pending request already exists for this date.',
      });
    }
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
      const decided: AttendanceAdjustment = {
        ...request,
        status: decision,
        decidedBy: this.user.current().displayName,
        decidedOn: todayIso(),
        remarks: remarks.trim() || `${decision}.`,
      };
      this.store.update((items) => items.map((a) => (a.id === id ? decided : a)));
      if (decision === 'Approved') {
        this.applyToRecord(decided);
      }
      this.activity.record(
        'attendance',
        `${this.describe(decided)} ${decision.toLowerCase()} for ${decided.date}`,
      );
      return decided;
    });
  }

  /** Applies the requested times / status to the attendance record using the shared rules. */
  private applyToRecord(adjustment: AttendanceAdjustment): void {
    const record = this.attendance.findById(adjustment.recordId ?? -1);
    if (!record) {
      return;
    }
    const shift = this.shifts.findById(record.shiftId ?? -1) ?? this.shifts.records()[0];
    const checkIn = adjustment.requestedCheckIn ?? record.checkIn;
    const checkOut = adjustment.requestedCheckOut ?? record.checkOut;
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
      source: 'Manual',
      remarks: `Adjusted (${this.describe(adjustment)})`,
    });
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
