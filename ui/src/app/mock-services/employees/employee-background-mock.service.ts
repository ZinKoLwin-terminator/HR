import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import {
  BACKGROUND_LIST_KEYS,
  BackgroundListKey,
  EmployeeBackground,
  EmployeeBackgroundUpdate,
  OWN_BACKGROUND_MESSAGE,
  hasBackgroundRows,
} from '../../core/models/employee-background.models';
import { Employee } from '../../core/models/employee.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { EmployeeBackgroundDataService } from '../../core/services/data/employee-background-data.service';
import {
  isOwnBackground,
  normalizeBackground,
  validateBackground,
} from '../../core/utilities/employee-background';
import {
  MOCK_EMPLOYEE_BACKGROUND,
  MockEmployeeBackground,
} from '../../mock-data/employees/background.mock';
import { todayIso } from '../../shared/utilities/date.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { mockError, mockResponse } from '../mock-response';
import { persistedSignal } from '../persistence';
import { initialRecords } from '../seed-mode';
import { EmployeeMockService } from './employee-mock.service';

const STALE_MESSAGE = 'The background was changed by someone else. Reload and try again.';
const UNKNOWN_ROW_MESSAGE = 'A background row no longer exists. Reload and try again.';

/**
 * Mock of the employee background (`GET/PUT /api/employees/{id}/background`), with the API's rules:
 * each list is replaced as a whole, rows with an id are updated, rows without one are added and
 * rows left out are deleted. One opaque version covers the three lists; null is accepted only while
 * the employee has no rows. An unknown row id is a Conflict. Like the API, a save of the signed-in
 * user's own record is refused (Forbidden), whatever the role. A browser simulation: it checks no
 * permissions and protects nothing.
 */
@Injectable({ providedIn: 'root' })
export class EmployeeBackgroundMockService implements EmployeeBackgroundDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly injector = inject(Injector);
  private readonly activity = inject(ActivityMockService);
  private readonly user = inject(CurrentUserService);
  private readonly store = persistedSignal<MockEmployeeBackground[]>(
    'employee_background',
    () => structuredClone(initialRecords(MOCK_EMPLOYEE_BACKGROUND)) as MockEmployeeBackground[],
  );

  get(employeeId: number): Observable<EmployeeBackground> {
    return mockResponse(() => {
      this.requireEmployee(employeeId);
      return this.toDto(employeeId, this.find(employeeId));
    }, this.latency);
  }

  save(employeeId: number, background: EmployeeBackgroundUpdate): Observable<EmployeeBackground> {
    return mockResponse(() => this.saveNow(employeeId, background), this.latency);
  }

  /** Saves immediately with the same rules as `save`. */
  saveNow(employeeId: number, background: EmployeeBackgroundUpdate): EmployeeBackground {
    const employee = this.requireEmployee(employeeId);
    if (isOwnBackground(employeeId, this.user.current().employeeId)) {
      throw mockError('Forbidden', OWN_BACKGROUND_MESSAGE);
    }
    const requested = normalizeBackground({
      family: background.family ?? [],
      workExperience: background.workExperience ?? [],
      qualifications: background.qualifications ?? [],
      checkInPermissions: background.checkInPermissions ?? [],
      version: background.version ?? null,
    });

    const errors = validateBackground(requested, todayIso());
    const messages = Object.values(errors);
    if (messages.length > 0) {
      throw mockError('Validation', messages[0], errors);
    }

    const current = this.find(employeeId);
    if (requested.version !== versionOf(current)) {
      throw mockError('Conflict', STALE_MESSAGE);
    }

    const next: MockEmployeeBackground = {
      employeeId,
      family: this.replace(current, requested, 'family'),
      workExperience: this.replace(current, requested, 'workExperience'),
      qualifications: this.replace(current, requested, 'qualifications'),
      checkInPermissions: this.replace(current, requested, 'checkInPermissions'),
      revision: (current?.revision ?? 0) + 1,
    };
    // An emptied background stays stored (without rows), so its revision keeps counting up and an
    // old version can never match again.
    this.store.update((items) => [...items.filter((b) => b.employeeId !== employeeId), next]);
    // Like the API: the employee code only, never the names in the background.
    this.activity.record('employee', `Employee background "${employee.employeeCode}" updated`);
    return this.toDto(employeeId, next);
  }

  /** Used by the employee service when an employee is deleted. */
  removeForEmployee(employeeId: number): void {
    this.store.update((items) => items.filter((b) => b.employeeId !== employeeId));
  }

  /** The stored background of an employee (other mock services and tests only). */
  find(employeeId: number): MockEmployeeBackground | undefined {
    return this.store().find((b) => b.employeeId === employeeId);
  }

  /**
   * The rows a list will hold: requested rows keep their id (it must be one of this employee's rows
   * of the same list, once), new rows get the next free id of that list.
   */
  private replace<K extends BackgroundListKey>(
    current: MockEmployeeBackground | undefined,
    requested: EmployeeBackgroundUpdate,
    list: K,
  ): MockEmployeeBackground[K] {
    const rowsOf = (b: MockEmployeeBackground) => b[list] as readonly { id: number }[];
    const existing = new Set(current ? rowsOf(current).map((row) => row.id) : []);
    const seen = new Set<number>();
    let nextId = this.store().reduce(
      (max, b) => rowsOf(b).reduce((m, row) => Math.max(m, row.id), max),
      0,
    );
    const rows = (requested[list] as readonly { id: number | null }[]).map((row) => {
      if (row.id === null) {
        return { ...row, id: ++nextId };
      }
      if (!existing.has(row.id) || seen.has(row.id)) {
        throw mockError('Conflict', UNKNOWN_ROW_MESSAGE);
      }
      seen.add(row.id);
      return { ...row, id: row.id };
    });
    return rows as unknown as MockEmployeeBackground[K];
  }

  private requireEmployee(employeeId: number): Employee {
    // Resolved lazily: the employee service depends on this one (cascade delete).
    const employee = this.injector.get(EmployeeMockService).findById(employeeId);
    if (!employee) {
      throw mockError('NotFound', `Employee #${employeeId} was not found.`);
    }
    return employee;
  }

  private toDto(
    employeeId: number,
    stored: MockEmployeeBackground | undefined,
  ): EmployeeBackground {
    return {
      employeeId,
      family: stored?.family ?? [],
      workExperience: stored?.workExperience ?? [],
      qualifications: stored?.qualifications ?? [],
      checkInPermissions: stored?.checkInPermissions ?? [],
      version: versionOf(stored),
    };
  }
}

/** Opaque token of the stored lists; null while the employee has no rows. */
function versionOf(stored: MockEmployeeBackground | undefined): string | null {
  if (!stored || !hasBackgroundRows(stored)) {
    return null;
  }
  const count = BACKGROUND_LIST_KEYS.reduce((sum, key) => sum + stored[key].length, 0);
  return btoa(`mock-bg:${stored.employeeId}:${stored.revision}:${count}`);
}
