import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import { PunchLocation, PunchLocationFilter } from '../../core/models/attendance.models';
import { PagedResult, PageRequest } from '../../core/models/common.models';
import { PunchLocationDataService } from '../../core/services/data/attendance-data.services';

/** The demo never reads a position, so its location log is empty. */
@Injectable({ providedIn: 'root' })
export class PunchLocationMockService implements PunchLocationDataService {
  query(request: PageRequest<PunchLocationFilter>): Observable<PagedResult<PunchLocation>> {
    return of({ items: [], total: 0, pageIndex: 0, pageSize: request.pageSize });
  }
}
