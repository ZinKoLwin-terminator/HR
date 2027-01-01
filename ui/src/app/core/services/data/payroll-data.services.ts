import { Observable } from 'rxjs';
import { CreateModel, PagedResult, PageRequest, UpdateModel } from '../../models/common.models';
import { PayslipOvertimeRow } from '../../models/overtime-policy.models';
import {
  AbsenceDeductionPolicy,
  ProrationPolicy,
  AttendanceBonusGeneration,
  AttendanceBonusPolicy,
  PayItem,
  PayItemFilter,
  PayItemInput,
  PayItemSummary,
  PayrollRun,
  Payslip,
  PayslipFilter,
  PayslipView,
  SalaryAssignment,
  SalaryComponent,
  SalaryPreview,
  SalaryPreviewRequest,
  SalaryStructure,
  SalaryStructureSummary,
} from '../../models/payroll.models';
import { ExcelFile } from '../../models/excel.models';
import { CrudDataService } from './crud-data.service';

export abstract class SalaryComponentDataService extends CrudDataService<SalaryComponent> {}
export abstract class SalaryStructureDataService extends CrudDataService<SalaryStructure> {}

/**
 * Per structure: how many employees are on it today, a few of their ids and who last changed it.
 * One row per structure (active and inactive). Needs `payroll:View`; without `payroll:Approve`
 * the API counts only the caller's own assignment.
 */
export abstract class SalaryStructureSummaryDataService {
  abstract getSummary(): Observable<SalaryStructureSummary[]>;
}
export abstract class SalaryAssignmentDataService extends CrudDataService<SalaryAssignment> {
  /** What the form would save: band, previous salary, change and a sample month of pay. Saves nothing. */
  abstract preview(request: SalaryPreviewRequest): Observable<SalaryPreview>;
}

/**
 * Monthly pay items: one-off earnings and deductions per employee and month. There is no "get all":
 * items are read a page at a time. Items of a month whose payroll period is past Draft are locked
 * (Conflict); nobody changes their own items. Needs `payroll:View`, `payroll:Create` to add and
 * `payroll:Edit` to change or delete.
 */
export abstract class PayItemDataService {
  abstract query(request: PageRequest<PayItemFilter>): Observable<PagedResult<PayItem>>;
  abstract getById(id: number): Observable<PayItem>;
  abstract create(input: PayItemInput): Observable<PayItem>;
  /** The employee cannot change. */
  abstract update(id: number, input: PayItemInput): Observable<PayItem>;
  abstract delete(id: number): Observable<void>;
  /** Totals per component of a month, with the status of its payroll period. */
  abstract summary(year: number, month: number): Observable<PayItemSummary>;
  /**
   * Works out the attendance bonus of a month (not a future one) for everyone a rule covers.
   * `save` false only shows it; true writes the generated items (only while the month is open)
   * and leaves Manual items and the caller's own alone. Needs `payroll:Create` and `payroll:Approve`.
   */
  abstract generateAttendanceBonus(
    year: number,
    month: number,
    save: boolean,
  ): Observable<AttendanceBonusGeneration>;
}

/**
 * Attendance bonus rules (`/api/bonus-policies`): one for every company, plus one per company that
 * has its own. Needs `payroll:View` to read and `payroll:Edit` to change.
 */
export abstract class AttendanceBonusPolicyDataService {
  abstract getAll(): Observable<AttendanceBonusPolicy[]>;
  abstract create(model: CreateModel<AttendanceBonusPolicy>): Observable<AttendanceBonusPolicy>;
  abstract update(
    id: number,
    changes: UpdateModel<AttendanceBonusPolicy>,
  ): Observable<AttendanceBonusPolicy>;
  /** Only a company's own rule: it then follows the one for every company again. */
  abstract delete(id: number): Observable<void>;
}

/**
 * Salary proration rules (`/api/proration-policies`): one for every company, plus one per company
 * that has its own. Needs `payroll:View` to read and `payroll:Edit` to change.
 */
export abstract class ProrationPolicyDataService {
  abstract getAll(): Observable<ProrationPolicy[]>;
  abstract create(model: CreateModel<ProrationPolicy>): Observable<ProrationPolicy>;
  abstract update(id: number, changes: UpdateModel<ProrationPolicy>): Observable<ProrationPolicy>;
  /** Only a company's own rule: it then follows the one for every company again. */
  abstract delete(id: number): Observable<void>;
}

/**
 * Absence deduction rules (`/api/absence-policies`): one for every company, plus one per company
 * that has its own. Needs `payroll:View` to read and `payroll:Edit` to change.
 */
export abstract class AbsenceDeductionPolicyDataService {
  abstract getAll(): Observable<AbsenceDeductionPolicy[]>;
  abstract create(model: CreateModel<AbsenceDeductionPolicy>): Observable<AbsenceDeductionPolicy>;
  abstract update(
    id: number,
    changes: UpdateModel<AbsenceDeductionPolicy>,
  ): Observable<AbsenceDeductionPolicy>;
  /** Only a company's own rule: it then follows the one for every company again. */
  abstract delete(id: number): Observable<void>;
}

/** Payroll periods and their Draft → Pending Approval → Approved → Paid workflow. */
export abstract class PayrollRunDataService extends CrudDataService<PayrollRun> {
  /** Generates payslips for everyone employed in the period (Draft → Pending Approval). */
  abstract process(id: number): Observable<PayrollRun>;
  abstract approve(id: number): Observable<PayrollRun>;
  /** Sample only: records that payment happened. No money moves and no bank is contacted. */
  abstract markPaid(id: number): Observable<PayrollRun>;
  /** Pending Approval / Approved → Draft; the generated payslips are removed. */
  abstract returnToDraft(id: number, reason: string): Observable<PayrollRun>;
}

/** Payslips are produced by processing a period and are read-only. */
export abstract class PayslipDataService {
  abstract getById(id: number): Observable<Payslip>;
  /** How each approved overtime entry was paid; empty when there is none (or on an old payslip). */
  abstract overtime(id: number): Observable<PayslipOvertimeRow[]>;
  abstract query(request: PageRequest<PayslipFilter>): Observable<PagedResult<Payslip>>;
  /** Payslips of a run that their employees have opened in self-service. */
  abstract views(runId: number): Observable<PayslipView[]>;
  /** Whether PDFs can be generated (the API can; the browser-only demo cannot). Screens hide the downloads otherwise. */
  abstract readonly canDownload: boolean;
  /** One payslip as a PDF. */
  abstract downloadPdf(id: number): Observable<ExcelFile>;
  /** A ZIP of the run's payslips: the given ones, or all when `ids` is empty. */
  abstract downloadZip(runId: number, ids?: readonly number[]): Observable<ExcelFile>;
  /**
   * The run's bank transfer file (CSV) with the employees' FULL account numbers, generated by the API
   * for callers with payroll:View and employees:ViewBank (Forbidden otherwise). Only where
   * `canDownload` is true; the demo has no full numbers and builds a masked sample instead.
   */
  abstract downloadBankTransfer(runId: number): Observable<ExcelFile>;
}

/**
 * Employee self-service: the signed-in user's own payslips, newest period first. Only payslips of
 * Approved or Paid runs. No payroll permission is needed; a user without a linked employee gets
 * an empty page. Another employee's payslip is NotFound.
 */
export abstract class MyPayslipDataService {
  abstract query(request: {
    pageIndex: number;
    pageSize: number;
  }): Observable<PagedResult<Payslip>>;
  abstract getById(id: number): Observable<Payslip>;
  /** How each approved overtime entry was paid; empty when there is none. */
  abstract overtime(id: number): Observable<PayslipOvertimeRow[]>;
}
