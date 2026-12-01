import { Observable } from 'rxjs';
import { PagedResult, PageRequest } from '../../models/common.models';
import { PayslipOvertimeRow } from '../../models/overtime-policy.models';
import {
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
