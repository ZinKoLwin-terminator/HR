import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import { LeavePolicy, LeavePolicyUsage, LeaveType } from '../../core/models/leave.models';
import {
  LeavePolicyDataService,
  LeaveTypeDataService,
} from '../../core/services/data/leave-data.services';
import { API_BASE_URL } from '../api-base-url';
import { HttpCrudService } from '../http-crud.service';
import { mapHttpError } from '../http-error.mapper';

// HTTP implementations of the leave type and leave policy contracts. Status changes go through the
// shared activate/deactivate commands and every PUT/DELETE carries the rowVersion (see HttpCrudService).

@Injectable({ providedIn: 'root' })
export class LeaveTypeHttpService
  extends HttpCrudService<LeaveType>
  implements LeaveTypeDataService
{
  protected readonly resource = 'leave-types';
  protected readonly filterKeys = ['status'] as const;
  protected override readonly sortKeys = [
    'id',
    'code',
    'name',
    'defaultDaysPerYear',
    'maxConsecutiveDays',
    'status',
  ] as const;
}

@Injectable({ providedIn: 'root' })
export class LeavePolicyHttpService
  extends HttpCrudService<LeavePolicy>
  implements LeavePolicyDataService
{
  protected readonly resource = 'leave-policies';
  protected readonly filterKeys = [
    'status',
    'leaveTypeId',
    'jobGradeId',
    'employmentType',
    'accrual',
  ] as const;
  /** The API cannot sort by accrual, grade or employment type: those clicks keep the default order. */
  protected override readonly sortKeys = [
    'id',
    'name',
    'leaveTypeId',
    'daysPerYear',
    'minServiceMonths',
    'status',
  ] as const;
  private readonly client = inject(HttpClient);
  private readonly apiBase = inject(API_BASE_URL);

  /** `GET /api/leave-policies/usage` (leave:Edit). */
  usage(): Observable<LeavePolicyUsage[]> {
    return this.client
      .get<LeavePolicyUsage[]>(`${this.apiBase}/leave-policies/usage`)
      .pipe(catchError((e) => throwError(() => mapHttpError(e))));
  }
}
