import { Observable } from 'rxjs';
import {
  OvertimePolicy,
  OvertimePolicyInput,
  OvertimePolicyRevision,
  OvertimePreview,
  OvertimePreviewRequest,
} from '../../models/overtime-policy.models';

/**
 * Overtime policies: versions of the rules of a group (company, job grade, employment type), one after
 * another. A policy used by a payslip is never edited or deleted, only revised (a new version from a
 * date) or ended. Reads need `payroll:View`, create `payroll:Create`, everything else `payroll:Edit`.
 * `rowVersion` is the one of the policy the user was looking at; a stale one is a `Conflict` (API).
 */
export abstract class OvertimePolicyDataService {
  /** Every version of every group. */
  abstract getAll(): Observable<OvertimePolicy[]>;
  abstract getById(id: number): Observable<OvertimePolicy>;
  abstract create(input: OvertimePolicyInput): Observable<OvertimePolicy>;
  /** Only while no payslip uses it. */
  abstract update(
    id: number,
    input: OvertimePolicyInput,
    rowVersion?: string,
  ): Observable<OvertimePolicy>;
  /** Only while no payslip uses it. The version right before it takes over its end date. */
  abstract delete(id: number, rowVersion?: string): Observable<void>;
  /** Adds a version from `effectiveFrom`; the old one ends the day before. Returns the new version. */
  abstract revise(
    id: number,
    revision: OvertimePolicyRevision,
    rowVersion?: string,
  ): Observable<OvertimePolicy>;
  /** Sets the last day in force. Not for the policy for everyone. */
  abstract end(id: number, effectiveTo: string, rowVersion?: string): Observable<OvertimePolicy>;
  /** What one entry would pay. Saves nothing. */
  abstract preview(request: OvertimePreviewRequest): Observable<OvertimePreview>;
}
