import { CreateModel } from '../../../core/models/common.models';
import {
  Employee,
  EmploymentStatus,
  EmploymentType,
  Gender,
  MaritalStatus,
  PaymentMethod,
  fullName,
} from '../../../core/models/employee.models';
import {
  DEFAULT_ATTENDANCE_LOCATION,
  allowsAnyLocation,
  attendanceLocationOf,
} from '../../../core/utilities/attendance-location';
import { DEFAULT_PAYMENT_METHOD } from '../../../core/utilities/payment-method';
import { FormValues } from '../../../shared/components/crud/crud.models';
import { addMonths, todayIso } from '../../../shared/utilities/date.util';

/** Employee → flat form values (the form uses flat keys; the model nests address/bank/etc.). */
export function toFormValues(employee: Employee | null, suggestedCode: string | null): FormValues {
  if (!employee) {
    const today = todayIso();
    return {
      employeeCode: suggestedCode ?? '',
      nationality: 'Myanmar',
      country: 'Myanmar',
      employmentType: 'Full-time',
      employmentStatus: 'Probation',
      joiningDate: today,
      probationEndDate: addMonths(today, 3),
      paymentMethod: DEFAULT_PAYMENT_METHOD,
      attendanceLocation: DEFAULT_ATTENDANCE_LOCATION,
    };
  }
  return {
    fullName: fullName(employee),
    gender: employee.gender,
    dateOfBirth: employee.dateOfBirth,
    maritalStatus: employee.maritalStatus,
    nationality: employee.nationality,
    nationalId: employee.nationalId,
    workEmail: employee.workEmail,
    personalEmail: employee.personalEmail,
    phone: employee.phone,
    alternatePhone: employee.alternatePhone,
    addressLine1: employee.address.line1,
    addressLine2: employee.address.line2,
    city: employee.address.city,
    state: employee.address.state,
    postalCode: employee.address.postalCode,
    country: employee.address.country,
    emergencyName: employee.emergencyContact.name,
    emergencyRelationship: employee.emergencyContact.relationship,
    emergencyPhone: employee.emergencyContact.phone,
    employeeCode: employee.employeeCode,
    employmentType: employee.employmentType,
    employmentStatus: employee.employmentStatus,
    joiningDate: employee.joiningDate,
    probationEndDate: employee.probationEndDate ?? '',
    exitDate: employee.exitDate ?? '',
    companyId: employee.companyId,
    branchId: employee.branchId,
    departmentId: employee.departmentId,
    sectionId: employee.sectionId,
    positionId: employee.positionId,
    jobGradeId: employee.jobGradeId,
    managerId: employee.managerId,
    shiftId: employee.shiftId,
    paymentMethod: employee.paymentMethod ?? DEFAULT_PAYMENT_METHOD,
    attendanceLocation: attendanceLocationOf(employee.allowAnyLocation),
    bankName: employee.bank.bankName,
    bankBranchName: employee.bank.branchName,
    bankAccountName: employee.bank.accountName,
    bankAccountNumber: employee.bank.accountNumber,
  };
}

const text = (value: unknown): string => String(value ?? '').trim();
const optionalText = (value: unknown): string | null => text(value) || null;
const id = (value: unknown): number => Number(value);
const optionalId = (value: unknown): number | null =>
  value === null || value === undefined || value === '' ? null : Number(value);

/**
 * The form asks for one Full name; the record keeps first and last name. The last word is the last
 * name, the rest the first name. A single word is the first name and the last name stays empty.
 */
export function splitFullName(name: string): { firstName: string; lastName: string } {
  const cut = name.lastIndexOf(' ');
  if (cut < 0) return { firstName: name, lastName: '' };
  return { firstName: name.slice(0, cut).trim(), lastName: name.slice(cut + 1) };
}

/** Flat form values → employee model. */
export function toEmployeeModel(v: FormValues, photoUrl: string | null): CreateModel<Employee> {
  return {
    employeeCode: text(v['employeeCode']),
    ...splitFullName(text(v['fullName'])),
    gender: v['gender'] as Gender,
    dateOfBirth: text(v['dateOfBirth']),
    maritalStatus: v['maritalStatus'] as MaritalStatus,
    nationality: text(v['nationality']),
    nationalId: text(v['nationalId']),
    workEmail: text(v['workEmail']),
    personalEmail: text(v['personalEmail']),
    phone: text(v['phone']),
    alternatePhone: text(v['alternatePhone']),
    address: {
      line1: text(v['addressLine1']),
      line2: text(v['addressLine2']),
      city: text(v['city']),
      state: text(v['state']),
      postalCode: text(v['postalCode']),
      country: text(v['country']),
    },
    emergencyContact: {
      name: text(v['emergencyName']),
      relationship: text(v['emergencyRelationship']),
      phone: text(v['emergencyPhone']),
    },
    companyId: id(v['companyId']),
    branchId: id(v['branchId']),
    departmentId: id(v['departmentId']),
    sectionId: optionalId(v['sectionId']),
    positionId: id(v['positionId']),
    jobGradeId: id(v['jobGradeId']),
    managerId: optionalId(v['managerId']),
    shiftId: optionalId(v['shiftId']),
    employmentType: v['employmentType'] as EmploymentType,
    employmentStatus: v['employmentStatus'] as EmploymentStatus,
    joiningDate: text(v['joiningDate']),
    probationEndDate: optionalText(v['probationEndDate']),
    exitDate: optionalText(v['exitDate']),
    paymentMethod: v['paymentMethod'] as PaymentMethod,
    allowAnyLocation: allowsAnyLocation(v['attendanceLocation']),
    bank: {
      bankName: text(v['bankName']),
      branchName: text(v['bankBranchName']),
      accountName: text(v['bankAccountName']),
      accountNumber: text(v['bankAccountNumber']),
    },
    photoUrl,
  };
}
