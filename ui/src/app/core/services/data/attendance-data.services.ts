import { Observable } from 'rxjs';
import {
  AdjustmentBulkRequest,
  AdjustmentBulkResult,
  ApprovalStatus,
  AttendanceAdjustment,
  AttendanceFilter,
  AttendanceListItem,
  AttendanceOverview,
  AttendanceRecord,
  AttendanceRecordSummary,
  AttendanceSummaryRequest,
  Holiday,
  OvertimeRecord,
  PunchLocation,
  PunchLocationFilter,
  PunchLocationPolicy,
  PunchRequest,
  RotationPattern,
  ScheduleQuery,
  Shift,
  ShiftAssignmentRequest,
  ShiftAssignmentResult,
  ShiftRef,
  WorkSchedule,
} from '../../models/attendance.models';
import { OvertimeLimits } from '../../models/overtime-policy.models';
import { PagedResult, PageRequest } from '../../models/common.models';
import { CrudDataService } from './crud-data.service';

export abstract class ShiftDataService extends CrudDataService<Shift> {}

/**
 * Every shift (inactive ones included) as a name source, for screens outside attendance (the
 * profile's Employment tab). The API serves it to any signed-in user (`GET /api/shifts/lookup`),
 * unlike the full list (attendance:View).
 */
export abstract class ShiftLookupDataService {
  abstract getLookup(): Observable<ShiftRef[]>;
}
/**
 * Rotation patterns: repeating cycles of shifts and days off. Status changes are a status-only
 * update (the API's activate / deactivate commands). The server refuses to change the steps of a
 * pattern in use (409, copy it instead) or to delete one (409, deactivate it instead).
 */
export abstract class RotationPatternDataService extends CrudDataService<RotationPattern> {}

/**
 * Gives employees a shift or a rotation from a date, all or nothing. Several moves may wait: one is
 * replaced only by an assignment from the same date. The server decides each
 * employee's outcome (Assigned today, Scheduled for later, or Skipped when nothing would change); a
 * validation failure names the field (`employeeIds`, `shiftId`, `rotationPatternId`,
 * `rotationAnchorDate` or `effectiveFrom`).
 */
export abstract class ShiftAssignmentDataService {
  abstract assign(request: ShiftAssignmentRequest): Observable<ShiftAssignmentResult>;
  /**
   * Cancels the one scheduled move of the employee that starts on `effectiveFrom` (yyyy-MM-dd).
   * The current shift and the other scheduled moves stay. NotFound when no move starts then.
   */
  abstract cancelScheduled(employeeId: number, effectiveFrom: string): Observable<void>;
}

export abstract class HolidayDataService extends CrudDataService<Holiday> {}

export abstract class AttendanceRecordDataService extends CrudDataService<
  AttendanceRecord,
  AttendanceListItem,
  AttendanceFilter
> {
  /** Records a check-in or check-out and returns the updated day record. */
  abstract punch(request: PunchRequest): Observable<AttendanceRecord>;
  /** Whether the signed-in user's own punches carry a position. */
  abstract punchLocationPolicy(): Observable<PunchLocationPolicy>;
  /** Counts for the cards and status chips; see {@link AttendanceRecordSummary} for the filters used. */
  abstract summarize(request: AttendanceSummaryRequest): Observable<AttendanceRecordSummary>;
}

export abstract class AttendanceAdjustmentDataService extends CrudDataService<AttendanceAdjustment> {
  /**
   * Approving applies the requested times to the attendance record, or creates the record when
   * the day has none.
   */
  abstract decide(
    id: number,
    decision: Exclude<ApprovalStatus, 'Pending'>,
    remarks: string,
  ): Observable<AttendanceAdjustment>;
  /**
   * Pending requests for many employees on one date (attendance:Approve). A validation failure
   * saves nothing; otherwise each employee is Created or Skipped (with the reason).
   */
  abstract createMany(request: AdjustmentBulkRequest): Observable<AdjustmentBulkResult>;
}

export abstract class OvertimeDataService extends CrudDataService<OvertimeRecord> {
  /** Limits of a request of an employee on a date, by the overtime policy of that date. */
  abstract limits(employeeId: number, date: string): Observable<OvertimeLimits>;
  abstract decide(
    id: number,
    decision: Exclude<ApprovalStatus, 'Pending'>,
    remarks: string,
  ): Observable<OvertimeRecord>;
}

/** The location checks of punches, newest first (HR staff only). */
export abstract class PunchLocationDataService {
  abstract query(request: PageRequest<PunchLocationFilter>): Observable<PagedResult<PunchLocation>>;
}

export abstract class AttendanceOverviewDataService {
  abstract getOverview(date: string, branchId: number | null): Observable<AttendanceOverview>;
}

export abstract class WorkScheduleDataService {
  abstract getWeek(query: ScheduleQuery): Observable<WorkSchedule>;
}
