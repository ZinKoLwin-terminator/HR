import { Observable } from 'rxjs';
import { CreateModel, UpdateModel } from '../../models/common.models';
import { LateFineIssue, LateFinePolicy } from '../../models/late-fine.models';
import { Payslip } from '../../models/payroll.models';

/**
 * Late-fine rules (one for every company, plus one per company that has its own) and what HR does
 * with the fines of a processed period. Demo only: the API does not have it yet, so its binding
 * answers every call with an error and the screen stays hidden.
 */
export abstract class LateFineDataService {
  abstract getPolicies(): Observable<LateFinePolicy[]>;
  abstract createPolicy(model: CreateModel<LateFinePolicy>): Observable<LateFinePolicy>;
  abstract updatePolicy(
    id: number,
    changes: UpdateModel<LateFinePolicy>,
  ): Observable<LateFinePolicy>;
  /** Only a company's own rule: it then follows the one for every company again. */
  abstract deletePolicy(id: number): Observable<void>;
  /** What must be settled before the period can be approved. */
  abstract issues(runId: number): Observable<LateFineIssue[]>;
  /** Pending Approval only. The waiver stays when the period is processed again. */
  abstract waive(payslipId: number, date: string, reason: string): Observable<Payslip>;
  abstract restore(payslipId: number, date: string): Observable<Payslip>;
}

export const LATE_FINE_CONTRACT_METHODS = [
  'getPolicies',
  'createPolicy',
  'updatePolicy',
  'deletePolicy',
  'issues',
  'waive',
  'restore',
] as const satisfies readonly (keyof LateFineDataService)[];
