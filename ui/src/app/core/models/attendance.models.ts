import { Entity, RecordStatus } from './common.models';
import { GeofenceMode } from './organization.models';

export type AttendanceStatus =
  'Present' | 'Absent' | 'Late' | 'Half Day' | 'On Leave' | 'Holiday' | 'Weekend';

export const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = [
  'Present',
  'Absent',
  'Late',
  'Half Day',
  'On Leave',
  'Holiday',
  'Weekend',
];

/**
 * How a check-in or a check-out was recorded. Punches are Web or Mobile; Manual is a time an
 * approved adjustment set. Fingerprint, Face and Card are for attendance devices and Import for
 * imported punches: no device or import is connected yet (the demo data has device sources).
 */
export type AttendanceSource =
  'Fingerprint' | 'Face' | 'Card' | 'Mobile' | 'Web' | 'Manual' | 'Import';

export const ATTENDANCE_SOURCES: readonly AttendanceSource[] = [
  'Fingerprint',
  'Face',
  'Card',
  'Mobile',
  'Web',
  'Manual',
  'Import',
];

export interface Shift extends Entity {
  code: string;
  name: string;
  /** HH:mm (24h) */
  startTime: string;
  endTime: string;
  /**
   * HH:mm the second half of the shift starts: who has approved morning leave is due then. Null or
   * left out: the middle of the shift.
   */
  secondHalfStart?: string | null;
  breakMinutes: number;
  graceMinutes: number;
  /** Working weekdays, 0 = Sunday … 6 = Saturday. */
  workDays: number[];
  isNightShift: boolean;
  color: string;
  status: RecordStatus;
}

/** A shift as `GET /api/shifts/lookup` returns it: no break or grace minutes, colour or row version. */
export type ShiftRef = Pick<
  Shift,
  'id' | 'code' | 'name' | 'startTime' | 'endTime' | 'workDays' | 'isNightShift' | 'status'
>;

export interface AttendanceRecord extends Entity {
  employeeId: number;
  /** yyyy-MM-dd */
  date: string;
  shiftId: number | null;
  /** HH:mm or null when not recorded. */
  checkIn: string | null;
  checkOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  status: AttendanceStatus;
  /** How each time was recorded; null while that time is missing. */
  checkInSource: AttendanceSource | null;
  checkOutSource: AttendanceSource | null;
  /**
   * An approved adjustment changed the record: its minutes and status are the adjustment's, and
   * half-day leave approved later does not derive them again.
   */
  isAdjusted: boolean;
  remarks: string;
}

/** Record joined with employee / organization / shift names for list screens. */
export interface AttendanceListItem extends AttendanceRecord {
  employeeCode: string;
  employeeName: string;
  departmentId: number;
  departmentName: string;
  branchId: number;
  branchName: string;
  shiftName: string;
  /** HH:mm of the record's shift, null when the record has no shift. */
  shiftStart: string | null;
  shiftEnd: string | null;
  /** Grace minutes of the record's shift (0 when none): late means after shiftStart + grace. */
  graceMinutes: number;
}

/** Statuses of days nobody was expected to work. */
export const NON_WORKING_STATUSES: readonly AttendanceStatus[] = ['Weekend', 'Holiday'];

export interface AttendanceFilter {
  employeeId: number | null;
  /** The employee's company. */
  companyId?: number | null;
  departmentId: number | null;
  branchId: number | null;
  status: AttendanceStatus | null;
  /** Inclusive yyyy-MM-dd bounds. */
  dateFrom: string | null;
  dateTo: string | null;
  /** Only records with late minutes / early-leave minutes / overtime. */
  lateOnly: boolean | null;
  earlyOnly: boolean | null;
  overtimeOnly: boolean | null;
  /** Only records at least this many minutes late / early (null = no minimum). */
  minLateMinutes?: number | null;
  minEarlyMinutes?: number | null;
  /** Leave out Weekend and Holiday records (days off). */
  workingDaysOnly?: boolean | null;
  /** Only records whose check-in or check-out was made through this source. */
  source?: AttendanceSource | null;
}

/**
 * Counts for the list screens' cards and status chips (`GET /api/attendance-records/summary`).
 * Uses the search and the employee, department, branch, date-range, workingDaysOnly and source filters;
 * it IGNORES status, lateOnly, earlyOnly, overtimeOnly, minLateMinutes and minEarlyMinutes, so
 * each chip / card shows its own total whichever one is selected.
 */
export interface AttendanceRecordSummary {
  /** Records matching the filters. */
  total: number;
  /** One entry per status with at least one record, in ATTENDANCE_STATUSES order. */
  statusCounts: { status: AttendanceStatus; count: number }[];
  /** Records with lateMinutes > 0, and the distinct employees among them. */
  late: number;
  latePeople: number;
  /** Records with earlyLeaveMinutes > 0, and the distinct employees among them. */
  early: number;
  earlyPeople: number;
}

export interface AttendanceSummaryRequest {
  search: string;
  filters: Partial<AttendanceFilter>;
}

export interface Holiday extends Entity {
  date: string;
  name: string;
  type: 'Public' | 'Company';
  /**
   * The company a Company holiday is for; null = every company (always null for a Public
   * holiday). A holiday applies to an employee when this is null or the employee's company.
   */
  companyId: number | null;
}

export type PunchKind = 'in' | 'out';

/** A check-in / check-out request. The client supplies the local date and time. */
export interface PunchRequest {
  employeeId: number;
  date: string;
  time: string;
  kind: PunchKind;
  /** The measured position; sent only where the employee's branch checks locations. */
  location?: PunchPosition | null;
}

export interface PunchPosition {
  latitude: number;
  longitude: number;
  /** Radius of confidence in metres. */
  accuracyMeters: number;
}

/** What the signed-in user's own punches need (decided by the server). */
export interface PunchLocationPolicy {
  mode: GeofenceMode;
  webCheckInAllowed: boolean;
  maxAccuracyMeters?: number;
  /** Where a check-in is accepted, without coordinates. */
  sites?: { name: string; radiusMeters: number }[];
}

export const PUNCH_LOCATION_VERDICTS = [
  'Inside',
  'Outside',
  'No location',
  'Low accuracy',
  'Mock location',
  'Web not allowed',
] as const;
export type PunchLocationVerdict = (typeof PUNCH_LOCATION_VERDICTS)[number];

/** The location check of one punch attempt, accepted or refused. */
export interface PunchLocation extends Entity {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  kind: 'CheckIn' | 'CheckOut';
  channel: 'Web' | 'Mobile';
  attemptedAtUtc: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  /** The closest site; empty without a position. */
  branchName: string;
  distanceMeters: number | null;
  verdict: PunchLocationVerdict;
  accepted: boolean;
}

export interface PunchLocationFilter {
  employeeId: number | null;
  verdict: PunchLocationVerdict | null;
  dateFrom: string | null;
  dateTo: string | null;
}

// ---- Approval workflows -------------------------------------------------------

export type ApprovalStatus = 'Pending' | 'Approved' | 'Rejected';
export const APPROVAL_STATUSES: readonly ApprovalStatus[] = ['Pending', 'Approved', 'Rejected'];

/**
 * A request to correct an attendance record. Approval applies it to the record. A day without a
 * record can be requested too (both times required): approval creates the record.
 */
export interface AttendanceAdjustment extends Entity {
  employeeId: number;
  date: string;
  /** Record being corrected (resolved by the service from employee + date). */
  recordId: number | null;
  currentCheckIn: string | null;
  currentCheckOut: string | null;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  /** Optional explicit status (e.g. Half Day). Otherwise derived from the times. */
  requestedStatus: AttendanceStatus | null;
  reason: string;
  status: ApprovalStatus;
  requestedOn: string;
  decidedBy: string | null;
  decidedOn: string | null;
  remarks: string;
}

/**
 * One adjustment request for many employees on one date (`POST /api/attendance-adjustments/bulk`),
 * for HR and managers with attendance:Approve (managers: their direct reports). It fills missing
 * times only: an employee who already has a check-in keeps it (and the
 * same for the check-out). Requests are created as Pending and need a decision, like a single one.
 */
export interface AdjustmentBulkRequest {
  employeeIds: number[];
  /** yyyy-MM-dd, today or earlier. */
  date: string;
  /** HH:mm. The check-in is required; the check-out too, except for today (null: left out). */
  requestedCheckIn: string;
  requestedCheckOut: string | null;
  /** e.g. 'Half Day'; null derives the status from the times. */
  requestedStatus: AttendanceStatus | null;
  reason: string;
}

/** Created: a Pending request was made. Skipped: nothing was made (see the message). */
export type AdjustmentBulkOutcome = 'Created' | 'Skipped';

export interface AdjustmentBulkResult {
  date: string;
  created: number;
  skipped: number;
  /** One entry per requested employee, by employee id. */
  employees: {
    employeeId: number;
    outcome: AdjustmentBulkOutcome;
    /** The request made; null when skipped. */
    adjustmentId: number | null;
    /** Why the employee was skipped; null when created. */
    message: string | null;
  }[];
}

export interface OvertimeRecord extends Entity {
  employeeId: number;
  date: string;
  startTime: string;
  endTime: string;
  /** Derived from the start and end time. */
  minutes: number;
  reason: string;
  status: ApprovalStatus;
  requestedOn: string;
  decidedBy: string | null;
  decidedOn: string | null;
  remarks: string;
}

// ---- Dashboard & schedule views ------------------------------------------------

export interface AttendanceDaySummary {
  date: string;
  /** Employees expected to work that day. */
  scheduled: number;
  present: number;
  late: number;
  halfDay: number;
  absent: number;
  onLeave: number;
  /** % of scheduled employees who checked in (present + late + half day). */
  attendanceRate: number;
}

export interface DepartmentAttendance {
  departmentId: number;
  department: string;
  present: number;
  late: number;
  halfDay: number;
  absent: number;
  onLeave: number;
  total: number;
}

export interface AttendanceException {
  employeeId: number;
  employeeCode: string;
  name: string;
  department: string;
  /** e.g. "Checked in 09:42 (27 min late)". */
  detail: string;
  /** HH:mm check-in, null when none (absent). */
  checkIn: string | null;
  /** 0 unless late. */
  lateMinutes: number;
  /** HH:mm of the employee's shift that day, null when unknown. */
  shiftStart: string | null;
  shiftEnd: string | null;
}

/** Someone on approved leave, or who worked a half day, on the overview's date. */
export interface AttendanceLeaveEntry {
  employeeId: number;
  employeeCode: string;
  name: string;
  department: string;
  kind: 'Leave' | 'HalfDay';
  /** Leave: the leave type name (e.g. "Annual Leave"). HalfDay: the record's remarks, or "In 09:01 · out 13:21". */
  detail: string;
}

/**
 * One calendar day of the trend. `present` EXCLUDES half days (counted in `halfDay`).
 * `scheduled` = present + late + halfDay + absent + onLeave; 0 on days nobody was scheduled.
 */
export interface AttendanceTrendDay {
  date: string;
  scheduled: number;
  present: number;
  late: number;
  halfDay: number;
  absent: number;
  onLeave: number;
}

export interface AttendanceOverview {
  summary: AttendanceDaySummary;
  byDepartment: DepartmentAttendance[];
  /** Longest delay first, at most 8. */
  late: AttendanceException[];
  /** At most 8, by name. */
  absent: AttendanceException[];
  /** On leave first, then half days; at most 8, by name within each kind. */
  onLeave: AttendanceLeaveEntry[];
  /** Exactly the 14 calendar days ending on the overview's date, oldest first (zeros on days off). */
  trend: AttendanceTrendDay[];
}

/** NoShift: no shift is in force that day (none assigned, or removed). */
export type ScheduleCellKind = 'Shift' | 'Off' | 'Holiday' | 'Leave' | 'NoShift';

export interface ScheduleCell {
  date: string;
  kind: ScheduleCellKind;
  /** Short text, e.g. "09:00–18:00", "Off", "Water Festival", "Annual Leave", "No shift". */
  label: string;
  /** The shift in force that day (an id from {@link WorkSchedule.shifts}); null when there is none. */
  shiftId: number | null;
}

export interface ScheduleRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentId: number;
  department: string;
  branchId: number;
  branch: string;
  /**
   * The distinct shifts the employee works this week, in day order. The shift is looked up day by
   * day (effective-dated assignments), so more than one means a shift change during the week.
   */
  shiftIds: number[];
  cells: ScheduleCell[];
}

/** A shift the week's cells refer to: legend entry and cell colour. */
export interface ScheduleShift {
  id: number;
  code: string;
  name: string;
  /** HH:mm */
  startTime: string;
  endTime: string;
  color: string;
}

export interface ScheduleHoliday {
  date: string;
  name: string;
  type: Holiday['type'];
}

export interface WorkSchedule {
  weekStart: string;
  days: string[];
  rows: ScheduleRow[];
  shifts: ScheduleShift[];
  holidays: ScheduleHoliday[];
}

export interface ScheduleQuery {
  weekStart: string;
  departmentId: number | null;
  branchId: number | null;
  /** Optional; null or left out means every company. */
  companyId?: number | null;
}

// ---- Rotation patterns ---------------------------------------------------------

/** One step of a rotation cycle: a shift (or Off, with `shiftId` null) for a number of days. */
export interface RotationPatternStep {
  /** 1-based position in the cycle (the array order). */
  sequence: number;
  /** Null: days off (attendance shows Weekend). */
  shiftId: number | null;
  /** 1 to 90. */
  days: number;
}

/**
 * A repeating cycle of shifts and days off (`/api/rotation-patterns`). An employee on a rotation
 * works the step the cycle is on that day, counted from the assignment's cycle start (anchor); the
 * shift's own working weekdays are ignored. The steps of a pattern a shift assignment uses cannot
 * change (copy the pattern instead); name, colour and status still can.
 */
export interface RotationPattern extends Entity {
  code: string;
  name: string;
  /** #rrggbb */
  color: string;
  status: RecordStatus;
  steps: RotationPatternStep[];
  /** Sum of the step days (read-only, from the server). */
  cycleDays: number;
  /** A shift assignment row names the pattern (read-only, from the server). */
  inUse: boolean;
}

// ---- Shift assignment ----------------------------------------------------------

/**
 * Gives employees a shift, or a rotation pattern, from a date (`POST
 * /api/employees/shift-assignments`). Exactly one of `shiftId` and `rotationPatternId` is set.
 * Today applies at once; a later date schedules a move that becomes current at the start of that
 * day.
 */
export interface ShiftAssignmentRequest {
  employeeIds: number[];
  /** A fixed shift; null with a rotation. */
  shiftId: number | null;
  /** A rotation pattern; null (or left out) with a fixed shift. */
  rotationPatternId?: number | null;
  /**
   * The day the cycle's first step falls on (yyyy-MM-dd), only with a rotation: on or before
   * `effectiveFrom` and at most 366 days earlier. Null or left out: `effectiveFrom`.
   */
  rotationAnchorDate?: string | null;
  /** yyyy-MM-dd, from today up to a year ahead (the server's business date decides "today"). */
  effectiveFrom: string;
}

/** Assigned: changed today. Scheduled: the move waits for its date. Skipped: no change. */
export type ShiftAssignmentOutcome = 'Assigned' | 'Scheduled' | 'Skipped';

export interface ShiftAssignmentResult {
  shiftId: number | null;
  rotationPatternId: number | null;
  /** The cycle start stored (the default filled in); null with a fixed shift. */
  rotationAnchorDate: string | null;
  effectiveFrom: string;
  assigned: number;
  scheduled: number;
  skipped: number;
  employees: { employeeId: number; outcome: ShiftAssignmentOutcome }[];
}
