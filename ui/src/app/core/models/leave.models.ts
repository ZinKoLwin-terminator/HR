import { Entity, RecordStatus } from './common.models';
import { EmploymentType, Gender } from './employee.models';

export interface LeaveType extends Entity {
  code: string;
  name: string;
  description: string;
  defaultDaysPerYear: number;
  isPaid: boolean;
  /** Paid leave only: days around a weekend or holiday may become unpaid (see SandwichLeaveRule). */
  sandwichRule?: boolean;
  /**
   * Employees must submit before the shift starts plus this many minutes (negative: before the
   * start). Null or missing: no limit.
   */
  applyCutoffMinutes?: number | null;
  requiresDocument: boolean;
  maxConsecutiveDays: number;
  carryForward: boolean;
  maxCarryForwardDays: number;
  color: string;
  /** When set, only employees of this gender are eligible (e.g. maternity leave). */
  eligibleGender: Gender | null;
  status: RecordStatus;
}

export type LeaveAccrual = 'Upfront' | 'Monthly';

/**
 * Entitlement rule. The most specific active policy for an employee's grade and
 * employment type decides the yearly days; otherwise the leave type's default applies.
 */
export interface LeavePolicy extends Entity {
  name: string;
  leaveTypeId: number;
  /** Null applies to every job grade. */
  jobGradeId: number | null;
  /** Null applies to every employment type. */
  employmentType: EmploymentType | null;
  daysPerYear: number;
  accrual: LeaveAccrual;
  /** Employees with less service are not entitled under this policy. */
  minServiceMonths: number;
  status: RecordStatus;
}

/** How many current employees a policy decides leave for today (`GET /api/leave-policies/usage`). */
export interface LeavePolicyUsage {
  leavePolicyId: number;
  employees: number;
}

export type LeaveStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected' | 'Cancelled';

export const LEAVE_STATUSES: readonly LeaveStatus[] = [
  'Draft',
  'Submitted',
  'Approved',
  'Rejected',
  'Cancelled',
];

/** Which half of the day a half-day leave is. */
export type HalfDayPeriod = 'Morning' | 'Afternoon';

export const HALF_DAY_PERIODS: readonly HalfDayPeriod[] = ['Morning', 'Afternoon'];

export interface LeaveApplication extends Entity {
  applicationNo: string;
  employeeId: number;
  leaveTypeId: number;
  /** First day of leave; null only for a draft saved without dates (then `endDate` is null too). */
  startDate: string | null;
  /** Last day of leave; set exactly when `startDate` is. */
  endDate: string | null;
  /** Working days requested (0.5 for a half day; 0 for a draft without dates). */
  days: number;
  halfDay: boolean;
  /** Morning or afternoon of a half day; null for a full day or a half day recorded without its half. */
  halfDayPeriod: HalfDayPeriod | null;
  /** Null only for a draft saved without one. */
  reason: string | null;
  documentName: string | null;
  status: LeaveStatus;
  appliedOn: string;
  approverId: number | null;
  actionedOn: string | null;
  /** Remarks of the decision or cancellation; null when none were given. */
  approverRemarks: string | null;
  /**
   * Name of whoever approved, rejected or cancelled, as it was then (the API sends it). When it is
   * the employee's own name on a cancelled request, the employee cancelled it.
   */
  actionedByName?: string | null;
  /** Days of approved leave the sandwich rule found, and what became of them. */
  unpaidDays?: LeaveUnpaidDay[];
}

/**
 * Unpaid: payroll deducts the day. Waived: an approver kept it paid. MonthClosed: it stayed paid,
 * because the payroll of its month was finished.
 */
export type LeaveUnpaidOutcome = 'Unpaid' | 'Waived' | 'MonthClosed';

export interface LeaveUnpaidDay {
  date: string;
  outcome: LeaveUnpaidOutcome;
  reason: string | null;
  waivedByName: string | null;
  waivedOn: string | null;
}

/** A day that becomes unpaid because of a request. */
export interface UnpaidLeavePreview {
  date: string;
  /** Set when the day belongs to other leave of the employee. */
  applicationNo: string | null;
  /** It stays paid, because the payroll of its month is finished. */
  monthClosed: boolean;
}

/** The request form as it stands, for the preview. */
export interface UnpaidLeaveRequest {
  employeeId: number;
  leaveTypeId: number;
  startDate: string;
  endDate: string;
  halfDay: boolean;
  /** The draft being edited, which is then not counted twice. */
  applicationId: number | null;
}

/**
 * When leave on both sides of days off becomes unpaid, for one company or for every company without
 * its own rule (`companyId` null), at `/api/sandwich-leave-rules`. Off with both switches off.
 */
export interface SandwichLeaveRule extends Entity {
  companyId: number | null;
  /** Days off with a holiday; a weekend that touches the holiday belongs to them. */
  holidayEnabled: boolean;
  /** A weekend without a holiday. */
  weekendEnabled: boolean;
  /** Leave of this many working days in a row, or more, stays paid; null exempts none. */
  exemptFromDays: number | null;
  /** Days off that start before this date do not count. */
  effectiveFrom: string;
}

/** A leave application with its dates: every application except a draft saved without them. */
export type DatedLeaveApplication = LeaveApplication & { startDate: string; endDate: string };

/** Narrows to an application that has its dates (always true past Draft). */
export function hasDates(a: LeaveApplication): a is DatedLeaveApplication {
  return a.startDate !== null && a.endDate !== null;
}

// ---- Balances ---------------------------------------------------------------

export interface LeaveBalance {
  leaveTypeId: number;
  code: string;
  name: string;
  color: string;
  /** Days granted for the year (after policy, accrual and service rules), including those carried in. */
  entitled: number;
  /** The part of `entitled` that came over from earlier years (carry-forward types only). */
  carriedForward?: number;
  /** Approved days taken in the year. */
  taken: number;
  /** Days on submitted (not yet decided) requests. */
  pending: number;
  /** entitled − taken − pending (never below 0). */
  available: number;
}

export interface EmployeeLeaveBalances {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  departmentId: number;
  departmentName: string;
  branchId: number;
  branchName: string;
  balances: LeaveBalance[];
}

export interface LeaveBalanceQuery {
  year: number;
  search: string;
  departmentId: number | null;
  branchId: number | null;
  pageIndex: number;
  pageSize: number;
  sort?: { active: string; direction: 'asc' | 'desc' | '' };
}

// ---- Calendar ---------------------------------------------------------------

export interface LeaveCalendarEntry {
  applicationId: number;
  employeeId: number;
  employeeName: string;
  leaveTypeId: number;
  leaveTypeName: string;
  color: string;
  status: 'Approved' | 'Submitted';
  halfDay: boolean;
  /** First day of the whole leave (may be before the days shown). */
  startDate: string;
  /** Last day of the whole leave (may be after the days shown). */
  endDate: string;
  /** Which half of the day, for a half day whose part is known. */
  halfDayPeriod: HalfDayPeriod | null;
  departmentName: string | null;
}

export interface LeaveCalendarDay {
  date: string;
  /** False for the leading/trailing days that complete the first and last week. */
  inMonth: boolean;
  isWeekend: boolean;
  holiday: string | null;
  entries: LeaveCalendarEntry[];
}

export interface LeaveCalendarQuery {
  /** yyyy-MM */
  month: string;
  departmentId: number | null;
  leaveTypeId: number | null;
  includePending: boolean;
}

export interface LeaveCalendarMonth {
  month: string;
  /** Whole Monday–Sunday weeks covering the month. */
  days: LeaveCalendarDay[];
}
