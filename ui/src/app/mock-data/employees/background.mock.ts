import {
  CheckInPermission,
  FamilyMember,
  FamilyRelationship,
  Qualification,
  QualificationType,
  WorkExperience,
} from '../../core/models/employee-background.models';

type Saved<T extends { id: number | null }> = Omit<T, 'id'> & { id: number };

/** One employee's background as the mock stores it. */
export interface MockEmployeeBackground {
  employeeId: number;
  family: Saved<FamilyMember>[];
  workExperience: Saved<WorkExperience>[];
  qualifications: Saved<Qualification>[];
  checkInPermissions: Saved<CheckInPermission>[];
  /** Raised on every save; part of the version token. */
  revision: number;
}

/*
 * FICTIONAL sample background for the first ten sample employees. Every person, company and
 * school below is invented ("Example", "Sample"), and the phone numbers are placeholder zeros.
 * Earlier jobs end before the employee's sample joining date.
 */

let familyId = 0;
let jobId = 0;
let qualificationId = 0;

const fam = (
  name: string,
  relationship: FamilyRelationship,
  dateOfBirth: string | null,
  extra: Partial<Omit<FamilyMember, 'id'>> = {},
): Saved<FamilyMember> => ({
  id: ++familyId,
  name,
  relationship,
  dateOfBirth,
  occupation: '',
  phone: '',
  isDependent: false,
  ...extra,
});

const job = (
  companyName: string,
  jobTitle: string,
  startDate: string,
  endDate: string | null,
  extra: Partial<Omit<WorkExperience, 'id'>> = {},
): Saved<WorkExperience> => ({
  id: ++jobId,
  companyName,
  jobTitle,
  startDate,
  endDate,
  responsibilities: '',
  reasonForLeaving: '',
  ...extra,
});

const qual = (
  type: QualificationType,
  name: string,
  institution: string,
  yearCompleted: number | null,
  extra: Partial<Omit<Qualification, 'id'>> = {},
): Saved<Qualification> => ({
  id: ++qualificationId,
  type,
  name,
  institution,
  fieldOfStudy: '',
  yearCompleted,
  grade: '',
  ...extra,
});

const bg = (
  employeeId: number,
  family: Saved<FamilyMember>[],
  workExperience: Saved<WorkExperience>[],
  qualifications: Saved<Qualification>[],
): MockEmployeeBackground => ({
  employeeId,
  family,
  workExperience,
  qualifications,
  checkInPermissions: [],
  revision: 1,
});

export const MOCK_EMPLOYEE_BACKGROUND: readonly MockEmployeeBackground[] = [
  bg(
    1,
    [
      fam('Sample Spouse One', 'Spouse', '1979-04-18', {
        occupation: 'Architect',
        phone: '+95 9 000 000 101',
      }),
      fam('Sample Child One', 'Child', '2008-09-02', { isDependent: true }),
      fam('Sample Child Two', 'Child', '2012-01-25', { isDependent: true }),
    ],
    [
      job('Example Holdings Ltd.', 'General Manager', '2006-02-01', '2014-02-28', {
        responsibilities: 'Ran daily operations of a sample trading business.',
        reasonForLeaving: 'Joined to lead a new company.',
      }),
      job('Example Trading Co.', 'Operations Manager', '2001-06-01', '2006-01-15'),
    ],
    [
      qual('Degree', 'MBA (sample)', 'Example Business School', 2005, {
        fieldOfStudy: 'Business Administration',
      }),
      qual('Degree', 'B.Com. (sample)', 'Sample State University', 2000, { grade: 'Credit' }),
    ],
  ),
  bg(
    2,
    [
      fam('Sample Mother Two', 'Mother', '1958-11-30', { isDependent: true }),
      fam('Sample Sibling Two', 'Sibling', '1992-07-14', { occupation: 'Pharmacist' }),
    ],
    [
      job('Example Garments Ltd.', 'HR Officer', '2010-03-01', '2015-05-20', {
        reasonForLeaving: 'Career growth.',
      }),
    ],
    [
      qual('Degree', 'B.A. Psychology (sample)', 'Sample State University', 2009),
      qual('Certificate', 'Certificate in HR Practice (sample)', 'Example HR Institute', 2013),
    ],
  ),
  bg(
    3,
    [fam('Sample Spouse Three', 'Spouse', '1988-03-09', { occupation: 'Nurse' })],
    [
      job('Example Software House', 'Software Engineer', '2011-08-01', '2015-08-31', {
        responsibilities: 'Built internal tools for sample clients.',
      }),
    ],
    [
      qual(
        'Degree',
        'B.E. Computer Engineering (sample)',
        'Example Technological University',
        2011,
        {
          fieldOfStudy: 'Computer Engineering',
        },
      ),
      qual('Training', 'Cloud fundamentals course (sample)', 'Example Online Academy', 2019),
    ],
  ),
  bg(
    4,
    [fam('Sample Father Four', 'Father', '1955-06-21', { isDependent: true })],
    [job('Example Accounting Firm', 'Junior Accountant', '2012-01-09', '2015-12-18')],
    [
      qual('Diploma', 'Diploma in Accounting (sample)', 'Example Commerce College', 2011, {
        grade: 'Distinction',
      }),
    ],
  ),
  bg(
    5,
    [
      fam('Sample Spouse Five', 'Spouse', '1986-12-02', { phone: '+95 9 000 000 105' }),
      fam('Sample Child Five', 'Child', '2017-05-11', { isDependent: true }),
    ],
    [
      job('Example Logistics Pte. Ltd.', 'Warehouse Supervisor', '2012-04-02', '2018-03-30', {
        reasonForLeaving: 'Relocated.',
      }),
    ],
    [qual('Degree', 'B.Sc. Logistics (sample)', 'Example Polytechnic', 2011)],
  ),
  bg(
    6,
    [],
    [job('Example Bank Ltd.', 'Teller', '2013-06-03', '2017-01-31')],
    [
      qual('Degree', 'B.Econ. (sample)', 'Sample Institute of Economics', 2012, {
        fieldOfStudy: 'Economics',
      }),
    ],
  ),
  bg(
    7,
    [fam('Sample Sibling Seven', 'Sibling', '1995-02-17', { occupation: 'Student' })],
    [],
    [qual('Certificate', 'Sales skills certificate (sample)', 'Example Training Centre', 2016)],
  ),
  bg(
    8,
    [
      fam('Sample Spouse Eight', 'Spouse', '1989-10-05', { occupation: 'Engineer' }),
      fam('Sample Child Eight', 'Child', '2020-08-19', { isDependent: true }),
    ],
    [
      job('Example Media Group', 'Marketing Assistant', '2014-07-01', '2016-06-30'),
      job('Example Retail Ltd.', 'Marketing Executive', '2016-07-11', '2018-10-26', {
        responsibilities: 'Planned sample campaigns and social media posts.',
      }),
    ],
    [qual('Degree', 'B.B.A. Marketing (sample)', 'Example Business School', 2014)],
  ),
  bg(
    9,
    [fam('Sample Mother Nine', 'Mother', '1960-01-12')],
    [job('Example Engineering Works', 'Site Engineer', '2010-09-01', '2016-07-29')],
    [
      qual('Degree', 'B.E. Civil (sample)', 'Example Technological University', 2010),
      qual('Training', 'Workplace safety training (sample)', 'Example Safety Council', 2015),
    ],
  ),
  bg(
    10,
    [fam('Sample Other Ten', 'Other', null, { occupation: 'Guardian' })],
    [job('Example Clinic', 'Receptionist', '2016-02-01', '2019-02-28')],
    [
      qual(
        'Diploma',
        'Diploma in Office Administration (sample)',
        'Example Commerce College',
        2015,
      ),
    ],
  ),
];
