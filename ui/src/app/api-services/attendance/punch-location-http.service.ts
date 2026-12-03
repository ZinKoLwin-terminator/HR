import { Injectable } from '@angular/core';
import { PunchLocation } from '../../core/models/attendance.models';
import { PunchLocationDataService } from '../../core/services/data/attendance-data.services';
import { AttendanceQueryHttpBase } from './attendance-query-http.base';

/** HTTP implementation of the location log (`GET attendance/punch-locations/query`, HR staff only). */
@Injectable({ providedIn: 'root' })
export class PunchLocationHttpService
  extends AttendanceQueryHttpBase<PunchLocation>
  implements PunchLocationDataService
{
  protected readonly resource = 'attendance/punch-locations';
  protected readonly filterKeys = ['employeeId', 'verdict', 'dateFrom', 'dateTo'] as const;
  protected readonly sortKeys = [] as const;
}
