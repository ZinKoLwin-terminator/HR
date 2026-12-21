import { Entity } from './common.models';

export type Gender = 'Male' | 'Female' | 'Other';
export type MaritalStatus = 'Single' | 'Married' | 'Divorced' | 'Widowed';
export type EmploymentType = 'Full-time' | 'Part-time' | 'Contract' | 'Intern';
export type EmploymentStatus =
  'Active' | 'Probation' | 'On Leave' | 'Suspended' | 'Resigned' | 'Terminated';

export const EMPLOYMENT_TYPES: readonly EmploymentType[] = [
  'Full-time',
  'Part-time',
  'Contract',
  'Intern',
];
export const EMPLOYMENT_STATUSES: readonly EmploymentStatus[] = [
  'Active',
  'Probation',
  'On Leave',
  'Suspended',
  'Resigned',
  'Terminated',
];
/** Statuses that count towards current headcount. */
export const CURRENT_EMPLOYMENT_STATUSES: readonly EmploymentStatus[] = [
  'Active',
  'Probation',
  'On Leave',
  'Suspended',
];

export interface PostalAddress {
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface EmergencyContact {
  name: string;
  relationship: string;
  phone: string;
}

/**
 * How salary is paid: by bank transfer or in cash. Chosen per employee (default Bank); a Cash
 * employee needs no bank account but may keep one on file. Shared with the payroll models (a
 * payslip records how it was paid). Not personal data: readable with employees:View.
 */
export type PaymentMethod = 'Bank' | 'Cash';

export interface BankDetails {
  bankName: string;
  branchName: string;
  accountName: string;
  accountNumber: string;
}

export interface Employee extends Entity {
  employeeCode: string;
  firstName: string;
  lastName: string;
  gender: Gender;
  dateOfBirth: string;
  maritalStatus: MaritalStatus;
  nationality: string;
  nationalId: string;

  workEmail: string;
  personalEmail: string;
  phone: string;
  alternatePhone: string;

  address: PostalAddress;
  emergencyContact: EmergencyContact;

  companyId: number;
  branchId: number;
  departmentId: number;
  sectionId: number | null;
  positionId: number;
  jobGradeId: number;
  managerId: number | null;
  shiftId: number | null;

  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  joiningDate: string;
  probationEndDate: string | null;
  exitDate: string | null;

  /** Bank or Cash. Saved with the employment details (employees:Edit), not the bank account. */
  paymentMethod: PaymentMethod;
  /**
   * True: the employee may check in from any place (the geofence of the branch is only logged). Absent or
   * false: the rule of the branch applies. Saved with the employment details (employees:Edit).
   */
  allowAnyLocation?: boolean;
  bank: BankDetails;
  /** Data URL or relative asset path. Null renders an initials avatar. */
  photoUrl: string | null;
}

/** Flattened row returned by list queries (mirrors a typical API list DTO). */
export interface EmployeeListItem extends Entity {
  employeeCode: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  photoUrl: string | null;
  gender: Gender;
  companyId: number;
  branchId: number;
  branchName: string;
  departmentId: number;
  departmentName: string;
  positionId: number;
  positionTitle: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  joiningDate: string;
  shiftId: number | null;
  shiftName: string;
  /** yyyy-MM-dd the current shift (or the lack of one) started; null when nothing is recorded. */
  shiftSince: string | null;
  /**
   * The first scheduled move: `nextShiftFrom` is the day it starts (null: nothing scheduled); then
   * `nextShiftId` (a fixed shift) or `nextRotationPatternId` (a rotation) says what it is; both
   * null means the shift is removed from that day.
   */
  nextShiftId: number | null;
  nextShiftFrom: string | null;
  /**
   * The rotation in force today and its cycle start; both null when today's row is a fixed shift
   * (or none). `shiftId` is then the pattern's first working shift, a representative, not today's.
   */
  rotationPatternId: number | null;
  rotationAnchorDate: string | null;
  /** The scheduled row is a rotation: the pattern and its cycle start (both null otherwise). */
  nextRotationPatternId: number | null;
  nextRotationAnchorDate: string | null;
  /** Every scheduled move, earliest first (empty: none). The `next…` fields repeat the first one. */
  scheduledShifts: ScheduledShift[];
}

/**
 * A shift move that has not started: a fixed shift, a rotation (pattern and cycle start), or
 * neither, which removes the shift. It lasts until the next move starts.
 */
export interface ScheduledShift {
  /** yyyy-MM-dd; one move per date. */
  effectiveFrom: string;
  shiftId: number | null;
  rotationPatternId: number | null;
  rotationAnchorDate: string | null;
}

/** Minimal, non-personal employee row for pickers (no email, phone, dates or salary). */
export interface EmployeeLookupItem extends Entity {
  employeeCode: string;
  displayName: string;
  jobTitle: string;
  departmentName: string;
  branchId: number;
  departmentId: number;
  positionId: number;
}

export interface EmployeeFilter {
  companyId: number | null;
  departmentId: number | null;
  branchId: number | null;
  shiftId: number | null;
  employmentStatus: EmploymentStatus | null;
  employmentType: EmploymentType | null;
  joiningFrom: string | null;
  joiningTo: string | null;
  /** True: only employees without a shift. False or null: no filter. */
  withoutShift: boolean | null;
}

export function fullName(person: { firstName: string; lastName: string }): string {
  return `${person.firstName} ${person.lastName}`.trim();
}
