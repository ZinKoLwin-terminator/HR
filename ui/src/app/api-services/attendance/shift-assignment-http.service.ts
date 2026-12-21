import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import {
  ShiftAssignmentOutcome,
  ShiftAssignmentRequest,
  ShiftAssignmentResult,
} from '../../core/models/attendance.models';
import { ShiftAssignmentDataService } from '../../core/services/data/attendance-data.services';
import { API_BASE_URL } from '../api-base-url';
import { mapHttpError } from '../http-error.mapper';

const OUTCOMES: readonly ShiftAssignmentOutcome[] = ['Assigned', 'Scheduled', 'Skipped'];

/**
 * HTTP implementation of shift assignment: `POST /api/employees/shift-assignments` (employees:Edit)
 * with `{ employeeIds, shiftId, rotationPatternId, rotationAnchorDate, effectiveFrom }` (exactly one
 * of a shift and a pattern; the anchor only with a pattern, null for the start date). The server
 * decides every outcome; a 400 carries field errors on `employeeIds`, `shiftId`,
 * `rotationPatternId`, `rotationAnchorDate` or `effectiveFrom`, a 409 means a row changed meanwhile.
 */
@Injectable({ providedIn: 'root' })
export class ShiftAssignmentHttpService implements ShiftAssignmentDataService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  assign(request: ShiftAssignmentRequest): Observable<ShiftAssignmentResult> {
    return this.http
      .post<Partial<ShiftAssignmentResult>>(`${this.baseUrl}/employees/shift-assignments`, {
        employeeIds: request.employeeIds,
        shiftId: request.shiftId ?? null,
        rotationPatternId: request.rotationPatternId ?? null,
        rotationAnchorDate: request.rotationAnchorDate ?? null,
        effectiveFrom: request.effectiveFrom,
      })
      .pipe(
        // The save is committed once the server answers 200: a sparse body never becomes an error.
        map((result) => ({
          // Undefined means an older or sparse body: fall back to the request (null stays null).
          shiftId: result.shiftId === undefined ? (request.shiftId ?? null) : result.shiftId,
          rotationPatternId:
            result.rotationPatternId === undefined
              ? (request.rotationPatternId ?? null)
              : result.rotationPatternId,
          rotationAnchorDate: anchorOf(result, request),
          effectiveFrom: (result.effectiveFrom ?? request.effectiveFrom).slice(0, 10),
          assigned: result.assigned ?? 0,
          scheduled: result.scheduled ?? 0,
          skipped: result.skipped ?? 0,
          // An outcome this client does not know counts as no change rather than a wrong badge.
          employees: (result.employees ?? []).map((e) => ({
            employeeId: e.employeeId,
            outcome: OUTCOMES.includes(e.outcome) ? e.outcome : 'Skipped',
          })),
        })),
        catchError((e) => throwError(() => mapHttpError(e))),
      );
  }

  /** `DELETE /api/employees/{id}/scheduled-shifts/{yyyy-MM-dd}` (employees:Edit). */
  cancelScheduled(employeeId: number, effectiveFrom: string): Observable<void> {
    return this.http
      .delete<void>(`${this.baseUrl}/employees/${employeeId}/scheduled-shifts/${effectiveFrom}`)
      .pipe(catchError((e) => throwError(() => mapHttpError(e))));
  }
}

/** The stored cycle start: the server's (trimmed to the date), else the request's or its start date. */
function anchorOf(
  result: Partial<ShiftAssignmentResult>,
  request: ShiftAssignmentRequest,
): string | null {
  if (result.rotationAnchorDate) return result.rotationAnchorDate.slice(0, 10);
  if (result.rotationAnchorDate === null || request.rotationPatternId == null) return null;
  return (request.rotationAnchorDate || request.effectiveFrom).slice(0, 10);
}
