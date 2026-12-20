import {
  CheckInPermission,
  EmployeeBackgroundUpdate,
  FamilyMember,
  Qualification,
  WorkExperience,
} from '../models/employee-background.models';
import {
  isIsoDate,
  isOwnBackground,
  normalizeBackground,
  validateBackground,
} from './employee-background';

const TODAY = '2026-06-15';

const member = (changes: Partial<FamilyMember> = {}): FamilyMember => ({
  id: null,
  name: 'Sample Spouse',
  relationship: 'Spouse',
  dateOfBirth: '1990-05-01',
  occupation: 'Teacher',
  phone: '+95 9 123 4567',
  isDependent: true,
  ...changes,
});

const job = (changes: Partial<WorkExperience> = {}): WorkExperience => ({
  id: null,
  companyName: 'Example Trading Co.',
  jobTitle: 'Clerk',
  startDate: '2015-01-01',
  endDate: '2018-06-30',
  responsibilities: '',
  reasonForLeaving: '',
  ...changes,
});

const qualification = (changes: Partial<Qualification> = {}): Qualification => ({
  id: null,
  type: 'Degree',
  name: 'B.Sc. (Sample)',
  institution: 'Sample State University',
  fieldOfStudy: '',
  yearCompleted: 2012,
  grade: '',
  ...changes,
});

const background = (changes: Partial<EmployeeBackgroundUpdate> = {}): EmployeeBackgroundUpdate => ({
  family: [],
  workExperience: [],
  qualifications: [],
  checkInPermissions: [],
  version: null,
  ...changes,
});

describe('employee background rules', () => {
  it('accepts valid rows and empty lists', () => {
    expect(validateBackground(background(), TODAY)).toEqual({});
    expect(
      validateBackground(
        background({
          family: [member(), member({ dateOfBirth: null, phone: '', occupation: '' })],
          workExperience: [job(), job({ endDate: null })],
          qualifications: [qualification(), qualification({ yearCompleted: null })],
        }),
        TODAY,
      ),
    ).toEqual({});
  });

  it('keys family errors by zero-based row index', () => {
    const errors = validateBackground(
      background({
        family: [
          member(),
          member({
            name: '',
            relationship: 'Cousin' as FamilyMember['relationship'],
            dateOfBirth: '2026-06-16',
            occupation: 'x'.repeat(81),
            phone: 'abc',
          }),
        ],
      }),
      TODAY,
    );
    expect(errors).toEqual({
      'family.1.name': 'Name is required.',
      'family.1.relationship': 'Choose a relationship.',
      'family.1.dateOfBirth': 'Date of birth cannot be in the future.',
      'family.1.occupation': 'Occupation cannot exceed 80 characters.',
      'family.1.phone': 'Enter a valid phone number.',
    });
  });

  it('checks name and phone length limits', () => {
    const errors = validateBackground(
      background({ family: [member({ name: 'x'.repeat(81), phone: '1'.repeat(26) })] }),
      TODAY,
    );
    expect(errors['family.0.name']).toBe('Name cannot exceed 80 characters.');
    expect(errors['family.0.phone']).toBe('Phone cannot exceed 25 characters.');
  });

  it('checks work experience dates', () => {
    const errors = validateBackground(
      background({
        workExperience: [
          job({ startDate: '2019-01-01', endDate: '2018-12-31' }),
          job({ startDate: '2026-07-01', endDate: null }),
          job({ startDate: '', endDate: '2027-01-01' }),
          job({ startDate: '2019-02-30' }),
        ],
      }),
      TODAY,
    );
    expect(errors).toEqual({
      'workExperience.0.endDate': 'End date cannot be before the start date.',
      'workExperience.1.startDate': 'Start date cannot be in the future.',
      'workExperience.2.startDate': 'Start date is required.',
      'workExperience.2.endDate': 'End date cannot be in the future.',
      'workExperience.3.startDate': 'Start date is not a valid date.',
    });
  });

  it('accepts a job that starts and ends on the same day, today included', () => {
    expect(
      validateBackground(
        background({ workExperience: [job({ startDate: TODAY, endDate: TODAY })] }),
        TODAY,
      ),
    ).toEqual({});
  });

  it('checks the required work experience texts and their limits', () => {
    const errors = validateBackground(
      background({
        workExperience: [
          job({
            companyName: '',
            jobTitle: 'x'.repeat(101),
            responsibilities: 'x'.repeat(1001),
            reasonForLeaving: 'x'.repeat(301),
          }),
        ],
      }),
      TODAY,
    );
    expect(errors).toEqual({
      'workExperience.0.companyName': 'Company is required.',
      'workExperience.0.jobTitle': 'Job title cannot exceed 100 characters.',
      'workExperience.0.responsibilities': 'Responsibilities cannot exceed 1000 characters.',
      'workExperience.0.reasonForLeaving': 'Reason for leaving cannot exceed 300 characters.',
    });
  });

  it('checks qualifications, year completed from 1900 to the current year', () => {
    const errors = validateBackground(
      background({
        qualifications: [
          qualification({ yearCompleted: 1900 }),
          qualification({ yearCompleted: 2026 }),
          qualification({ yearCompleted: 1899 }),
          qualification({ yearCompleted: 2027 }),
          qualification({ yearCompleted: 2010.5 }),
          qualification({
            type: 'PhD' as Qualification['type'],
            name: '',
            institution: '',
            fieldOfStudy: 'x'.repeat(101),
            grade: 'x'.repeat(41),
          }),
        ],
      }),
      TODAY,
    );
    const range = 'Year completed must be between 1900 and 2026.';
    expect(errors).toEqual({
      'qualifications.2.yearCompleted': range,
      'qualifications.3.yearCompleted': range,
      'qualifications.4.yearCompleted': range,
      'qualifications.5.type': 'Choose a qualification type.',
      'qualifications.5.name': 'Qualification name is required.',
      'qualifications.5.institution': 'Institution is required.',
      'qualifications.5.fieldOfStudy': 'Field of study cannot exceed 100 characters.',
      'qualifications.5.grade': 'Grade cannot exceed 40 characters.',
    });
  });

  it('allows at most 20 rows per list', () => {
    const twenty = background({ family: Array.from({ length: 20 }, () => member()) });
    expect(validateBackground(twenty, TODAY)).toEqual({});
    const errors = validateBackground(
      background({
        family: Array.from({ length: 21 }, () => member()),
        workExperience: Array.from({ length: 21 }, () => job()),
        qualifications: Array.from({ length: 21 }, () => qualification()),
      }),
      TODAY,
    );
    expect(errors['family']).toBe('Add at most 20 family members.');
    expect(errors['workExperience']).toBe('Add at most 20 work experience entries.');
    expect(errors['qualifications']).toBe('Add at most 20 qualifications.');
  });
});

describe('normalizeBackground', () => {
  it('trims text and turns blank dates into null', () => {
    const result = normalizeBackground(
      background({
        family: [member({ name: '  Sample  ', dateOfBirth: '', phone: ' 0912345678 ' })],
        workExperience: [job({ companyName: ' Example ', endDate: '  ' })],
        qualifications: [qualification({ institution: ' Sample Institute ', grade: ' A ' })],
        checkInPermissions: [],
        version: 'v1',
      }),
    );
    expect(result.family[0]).toMatchObject({
      name: 'Sample',
      dateOfBirth: null,
      phone: '0912345678',
    });
    expect(result.workExperience[0]).toMatchObject({ companyName: 'Example', endDate: null });
    expect(result.qualifications[0]).toMatchObject({ institution: 'Sample Institute', grade: 'A' });
    expect(result.version).toBe('v1');
  });
});

describe('validateBackground: check-in permissions', () => {
  const permission = (changes: Partial<CheckInPermission> = {}): CheckInPermission => ({
    id: null,
    branchId: 3,
    dateFrom: '2026-11-10',
    dateTo: '2026-11-14',
    reason: '',
    ...changes,
  });
  const check = (rows: CheckInPermission[]) =>
    validateBackground(background({ checkInPermissions: rows }), TODAY);

  it('accepts a future period, at a branch or anywhere (no branch)', () => {
    expect(
      check([permission(), permission({ branchId: null }), permission({ dateTo: '2026-11-10' })]),
    ).toEqual({});
  });

  it('needs both dates, in order, and a sane branch and reason', () => {
    expect(
      check([
        permission({ dateFrom: '', dateTo: '' }),
        permission({ dateFrom: '2026-11-14', dateTo: '2026-11-10' }),
        permission({ branchId: 0, reason: 'x'.repeat(201) }),
        permission({ dateFrom: '2026-13-40' }),
      ]),
    ).toEqual({
      'checkInPermissions.0.dateFrom': 'From date is required.',
      'checkInPermissions.0.dateTo': 'To date is required.',
      'checkInPermissions.1.dateTo': 'To date cannot be before the from date.',
      'checkInPermissions.2.branchId': 'Choose a branch, or leave it empty for any place.',
      'checkInPermissions.2.reason': 'Reason cannot exceed 200 characters.',
      'checkInPermissions.3.dateFrom': 'From date is not a valid date.',
    });
  });

  it('allows at most 20 permissions and trims their texts', () => {
    expect(check(Array.from({ length: 21 }, () => permission()))['checkInPermissions']).toBe(
      'Add at most 20 check-in permissions.',
    );
    const [row] = normalizeBackground(
      background({
        checkInPermissions: [permission({ reason: '  Cover  ', dateFrom: ' 2026-11-10 ' })],
      }),
    ).checkInPermissions;
    expect(row).toMatchObject({ reason: 'Cover', dateFrom: '2026-11-10' });
  });
});

describe('isIsoDate', () => {
  it('accepts real calendar days only', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2023-02-29')).toBe(false);
    expect(isIsoDate('15/06/2026')).toBe(false);
  });
});

describe('isOwnBackground', () => {
  it('is true only for the signed-in user own employee record', () => {
    expect(isOwnBackground(7, 7)).toBe(true);
    expect(isOwnBackground(7, 8)).toBe(false);
    // An account without a linked employee owns no record.
    expect(isOwnBackground(7, null)).toBe(false);
    expect(isOwnBackground(0, 0)).toBe(false);
  });
});
