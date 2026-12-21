import { AppError } from '../../core/models/common.models';
import {
  Employee,
  EmployeeListItem,
  EmploymentStatus,
  EmploymentType,
  Gender,
  MaritalStatus,
  PaymentMethod,
  ScheduledShift,
} from '../../core/models/employee.models';
import {
  DEFAULT_PAYMENT_METHOD,
  OWN_PAYMENT_METHOD_MESSAGE,
  PAYMENT_METHOD_NEEDS_EDIT_BANK_MESSAGE,
} from '../../core/utilities/payment-method';

// Wire shapes of /api/employees (see api/src/Apex.Hrms.Application/Employees/EmployeeModels.cs) and the
// pure functions turning them into the UI models. No HTTP here.

/** Shown instead of a value the signed-in user may not read (the API answered 403). */
export const NOT_PERMITTED = 'Not permitted';

export interface EmployeeListItemApi {
  id: number;
  employeeCode: string;
  fullName: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  photoUrl?: string | null;
  gender: Gender;
  companyId: number;
  branchId: number;
  departmentId: number;
  /** Org placement, so the reporting structure can group people by section from the list. */
  sectionId?: number | null;
  positionId: number;
  /**
   * Org placement, so the reporting structure can order people by seniority from the list. Always
   * on the record (`GET /{id}`); missing only on the list rows of an older API.
   */
  jobGradeId?: number;
  /** The reporting line, so the reporting structure can be drawn from the list. */
  managerId?: number | null;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  joiningDate: string;
  /** Set once the employee has left (yyyy-MM-dd): pickers leave such employees out. */
  exitDate?: string | null;
  shiftId?: number | null;
  /** Filled on list rows only (`GET /query`); yyyy-MM-dd. */
  shiftSince?: string | null;
  nextShiftId?: number | null;
  nextShiftFrom?: string | null;
  /** List rows only: today's row is a rotation (pattern and yyyy-MM-dd cycle start). */
  rotationPatternId?: number | null;
  rotationAnchorDate?: string | null;
  /** List rows only: the scheduled row is a rotation. */
  nextRotationPatternId?: number | null;
  nextRotationAnchorDate?: string | null;
  /** List rows only: every scheduled move, earliest first. An older API does not send it. */
  scheduledShifts?:
    | {
        effectiveFrom: string;
        shiftId?: number | null;
        rotationPatternId?: number | null;
        rotationAnchorDate?: string | null;
      }[]
    | null;
  /**
   * How salary is paid, Bank or Cash (not personal data: employees:View). Always on the record
   * (`GET /{id}`); read as Bank when it is missing (list rows, an older API).
   */
  paymentMethod?: PaymentMethod | null;
  /** May check in from any place. On the record (`GET /{id}`); read as false when it is missing (list rows). */
  allowAnyLocation?: boolean | null;
  rowVersion: string;
}

/** The employment record without personal data. */
export interface EmployeeApi extends EmployeeListItemApi {
  jobGradeId: number;
  probationEndDate?: string | null;
  /**
   * The account number masked ("******7890"). Null when there is no account, and ALSO for a caller
   * without employees:ViewBank: null alone never means "no account".
   */
  bankAccountMasked?: string | null;
}

export type PersonalValues = Pick<
  Employee,
  | 'dateOfBirth'
  | 'maritalStatus'
  | 'nationality'
  | 'nationalId'
  | 'personalEmail'
  | 'phone'
  | 'alternatePhone'
  | 'address'
  | 'emergencyContact'
>;

export interface EmployeePersonalApi extends PersonalValues {
  rowVersion: string;
}

export interface BankAccountApi {
  employeeId: number;
  bankName: string;
  branchName?: string | null;
  accountName: string;
  accountNumber: string;
  rowVersion: string;
}

export interface BankValues {
  bankName: string;
  branchName: string;
  accountName: string;
  /** Masked ("******7890") except while the user types a new number on the edit form. */
  accountNumber: string;
}

export interface HistoryEntryApi {
  id: number;
  employeeId: number;
  date: string;
  type: string;
  title: string;
  details?: string | null;
  recordedBy?: string | null;
}

/** Employment fields the PUT /{id} body carries (no status, no personal, no bank account). */
export const EMPLOYMENT_KEYS = [
  'firstName',
  'lastName',
  'gender',
  'workEmail',
  'photoUrl',
  'companyId',
  'branchId',
  'departmentId',
  'sectionId',
  'positionId',
  'jobGradeId',
  'managerId',
  'shiftId',
  'employmentType',
  'joiningDate',
  'probationEndDate',
  // How salary is paid: an employment field (employees:Edit), not part of the bank account.
  'paymentMethod',
  // Where the employee may check in: an employment field (employees:Edit), a flag on the record.
  'allowAnyLocation',
] as const satisfies readonly (keyof Employee)[];

/**
 * The employment keys a change is compared on. The photo is not one of them: the PUT only carries the
 * server's current `photoUrl`, and a new or removed photo goes to `/{id}/photo` instead.
 */
export const EMPLOYMENT_CHANGE_KEYS = EMPLOYMENT_KEYS.filter(
  (key): key is Exclude<(typeof EMPLOYMENT_KEYS)[number], 'photoUrl'> => key !== 'photoUrl',
);

export const PERSONAL_KEYS = [
  'dateOfBirth',
  'maritalStatus',
  'nationality',
  'nationalId',
  'personalEmail',
  'phone',
  'alternatePhone',
  'address',
  'emergencyContact',
] as const satisfies readonly (keyof Employee)[];

export const emptyPersonal = (): PersonalValues => ({
  dateOfBirth: '',
  maritalStatus: 'Single',
  nationality: '',
  nationalId: '',
  personalEmail: '',
  phone: '',
  alternatePhone: '',
  address: { line1: '', line2: '', city: '', state: '', postalCode: '', country: '' },
  emergencyContact: { name: '', relationship: '', phone: '' },
});

/** Placeholder personal data for a user without ViewSensitive: the text says so, nothing real. */
export const forbiddenPersonal = (): PersonalValues => ({
  ...emptyPersonal(),
  nationality: NOT_PERMITTED,
  nationalId: NOT_PERMITTED,
  phone: NOT_PERMITTED,
  address: {
    line1: NOT_PERMITTED,
    line2: '',
    city: NOT_PERMITTED,
    state: '',
    postalCode: '',
    country: NOT_PERMITTED,
  },
  emergencyContact: {
    name: NOT_PERMITTED,
    relationship: NOT_PERMITTED,
    phone: NOT_PERMITTED,
  },
});

export function maskAccount(accountNumber: string): string {
  return accountNumber ? `******${accountNumber.slice(-4)}` : '';
}

export function isMasked(accountNumber: string): boolean {
  return accountNumber.includes('*');
}

/** True for the `data:` URL the employee form holds after the user picked a new photo. */
export function isPhotoDataUrl(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.startsWith('data:');
}

/**
 * The picked photo as the `file` part of the upload: the MIME type comes from the data URL and the
 * name is `photo.png` or `photo.jpg`. The server checks the type and size again.
 */
export function photoFileFromDataUrl(dataUrl: string): File {
  const comma = dataUrl.indexOf(',');
  const header = comma < 0 ? dataUrl.slice(5) : dataUrl.slice(5, comma);
  const payload = comma < 0 ? '' : dataUrl.slice(comma + 1);
  const [type, ...params] = header.split(';');
  const mime = type.trim().toLowerCase() || 'application/octet-stream';
  const bytes: Uint8Array<ArrayBuffer> = params.includes('base64')
    ? Uint8Array.from(atob(payload), (char) => char.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(payload));
  const extension = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'bin';
  return new File([bytes], `photo.${extension}`, { type: mime });
}

/** List row from the list DTO. Copies named fields only, so nothing else can leak into a table row. */
export function toListItem(
  dto: EmployeeListItemApi,
  names: { branch: string; department: string; position: string },
): EmployeeListItem {
  return {
    id: dto.id,
    employeeCode: dto.employeeCode,
    fullName: dto.fullName,
    firstName: dto.firstName,
    lastName: dto.lastName,
    workEmail: dto.workEmail,
    photoUrl: dto.photoUrl || null,
    gender: dto.gender,
    companyId: dto.companyId,
    branchId: dto.branchId,
    branchName: names.branch,
    departmentId: dto.departmentId,
    departmentName: names.department,
    positionId: dto.positionId,
    positionTitle: names.position,
    employmentType: dto.employmentType,
    employmentStatus: dto.employmentStatus,
    joiningDate: dto.joiningDate,
    shiftId: dto.shiftId ?? null,
    // No HTTP shift adapter yet: show the id, never a mock name for a real id.
    shiftName: dto.shiftId ? `Shift #${dto.shiftId}` : '—',
    shiftSince: dto.shiftSince ? dto.shiftSince.slice(0, 10) : null,
    nextShiftId: dto.nextShiftId ?? null,
    nextShiftFrom: dto.nextShiftFrom ? dto.nextShiftFrom.slice(0, 10) : null,
    // A pattern without its cycle start (or the reverse) is not a rotation: both or neither.
    ...rotation(
      dto.rotationPatternId,
      dto.rotationAnchorDate,
      'rotationPatternId',
      'rotationAnchorDate',
    ),
    ...rotation(
      dto.nextRotationPatternId,
      dto.nextRotationAnchorDate,
      'nextRotationPatternId',
      'nextRotationAnchorDate',
    ),
    scheduledShifts: scheduledShifts(dto),
  };
}

/** Every scheduled move; from the `next…` fields when the API sends no list. */
function scheduledShifts(dto: EmployeeListItemApi): ScheduledShift[] {
  const moves =
    dto.scheduledShifts ??
    (dto.nextShiftFrom
      ? [
          {
            effectiveFrom: dto.nextShiftFrom,
            shiftId: dto.nextShiftId,
            rotationPatternId: dto.nextRotationPatternId,
            rotationAnchorDate: dto.nextRotationAnchorDate,
          },
        ]
      : []);
  return moves.map((m) => ({
    effectiveFrom: m.effectiveFrom.slice(0, 10),
    shiftId: m.shiftId ?? null,
    ...rotation(
      m.rotationPatternId,
      m.rotationAnchorDate,
      'rotationPatternId',
      'rotationAnchorDate',
    ),
  }));
}

function rotation<P extends string, A extends string>(
  patternId: number | null | undefined,
  anchor: string | null | undefined,
  patternKey: P,
  anchorKey: A,
): Record<P, number | null> & Record<A, string | null> {
  const set = patternId != null && !!anchor;
  return {
    [patternKey]: set ? patternId : null,
    [anchorKey]: set && anchor ? anchor.slice(0, 10) : null,
  } as Record<P, number | null> & Record<A, string | null>;
}

/** Normalises the optional members of the employment DTO. */
export function normalizeEmployee(dto: EmployeeApi): EmployeeApi {
  return {
    ...dto,
    photoUrl: dto.photoUrl || null,
    sectionId: dto.sectionId ?? null,
    managerId: dto.managerId ?? null,
    shiftId: dto.shiftId ?? null,
    probationEndDate: dto.probationEndDate || null,
    exitDate: dto.exitDate || null,
    paymentMethod: dto.paymentMethod || DEFAULT_PAYMENT_METHOD,
    allowAnyLocation: dto.allowAnyLocation ?? false,
  };
}

/** The single mock-style `Employee` from the pieces the API serves separately. */
export function assembleEmployee(
  dto: EmployeeApi,
  personal: PersonalValues,
  bank: BankValues,
): Employee {
  return {
    id: dto.id,
    employeeCode: dto.employeeCode,
    firstName: dto.firstName,
    lastName: dto.lastName,
    gender: dto.gender,
    dateOfBirth: personal.dateOfBirth,
    maritalStatus: personal.maritalStatus as MaritalStatus,
    nationality: personal.nationality,
    nationalId: personal.nationalId,
    workEmail: dto.workEmail,
    personalEmail: personal.personalEmail,
    phone: personal.phone,
    alternatePhone: personal.alternatePhone,
    address: { ...personal.address },
    emergencyContact: { ...personal.emergencyContact },
    companyId: dto.companyId,
    branchId: dto.branchId,
    departmentId: dto.departmentId,
    sectionId: dto.sectionId ?? null,
    positionId: dto.positionId,
    jobGradeId: dto.jobGradeId,
    managerId: dto.managerId ?? null,
    shiftId: dto.shiftId ?? null,
    employmentType: dto.employmentType,
    employmentStatus: dto.employmentStatus,
    joiningDate: dto.joiningDate,
    probationEndDate: dto.probationEndDate ?? null,
    exitDate: dto.exitDate ?? null,
    paymentMethod: dto.paymentMethod || DEFAULT_PAYMENT_METHOD,
    allowAnyLocation: dto.allowAnyLocation ?? false,
    bank: { ...bank },
    photoUrl: dto.photoUrl ?? null,
  };
}

/** Personal values from the API (optional members arrive as "" or missing). */
export function toPersonalValues(api: EmployeePersonalApi): PersonalValues {
  return {
    dateOfBirth: api.dateOfBirth,
    maritalStatus: api.maritalStatus,
    nationality: api.nationality ?? '',
    nationalId: api.nationalId ?? '',
    personalEmail: api.personalEmail ?? '',
    phone: api.phone ?? '',
    alternatePhone: api.alternatePhone ?? '',
    address: {
      line1: api.address?.line1 ?? '',
      line2: api.address?.line2 ?? '',
      city: api.address?.city ?? '',
      state: api.address?.state ?? '',
      postalCode: api.address?.postalCode ?? '',
      country: api.address?.country ?? '',
    },
    emergencyContact: {
      name: api.emergencyContact?.name ?? '',
      relationship: api.emergencyContact?.relationship ?? '',
      phone: api.emergencyContact?.phone ?? '',
    },
  };
}

// ---- Error field names: the API reports paths such as "address.city"; the form uses flat keys ----

export const PERSONAL_FIELD_MAP: Record<string, string> = {
  'address.line1': 'addressLine1',
  'address.line2': 'addressLine2',
  'address.city': 'city',
  'address.state': 'state',
  'address.postalCode': 'postalCode',
  'address.country': 'country',
  'emergencyContact.name': 'emergencyName',
  'emergencyContact.relationship': 'emergencyRelationship',
  'emergencyContact.phone': 'emergencyPhone',
};

export const BANK_FIELD_MAP: Record<string, string> = {
  bankName: 'bankName',
  branchName: 'bankBranchName',
  accountName: 'bankAccountName',
  accountNumber: 'bankAccountNumber',
};

export const STATUS_FIELD_MAP: Record<string, string> = { status: 'employmentStatus' };

/** Renames field-error keys and prefixes the message with the part of the record that failed. */
export function describeFailure(
  error: AppError,
  label: string,
  fieldMap: Record<string, string> = {},
): AppError {
  const result: AppError = { ...error, message: `${label} not saved. ${error.message}` };
  if (error.fieldErrors) {
    result.fieldErrors = Object.fromEntries(
      Object.entries(error.fieldErrors).map(([key, message]) => [fieldMap[key] ?? key, message]),
    );
  }
  return result;
}

/** The API's 403 texts that refuse a changed payment method (own record, no employees:EditBank). */
const PAYMENT_METHOD_REFUSALS: readonly string[] = [
  OWN_PAYMENT_METHOD_MESSAGE,
  PAYMENT_METHOD_NEEDS_EDIT_BANK_MESSAGE,
];

/**
 * A refusal of the employment PUT. When the API refused the payment method (403 with one of its
 * two texts), the reason is also put on the `paymentMethod` field, so the form shows it there.
 * Anything else is returned as it is.
 */
export function employmentRefusal(error: AppError): AppError {
  if (error.code !== 'Forbidden' || !PAYMENT_METHOD_REFUSALS.includes(error.message)) {
    return error;
  }
  return { ...error, fieldErrors: { ...error.fieldErrors, paymentMethod: error.message } };
}

const blank = (value: unknown): unknown => (value === '' || value === undefined ? null : value);

/** Deep equality that treats "", null and undefined as the same "no value". */
export function sameValue(a: unknown, b: unknown): boolean {
  const x = blank(a);
  const y = blank(b);
  if (typeof x === 'object' && x !== null && typeof y === 'object' && y !== null) {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    return [...keys].every((k) =>
      sameValue((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]),
    );
  }
  return x === y;
}
