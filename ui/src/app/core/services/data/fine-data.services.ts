import { Observable } from 'rxjs';
import { CreateModel, PagedResult, PageRequest, UpdateModel } from '../../models/common.models';
import {
  Fine,
  FineApproval,
  FineFilter,
  FineGeneration,
  FineInput,
  FineIssue,
  FinePolicy,
  FineStaffRow,
  FineStateTotal,
  FineType,
  MyFine,
  MyFineTotals,
} from '../../models/fine.models';
import { CrudDataService } from './crud-data.service';

/**
 * Employee self-service: the signed-in user's own fines, newest first (read only). No fines
 * permission is needed; a user without a linked employee gets an empty page.
 */
export abstract class MyFineDataService {
  abstract query(request: { pageIndex: number; pageSize: number }): Observable<PagedResult<MyFine>>;
  abstract totals(): Observable<MyFineTotals>;
}

/** People add manual types; the attendance type is built in and cannot be deleted. */
export abstract class FineTypeDataService extends CrudDataService<FineType> {}

/** The attendance rules: one for every company, plus one per company that has its own. */
export abstract class FinePolicyDataService {
  abstract getAll(): Observable<FinePolicy[]>;
  abstract create(model: CreateModel<FinePolicy>): Observable<FinePolicy>;
  abstract update(id: number, changes: UpdateModel<FinePolicy>): Observable<FinePolicy>;
  /** Only a company's own rule: it then follows the one for every company again. */
  abstract delete(id: number): Observable<void>;
}

/**
 * The fines of the employees. Pending → Approved or Rejected; Pending or Approved → Waived; payroll
 * deducts approved ones. Nobody changes or decides their own.
 */
export abstract class FineDataService {
  abstract query(request: PageRequest<FineFilter>): Observable<PagedResult<Fine>>;
  /** Counts and amounts per state; the state filter is ignored. */
  abstract summary(search: string, filters: Partial<FineFilter>): Observable<FineStateTotal[]>;
  abstract byEmployee(search: string, filters: Partial<FineFilter>): Observable<FineStaffRow[]>;
  abstract create(input: FineInput): Observable<Fine>;
  /** Pending fines HR entered only. */
  abstract update(id: number, input: FineInput): Observable<Fine>;
  abstract delete(id: number): Observable<void>;
  /** One or many (at most 1000): approves what it can and says what was left out. */
  abstract approve(ids: readonly number[]): Observable<FineApproval>;
  abstract reject(id: number, reason: string): Observable<Fine>;
  abstract waive(id: number, reason: string): Observable<Fine>;
  /** Takes a decision back (not while a payroll period holds the fine). */
  abstract reopen(id: number): Observable<Fine>;
  /** Attendance fines of a month, up to today. `save` false only shows them. */
  abstract generate(year: number, month: number, save: boolean): Observable<FineGeneration>;
  /** What must be settled before the payroll period can be approved. */
  abstract issues(runId: number): Observable<FineIssue[]>;
}
