import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { AppError } from '../../core/models/common.models';
import {
  CheckInPermission,
  EmployeeBackground,
  EmployeeBackgroundUpdate,
  FamilyMember,
  OWN_BACKGROUND_MESSAGE,
  Qualification,
  WorkExperience,
} from '../../core/models/employee-background.models';
import { EmployeeBackgroundDataService } from '../../core/services/data/employee-background-data.service';
import { API_BASE_URL } from '../api-base-url';
import { mapHttpError } from '../http-error.mapper';
import { textOrNull } from '../recruitment/recruitment-http.base';
import { NOT_PERMITTED } from './employee-api.mapper';

/** Optional texts arrive as null; the UI model keeps them as ''. */
type Nullable<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] | null };

type FamilyMemberApi = Nullable<FamilyMember, 'occupation' | 'phone'>;
type WorkExperienceApi = Nullable<WorkExperience, 'responsibilities' | 'reasonForLeaving'>;
type QualificationApi = Nullable<Qualification, 'fieldOfStudy' | 'grade'>;
type CheckInPermissionApi = Nullable<CheckInPermission, 'reason'>;

interface EmployeeBackgroundApi {
  employeeId: number;
  family: FamilyMemberApi[] | null;
  workExperience: WorkExperienceApi[] | null;
  qualifications: QualificationApi[] | null;
  checkInPermissions?: CheckInPermissionApi[] | null;
  version: string | null;
}

/**
 * HTTP implementation of the employee background (`GET` and `PUT /api/employees/{id}/background`).
 * Personal data: reading needs `employees:ViewSensitive`, saving `employees:EditSensitive`; a 403
 * becomes a Forbidden error that says "Not permitted". One PUT replaces the four lists (`id: null`
 * for new rows) and carries the `version` that was read. Blank optional texts and dates are sent as
 * null and read back as ''. Validation keys (`family.0.name`) pass through to the form. Nothing is
 * cached or written to browser storage.
 */
@Injectable({ providedIn: 'root' })
export class EmployeeBackgroundHttpService implements EmployeeBackgroundDataService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  private url(employeeId: number): string {
    return `${this.baseUrl}/employees/${employeeId}/background`;
  }

  get(employeeId: number): Observable<EmployeeBackground> {
    return this.http.get<EmployeeBackgroundApi>(this.url(employeeId)).pipe(
      map(fromApi),
      catchError((e) => throwError(() => toError(e, 'see'))),
    );
  }

  save(employeeId: number, background: EmployeeBackgroundUpdate): Observable<EmployeeBackground> {
    return this.http.put<EmployeeBackgroundApi>(this.url(employeeId), toApi(background)).pipe(
      map(fromApi),
      catchError((e) => throwError(() => toError(e, 'change'))),
    );
  }
}

const text = (value: string | null | undefined): string => value ?? '';

function fromApi(api: EmployeeBackgroundApi): EmployeeBackground {
  return {
    employeeId: api.employeeId,
    family: (api.family ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      relationship: f.relationship,
      dateOfBirth: f.dateOfBirth || null,
      occupation: text(f.occupation),
      phone: text(f.phone),
      isDependent: f.isDependent === true,
    })),
    workExperience: (api.workExperience ?? []).map((w) => ({
      id: w.id,
      companyName: w.companyName,
      jobTitle: w.jobTitle,
      startDate: w.startDate,
      endDate: w.endDate || null,
      responsibilities: text(w.responsibilities),
      reasonForLeaving: text(w.reasonForLeaving),
    })),
    qualifications: (api.qualifications ?? []).map((q) => ({
      id: q.id,
      type: q.type,
      name: q.name,
      institution: q.institution,
      fieldOfStudy: text(q.fieldOfStudy),
      yearCompleted: q.yearCompleted ?? null,
      grade: text(q.grade),
    })),
    checkInPermissions: (api.checkInPermissions ?? []).map((c) => ({
      id: c.id,
      branchId: c.branchId ?? null,
      dateFrom: c.dateFrom,
      dateTo: c.dateTo,
      reason: text(c.reason),
    })),
    version: api.version ?? null,
  };
}

function toApi(background: EmployeeBackgroundUpdate): Omit<EmployeeBackgroundApi, 'employeeId'> {
  return {
    family: background.family.map((f) => ({
      id: f.id ?? null,
      name: f.name,
      relationship: f.relationship,
      dateOfBirth: textOrNull(f.dateOfBirth),
      occupation: textOrNull(f.occupation),
      phone: textOrNull(f.phone),
      isDependent: f.isDependent,
    })),
    workExperience: background.workExperience.map((w) => ({
      id: w.id ?? null,
      companyName: w.companyName,
      jobTitle: w.jobTitle,
      startDate: w.startDate,
      endDate: textOrNull(w.endDate),
      responsibilities: textOrNull(w.responsibilities),
      reasonForLeaving: textOrNull(w.reasonForLeaving),
    })),
    qualifications: background.qualifications.map((q) => ({
      id: q.id ?? null,
      type: q.type,
      name: q.name,
      institution: q.institution,
      fieldOfStudy: textOrNull(q.fieldOfStudy),
      yearCompleted: q.yearCompleted ?? null,
      grade: textOrNull(q.grade),
    })),
    checkInPermissions: background.checkInPermissions.map((c) => ({
      id: c.id ?? null,
      branchId: c.branchId ?? null,
      dateFrom: c.dateFrom,
      dateTo: c.dateTo,
      reason: textOrNull(c.reason),
    })),
    version: background.version ?? null,
  };
}

/**
 * `Family[0].Name` (an ASP.NET style path) and `family.0.name` both become `family.0.name`, the
 * path of the control in the form.
 */
export function toBackgroundKey(key: string): string {
  return key
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((part) => part.length > 0)
    .map((part) => part[0].toLowerCase() + part.slice(1))
    .join('.');
}

function toError(error: unknown, action: 'see' | 'change'): AppError {
  const mapped = mapHttpError(error);
  // The own-record refusal says why; any other 403 is the role.
  if (mapped.code === 'Forbidden' && mapped.message !== OWN_BACKGROUND_MESSAGE) {
    return {
      ...mapped,
      message: `${NOT_PERMITTED}: your role cannot ${action} this employee's background.`,
    };
  }
  if (mapped.fieldErrors) {
    mapped.fieldErrors = Object.fromEntries(
      Object.entries(mapped.fieldErrors).map(([key, message]) => [toBackgroundKey(key), message]),
    );
  }
  return mapped;
}
