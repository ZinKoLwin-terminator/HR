import { Shift } from '../../../core/models/attendance.models';
import {
  CURRENT_EMPLOYMENT_STATUSES,
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  PaymentMethod,
} from '../../../core/models/employee.models';
import {
  ATTENDANCE_LOCATIONS,
  attendanceLocationHint,
} from '../../../core/utilities/attendance-location';
import {
  CASH_BANK_HINT,
  CASH_KEEPS_ACCOUNT_HINT,
  PAYMENT_METHOD_OPTIONS,
  bankAccountRequired,
} from '../../../core/utilities/payment-method';
import { FieldConfig, FieldOption, FormValues } from '../../../shared/components/crud/crud.models';
import { OrgLookups, employeeOptions, options } from '../../organization/organization-lookups';

export interface FormSection {
  id: string;
  title: string;
  description: string;
  icon: string;
  fields: FieldConfig[];
}

export interface EmployeeFormLookups {
  org: OrgLookups;
  shifts: Shift[];
}

const toOptions = (values: readonly string[]): FieldOption[] =>
  values.map((v) => ({ value: v, label: v }));

const GENDERS = toOptions(['Male', 'Female', 'Other']);
const MARITAL = toOptions(['Single', 'Married', 'Divorced', 'Widowed']);
const RELATIONSHIPS = toOptions([
  'Spouse',
  'Father',
  'Mother',
  'Sibling',
  'Child',
  'Friend',
  'Other',
]);

/** What the sections need to know about the employee being edited. */
export interface EmployeeSectionOptions {
  /**
   * The employee already has a bank account. There is no way to remove one, so its fields stay
   * required even with Cash (the account is kept on file and not paid into).
   */
  bankAccountOnFile?: boolean;
}

export function buildEmployeeSections(
  l: EmployeeFormLookups,
  { bankAccountOnFile: accountOnFile = false }: EmployeeSectionOptions = {},
): FormSection[] {
  const { org } = l;
  const people = org.employeeRecords.filter((e) =>
    CURRENT_EMPLOYMENT_STATUSES.includes(e.employmentStatus),
  );
  // Bank: the three account fields are required. Cash: all or nothing (see bankAccountRequired).
  const bankRequired = (v: FormValues): boolean =>
    bankAccountRequired(
      v['paymentMethod'] as PaymentMethod | null,
      {
        bankName: String(v['bankName'] ?? ''),
        accountName: String(v['bankAccountName'] ?? ''),
        accountNumber: String(v['bankAccountNumber'] ?? ''),
      },
      accountOnFile,
    );

  return [
    {
      id: 'personal',
      title: 'Personal information',
      description: 'Legal name and identity details.',
      icon: 'person',
      fields: [
        { key: 'firstName', label: 'First name', type: 'text', required: true, maxLength: 60 },
        { key: 'lastName', label: 'Last name', type: 'text', required: true, maxLength: 60 },
        {
          key: 'gender',
          label: 'Gender',
          type: 'select',
          display: 'segmented',
          required: true,
          options: () => GENDERS,
        },
        {
          key: 'dateOfBirth',
          label: 'Date of birth',
          type: 'date',
          required: true,
          notInFuture: true,
          minAge: 16,
          hint: 'Employees must be at least 16',
        },
        {
          key: 'maritalStatus',
          label: 'Marital status',
          type: 'select',
          required: true,
          options: () => MARITAL,
        },
        { key: 'nationality', label: 'Nationality', type: 'text', required: true, maxLength: 60 },
        {
          key: 'nationalId',
          label: 'National ID / passport no.',
          type: 'text',
          required: true,
          maxLength: 40,
          placeholder: 'e.g. 12/KaMaYa(N)123456',
          hint: 'NRC number, or passport number for foreign nationals',
          fullWidth: true,
        },
      ],
    },
    {
      id: 'contact',
      title: 'Contact information',
      description: 'How to reach the employee.',
      icon: 'contact_mail',
      fields: [
        {
          key: 'workEmail',
          label: 'Work email',
          type: 'email',
          required: true,
          maxLength: 120,
          placeholder: 'name@company.com',
        },
        {
          key: 'personalEmail',
          label: 'Personal email',
          type: 'email',
          maxLength: 120,
          placeholder: 'name@gmail.com',
        },
        {
          key: 'phone',
          label: 'Mobile phone',
          type: 'tel',
          required: true,
          placeholder: '+95 9 …',
          hint: 'e.g. +95 9 123 456 789',
        },
        { key: 'alternatePhone', label: 'Alternate phone', type: 'tel', placeholder: '+95 9 …' },
      ],
    },
    {
      id: 'address',
      title: 'Address',
      description: 'Where the employee lives now.',
      icon: 'home',
      fields: [
        {
          key: 'addressLine1',
          label: 'Address line 1',
          type: 'text',
          required: true,
          maxLength: 120,
          placeholder: 'House no., street',
          fullWidth: true,
        },
        {
          key: 'addressLine2',
          label: 'Address line 2',
          type: 'text',
          maxLength: 120,
          placeholder: 'Ward, township',
          fullWidth: true,
        },
        { key: 'city', label: 'City', type: 'text', required: true, maxLength: 60 },
        { key: 'state', label: 'State / region', type: 'text', maxLength: 60 },
        { key: 'postalCode', label: 'Postal code', type: 'text', maxLength: 12 },
        { key: 'country', label: 'Country', type: 'text', required: true, maxLength: 60 },
      ],
    },
    {
      id: 'emergency',
      title: 'Emergency contact',
      description: 'Who to call if something happens at work.',
      icon: 'emergency',
      fields: [
        {
          key: 'emergencyName',
          label: 'Full name',
          type: 'text',
          required: true,
          maxLength: 80,
        },
        {
          key: 'emergencyRelationship',
          label: 'Relationship',
          type: 'select',
          required: true,
          options: () => RELATIONSHIPS,
        },
        {
          key: 'emergencyPhone',
          label: 'Phone',
          type: 'tel',
          required: true,
          placeholder: '+95 9 …',
        },
      ],
    },
    {
      id: 'employment',
      title: 'Employment',
      description: 'Contract type, status, start date and probation.',
      icon: 'work_history',
      fields: [
        {
          key: 'employeeCode',
          label: 'Employee code',
          type: 'text',
          required: true,
          pattern: 'code',
          maxLength: 12,
          lockedOnEdit: true,
          hint: 'Suggested automatically',
        },
        { key: 'joiningDate', label: 'Joining date', type: 'date', required: true },
        {
          key: 'employmentType',
          label: 'Employment type',
          type: 'select',
          display: 'segmented',
          fullWidth: true,
          required: true,
          options: () => toOptions(EMPLOYMENT_TYPES),
        },
        {
          key: 'employmentStatus',
          label: 'Employment status',
          type: 'select',
          required: true,
          options: () => toOptions(EMPLOYMENT_STATUSES),
        },
        { key: 'probationEndDate', label: 'Probation end date', type: 'date' },
        {
          key: 'exitDate',
          label: 'Exit date',
          type: 'date',
          hint: 'Required for resigned or terminated employees',
        },
        {
          key: 'shiftId',
          label: 'Work shift',
          type: 'select',
          nullable: true,
          options: () =>
            options(
              l.shifts.filter((s) => s.status === 'Active'),
              (s) => `${s.name} (${s.startTime}–${s.endTime})`,
            ),
        },
      ],
    },
    {
      id: 'organization',
      title: 'Organization assignment',
      description: 'Where the employee sits in the company.',
      icon: 'corporate_fare',
      fields: [
        {
          key: 'companyId',
          label: 'Company',
          type: 'select',
          required: true,
          options: () => options(org.companies, (c) => c.name),
        },
        {
          key: 'branchId',
          label: 'Branch',
          type: 'select',
          required: true,
          dependsOn: 'companyId',
          emptyPlaceholder: 'Choose a company first',
          options: (v) =>
            options(
              org.branches.filter((b) => b.companyId === v['companyId']),
              (b) => b.name,
            ),
        },
        {
          key: 'departmentId',
          label: 'Department',
          type: 'select',
          required: true,
          dependsOn: 'branchId',
          emptyPlaceholder: 'Choose a branch first',
          options: (v) =>
            options(
              org.departments.filter((d) => d.branchId === v['branchId']),
              (d) => d.name,
            ),
        },
        {
          key: 'sectionId',
          label: 'Section',
          type: 'select',
          nullable: true,
          dependsOn: 'departmentId',
          emptyPlaceholder: 'Choose a department first',
          options: (v) =>
            options(
              org.sections.filter((s) => s.departmentId === v['departmentId']),
              (s) => s.name,
            ),
        },
        {
          key: 'positionId',
          label: 'Position',
          type: 'select',
          required: true,
          dependsOn: 'departmentId',
          emptyPlaceholder: 'Choose a department first',
          options: (v) =>
            options(
              org.positions.filter((p) => p.departmentId === v['departmentId']),
              (p) => p.title,
            ),
        },
        {
          key: 'jobGradeId',
          label: 'Job grade',
          type: 'select',
          required: true,
          hint: 'Defaults from the chosen position',
          options: () => options(org.grades, (g) => `${g.code} · ${g.name}`),
        },
        {
          key: 'managerId',
          label: 'Reports to',
          type: 'select',
          nullable: true,
          options: (_v, { id }) => employeeOptions(people.filter((e) => e.id !== id)),
        },
        {
          key: 'attendanceLocation',
          label: 'Check-in place',
          type: 'select',
          display: 'segmented',
          fullWidth: true,
          options: () => [...ATTENDANCE_LOCATIONS],
          hintFor: (v) => attendanceLocationHint(v['attendanceLocation']),
        },
      ],
    },
    {
      // Id kept as `bank`: the page anchors (#sec-bank) and tests rely on it.
      id: 'bank',
      title: 'Salary payment',
      description: 'How salary is paid, and the bank account to pay into (sample data only).',
      icon: 'account_balance',
      fields: [
        {
          key: 'paymentMethod',
          label: 'Payment method',
          type: 'select',
          display: 'segmented',
          required: true,
          fullWidth: true,
          options: () => [...PAYMENT_METHOD_OPTIONS],
          hintFor: (v) =>
            v['paymentMethod'] === 'Cash'
              ? 'Salary is paid in cash; payslips show no bank account.'
              : "Salary is paid into the employee's bank account.",
        },
        {
          key: 'bankName',
          label: 'Bank name',
          type: 'text',
          requiredWhen: bankRequired,
          maxLength: 60,
          placeholder: 'e.g. KBZ Bank',
          hintFor: (v) =>
            v['paymentMethod'] !== 'Cash'
              ? undefined
              : accountOnFile
                ? CASH_KEEPS_ACCOUNT_HINT
                : CASH_BANK_HINT,
        },
        { key: 'bankBranchName', label: 'Bank branch', type: 'text', maxLength: 60 },
        {
          key: 'bankAccountName',
          label: 'Account holder name',
          type: 'text',
          requiredWhen: bankRequired,
          maxLength: 80,
          placeholder: 'As shown on the bank book',
        },
        {
          key: 'bankAccountNumber',
          label: 'Account number',
          type: 'text',
          requiredWhen: bankRequired,
          pattern: 'digits',
          minLength: 8,
          maxLength: 20,
          placeholder: '000000000000',
          hint: 'Digits only, 8–20 characters',
        },
      ],
    },
  ];
}
