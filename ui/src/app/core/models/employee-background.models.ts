/**
 * Employee background: family members, earlier work experience, qualifications and check-in permissions. Personal data:
 * the API serves it at `GET/PUT /api/employees/{id}/background` with `employees:ViewSensitive` /
 * `employees:EditSensitive`. One `version` token covers all four lists.
 */

export type FamilyRelationship = 'Spouse' | 'Child' | 'Father' | 'Mother' | 'Sibling' | 'Other';

export const FAMILY_RELATIONSHIPS: readonly FamilyRelationship[] = [
  'Spouse',
  'Child',
  'Father',
  'Mother',
  'Sibling',
  'Other',
];

export type QualificationType = 'Degree' | 'Diploma' | 'Certificate' | 'Training';

export const QUALIFICATION_TYPES: readonly QualificationType[] = [
  'Degree',
  'Diploma',
  'Certificate',
  'Training',
];

/** A row of one of the lists. `id` is null for a row that is not saved yet. */
export interface FamilyMember {
  id: number | null;
  name: string;
  relationship: FamilyRelationship;
  /** yyyy-MM-dd. */
  dateOfBirth: string | null;
  /** Empty when not given. */
  occupation: string;
  /** Empty when not given. */
  phone: string;
  /** Informational only: not used by payroll. */
  isDependent: boolean;
}

export interface WorkExperience {
  id: number | null;
  companyName: string;
  jobTitle: string;
  /** yyyy-MM-dd. */
  startDate: string;
  /** yyyy-MM-dd; null for a job without an end date. */
  endDate: string | null;
  responsibilities: string;
  reasonForLeaving: string;
}

export interface Qualification {
  id: number | null;
  type: QualificationType;
  name: string;
  institution: string;
  fieldOfStudy: string;
  yearCompleted: number | null;
  grade: string;
}

/**
 * Where the employee may check in during a period (both days included), in addition to the rule of
 * the branch. `branchId` null is any place. Read by the location check of punches.
 */
export interface CheckInPermission {
  id: number | null;
  /** The branch the employee may check in at; null is any place. */
  branchId: number | null;
  /** yyyy-MM-dd, the first day. */
  dateFrom: string;
  /** yyyy-MM-dd, the last day (not before `dateFrom`). */
  dateTo: string;
  /** Empty when not given. */
  reason: string;
}

export interface EmployeeBackground {
  employeeId: number;
  family: FamilyMember[];
  workExperience: WorkExperience[];
  qualifications: Qualification[];
  checkInPermissions: CheckInPermission[];
  /**
   * Concurrency token of the four lists together (opaque). Send back the one that was read; null
   * is accepted only while the employee has no background rows.
   */
  version: string | null;
}

/** What a save sends: every list is replaced as a whole (rows without an id are added). */
export type EmployeeBackgroundUpdate = Omit<EmployeeBackground, 'employeeId'>;

export type BackgroundListKey =
  'family' | 'workExperience' | 'qualifications' | 'checkInPermissions';

export const BACKGROUND_LIST_KEYS: readonly BackgroundListKey[] = [
  'family',
  'workExperience',
  'qualifications',
  'checkInPermissions',
];

/**
 * The API's refusal (403) when the caller saves the background of their own employee record.
 * Nobody changes their own family, work experience or qualifications, whatever their role.
 */
export const OWN_BACKGROUND_MESSAGE =
  'You cannot change your own family, work experience or qualifications.';

/** Most rows each list may hold. */
export const BACKGROUND_MAX_ROWS = 20;

/** Earliest year a qualification can be completed in (the latest is the current year). */
export const QUALIFICATION_MIN_YEAR = 1900;

/** Longest text of each field (the same as the database columns). */
export const BACKGROUND_MAX_LENGTH = {
  family: { name: 80, occupation: 80, phone: 25 },
  workExperience: {
    companyName: 120,
    jobTitle: 100,
    responsibilities: 1000,
    reasonForLeaving: 300,
  },
  qualifications: { name: 150, institution: 150, fieldOfStudy: 100, grade: 40 },
  checkInPermissions: { reason: 200 },
} as const;

export function emptyBackground(employeeId: number): EmployeeBackground {
  return {
    employeeId,
    family: [],
    workExperience: [],
    qualifications: [],
    checkInPermissions: [],
    version: null,
  };
}

/** True when at least one list has a row. */
export function hasBackgroundRows(
  background: Pick<EmployeeBackground, BackgroundListKey>,
): boolean {
  return BACKGROUND_LIST_KEYS.some((key) => background[key].length > 0);
}
