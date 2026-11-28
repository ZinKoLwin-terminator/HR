import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { LeaveApplicationDataService } from '../../../core/services/data/leave-data.services';
import { SalaryAssignmentDataService } from '../../../core/services/data/payroll-data.services';
import { ReadinessSources } from '../../../core/utilities/payroll-period';
import { todayIso } from '../../../shared/utilities/date.util';
import { OrganizationLookupService } from '../../organization/organization-lookups';

/**
 * Reads what the pre-processing checks need. Each source is optional: one the user may not read
 * comes back null and its check is left out.
 */
@Injectable({ providedIn: 'root' })
export class PayrollReadinessLoader {
  private readonly lookups = inject(OrganizationLookupService);
  private readonly assignments = inject(SalaryAssignmentDataService);
  private readonly overtime = inject(OvertimeDataService);
  private readonly leave = inject(LeaveApplicationDataService);

  load(): Observable<ReadinessSources> {
    const optional = <T>(source: Observable<T>) => source.pipe(catchError(() => of(null)));
    return forkJoin({
      employees: optional(this.lookups.people().pipe(map((p) => p.employeeRecords))),
      assignments: optional(this.assignments.getAll()),
      overtime: optional(this.overtime.getAll()),
      leave: optional(this.leave.getAll()),
    }).pipe(map((sources) => ({ ...sources, today: todayIso() })));
  }
}
