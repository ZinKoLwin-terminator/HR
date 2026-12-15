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
 * Gives employees a shift from a date, all or nothing. The server decides each employee's outcome
 * (Assigned today, Scheduled for later, or Skipped when nothing would change); a validation failure
 * names the field (`employeeIds`, `shiftId` or `effectiveFrom`).
 */
export abstract class ShiftAssignmentDataService {
  abstract assign(request: ShiftAssignmentRequest): Observable<ShiftAssignmentResult>;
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
