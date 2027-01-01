import { Observable } from 'rxjs';
import { CreateModel, PagedResult, UpdateModel } from '../../models/common.models';
import {
  EmployeeLeaveBalances,
  LeaveApplication,
  LeaveBalance,
  LeaveBalanceQuery,
  LeaveCalendarMonth,
  LeaveCalendarQuery,
  LeavePolicy,
  LeavePolicyUsage,
  LeaveType,
  SandwichLeaveRule,
  UnpaidLeavePreview,
  UnpaidLeaveRequest,
} from '../../models/leave.models';
import { CrudDataService } from './crud-data.service';

export type LeaveDecision = 'Approved' | 'Rejected';

export abstract class LeaveTypeDataService extends CrudDataService<LeaveType> {}
export abstract class LeavePolicyDataService extends CrudDataService<LeavePolicy> {
  /**
   * Per policy, the current employees it decides leave for today (the most specific active policy
   * whose minimum service is reached). Counts only; needs leave:Edit, and only the employees the
   * caller may see count.
   */
  abstract usage(): Observable<LeavePolicyUsage[]>;
}

export abstract class LeaveApplicationDataService extends CrudDataService<LeaveApplication> {
  /** Draft → Submitted. Checks balance, documents and overlaps. */
  abstract submit(id: number): Observable<LeaveApplication>;
  /** Submitted → Approved / Rejected (a rejection needs remarks). */
  abstract decide(
    id: number,
    decision: LeaveDecision,
    remarks: string,
  ): Observable<LeaveApplication>;
  /** Submitted / future Approved → Cancelled. */
  abstract cancel(id: number, remarks: string): Observable<LeaveApplication>;
  /** The days the sandwich rule could make unpaid, for a request that may not be saved yet. */
  abstract previewUnpaidDays(request: UnpaidLeaveRequest): Observable<UnpaidLeavePreview[]>;
  /** The days that become unpaid when this submitted application is approved now. */
  abstract unpaidDaysOnApproval(id: number): Observable<UnpaidLeavePreview[]>;
  /** Keeps unpaid days of approved leave paid, with a reason; never for your own leave. */
  abstract waiveUnpaidDays(
    id: number,
    dates: readonly string[],
    reason: string,
  ): Observable<LeaveApplication>;
  /** Works the unpaid days out again after a holiday, the attendance or the rule changed. */
  abstract refreshUnpaidDays(id: number): Observable<LeaveApplication>;
}

/**
 * Sandwich leave rules: one for every company, plus one per company that has its own. Needs
 * `leave:View` to read and `leave:Edit` to change.
 */
export abstract class SandwichLeaveRuleDataService {
  abstract getAll(): Observable<SandwichLeaveRule[]>;
  abstract create(model: CreateModel<SandwichLeaveRule>): Observable<SandwichLeaveRule>;
  abstract update(
    id: number,
    changes: UpdateModel<SandwichLeaveRule>,
  ): Observable<SandwichLeaveRule>;
  /** Only a company's own rule: it then follows the one for every company again. */
  abstract delete(id: number): Observable<void>;
}

export abstract class LeaveBalanceDataService {
  abstract getForEmployee(employeeId: number, year: number): Observable<LeaveBalance[]>;
  abstract query(request: LeaveBalanceQuery): Observable<PagedResult<EmployeeLeaveBalances>>;
}

export abstract class LeaveCalendarDataService {
  abstract getMonth(query: LeaveCalendarQuery): Observable<LeaveCalendarMonth>;
}
