import { Observable } from 'rxjs';
import {
  EmployeeBackground,
  EmployeeBackgroundUpdate,
} from '../../models/employee-background.models';

/**
 * Family members, work experience and qualifications of one employee (personal data). The API
 * needs `employees:ViewSensitive` to read and `employees:EditSensitive` to save.
 */
export abstract class EmployeeBackgroundDataService {
  /** The three lists and their version. NotFound when the employee does not exist. */
  abstract get(employeeId: number): Observable<EmployeeBackground>;

  /**
   * Replaces the three lists: rows with an id are updated, rows without one are added and rows
   * left out are deleted. Validation errors are keyed `family.0.name`; a stale `version` or an
   * unknown row id is a Conflict.
   */
  abstract save(
    employeeId: number,
    background: EmployeeBackgroundUpdate,
  ): Observable<EmployeeBackground>;
}
