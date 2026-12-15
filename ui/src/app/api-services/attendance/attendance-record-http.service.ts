import { HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import {
  AttendanceListItem,
  AttendanceRecord,
  AttendanceRecordSummary,
  AttendanceSummaryRequest,
  PunchLocationPolicy,
  PunchRequest,
} from '../../core/models/attendance.models';
import { AttendanceRecordDataService } from '../../core/services/data/attendance-data.services';
import { MAX_SEARCH_LENGTH } from '../http-crud.service';
import { AttendanceQueryHttpBase, notSupported } from './attendance-query-http.base';

const READ_ONLY =
  'Attendance records are made by punches and corrected by adjustment requests; they cannot be edited directly.';

/**
 * HTTP implementation of the attendance record contract. Records are READ-ONLY on the API:
 * `create`, `update` and `delete` are refused here and no request is sent. The only write is
 * `punch`, which sends `{ employeeId, kind }` and the position when there is one: the server stamps
 * the date and time.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceRecordHttpService
  extends AttendanceQueryHttpBase<AttendanceListItem>
  implements AttendanceRecordDataService
{
  protected readonly resource = 'attendance-records';
  protected readonly filterKeys = [
    'employeeId',
    'companyId',
    'departmentId',
    'branchId',
    'status',
    'dateFrom',
    'dateTo',
    'lateOnly',
    'earlyOnly',
    'overtimeOnly',
    'minLateMinutes',
    'minEarlyMinutes',
    'workingDaysOnly',
    'source',
  ] as const;
  /** Filters the summary ignores (each chip and card counts its own total). */
  private readonly summaryIgnored: readonly string[] = [
    'status',
    'lateOnly',
    'earlyOnly',
    'overtimeOnly',
    'minLateMinutes',
    'minEarlyMinutes',
  ];
  /** The API cannot sort by employee, department, branch or shift name, or by source. */
  protected readonly sortKeys = [
    'id',
    'date',
    'employeeId',
    'checkIn',
    'checkOut',
    'workedMinutes',
    'lateMinutes',
    'earlyLeaveMinutes',
    'overtimeMinutes',
    'status',
  ] as const;

  create(): Observable<AttendanceRecord> {
    return throwError(() => notSupported(READ_ONLY));
  }

  update(): Observable<AttendanceRecord> {
    return throwError(() => notSupported(READ_ONLY));
  }

  delete(): Observable<void> {
    return throwError(() => notSupported(READ_ONLY));
  }

  punch(request: PunchRequest): Observable<AttendanceRecord> {
    // Date and time are never sent: the server uses its own clock.
    const body = {
      employeeId: request.employeeId,
      kind: request.kind === 'in' ? 'CheckIn' : 'CheckOut',
      ...(request.location ? { location: request.location } : {}),
    };
    return this.http
      .post<AttendanceRecord>(`${this.baseUrl}/attendance/punches`, body)
      .pipe(catchError((e) => this.fail(e)));
  }

  punchLocationPolicy(): Observable<PunchLocationPolicy> {
    return this.http
      .get<PunchLocationPolicy>(`${this.baseUrl}/attendance/punch-location-policy`)
      .pipe(catchError((e) => this.fail(e)));
  }

  /** `GET attendance-records/summary` with the search and the filters the summary uses. */
  summarize(request: AttendanceSummaryRequest): Observable<AttendanceRecordSummary> {
    let params = new HttpParams();
    const search = request.search?.trim().slice(0, MAX_SEARCH_LENGTH);
    if (search) {
      params = params.set('search', search);
    }
    const filters = request.filters as Record<string, unknown>;
    for (const key of this.filterKeys) {
      const value = filters?.[key];
      if (this.summaryIgnored.includes(key) || value == null || value === false) {
        continue;
      }
      const text = String(value).trim();
      if (text !== '' && text.toLowerCase() !== 'all') {
        params = params.set(key, text);
      }
    }
    return this.http.get<AttendanceRecordSummary>(`${this.url}/summary`, { params }).pipe(
      map((s) => ({
        total: s.total,
        statusCounts: (s.statusCounts ?? []).map((c) => ({ status: c.status, count: c.count })),
        late: s.late,
        latePeople: s.latePeople,
        early: s.early,
        earlyPeople: s.earlyPeople,
      })),
      catchError((e) => this.fail(e)),
    );
  }
}
