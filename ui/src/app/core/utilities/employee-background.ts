import {
  BACKGROUND_LIST_KEYS,
  BACKGROUND_MAX_LENGTH,
  BACKGROUND_MAX_ROWS,
  BackgroundListKey,
  CheckInPermission,
  EmployeeBackgroundUpdate,
  FAMILY_RELATIONSHIPS,
  FamilyMember,
  QUALIFICATION_MIN_YEAR,
  QUALIFICATION_TYPES,
  Qualification,
  WorkExperience,
} from '../models/employee-background.models';

/**
 * EMPLOYEE BACKGROUND RULES, the twin of the API's `EmployeeBackgroundRules` (the mock enforces
 * them, the form shows the same limits). Errors are keyed like the API's: `family.0.name`,
 * `workExperience.1.endDate`, `qualifications.0.yearCompleted` (zero-based row index), and the list
 * name itself (`family`) when a list is too long.
 */

/** The same deliberately loose check as the API's `OptionalPhone` rule. */
const PHONE_PATTERN = /^\+?[0-9][0-9\s-]{6,18}[0-9]$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Plural noun of each list, for the "at most 20" message. */
const LIST_NOUNS: Record<BackgroundListKey, string> = {
  family: 'family members',
  workExperience: 'work experience entries',
  qualifications: 'qualifications',
  checkInPermissions: 'check-in permissions',
};

/**
 * True when the background belongs to the signed-in user's own employee record: the API refuses to
 * save it (403), whatever the role. An account without a linked employee (null, or the 0
 * placeholder) owns no record.
 */
export function isOwnBackground(employeeId: number, signedInEmployeeId: number | null): boolean {
  return signedInEmployeeId !== null && signedInEmployeeId > 0 && signedInEmployeeId === employeeId;
}

/** True for a real calendar day written yyyy-MM-dd. */
export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

const trim = (value: string | null | undefined): string => (value ?? '').trim();
const dateOrNull = (value: string | null | undefined): string | null => trim(value) || null;

/** Trims every text and turns a blank date into null (what the API stores). Ids are kept. */
export function normalizeBackground(
  background: EmployeeBackgroundUpdate,
): EmployeeBackgroundUpdate {
  return {
    family: background.family.map((f): FamilyMember => ({
      id: f.id ?? null,
      name: trim(f.name),
      relationship: f.relationship,
      dateOfBirth: dateOrNull(f.dateOfBirth),
      occupation: trim(f.occupation),
      phone: trim(f.phone),
      isDependent: f.isDependent === true,
    })),
    workExperience: background.workExperience.map((w): WorkExperience => ({
      id: w.id ?? null,
      companyName: trim(w.companyName),
      jobTitle: trim(w.jobTitle),
      startDate: trim(w.startDate),
      endDate: dateOrNull(w.endDate),
      responsibilities: trim(w.responsibilities),
      reasonForLeaving: trim(w.reasonForLeaving),
    })),
    qualifications: background.qualifications.map((q): Qualification => ({
      id: q.id ?? null,
      type: q.type,
      name: trim(q.name),
      institution: trim(q.institution),
      fieldOfStudy: trim(q.fieldOfStudy),
      yearCompleted: q.yearCompleted ?? null,
      grade: trim(q.grade),
    })),
    checkInPermissions: (background.checkInPermissions ?? []).map((c): CheckInPermission => ({
      id: c.id ?? null,
      branchId: c.branchId ?? null,
      dateFrom: trim(c.dateFrom),
      dateTo: trim(c.dateTo),
      reason: trim(c.reason),
    })),
    version: background.version ?? null,
  };
}

/**
 * Messages by field (`family.0.name`, ...); empty when the background is valid. Pass a NORMALIZED
 * background (see {@link normalizeBackground}). `today` is yyyy-MM-dd: no date may be after it and
 * no qualification completed after its year.
 */
export function validateBackground(
  background: EmployeeBackgroundUpdate,
  today: string,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const fail = (key: string, message: string) => (errors[key] ??= message);

  /** Required and/or longest-text checks of one text field. */
  const text = (key: string, value: string, label: string, max: number, required = false) => {
    if (required && value === '') fail(key, `${label} is required.`);
    else if (value.length > max) fail(key, `${label} cannot exceed ${max} characters.`);
  };
  /** A date that, when given, must be real and not after today. */
  const pastDate = (key: string, value: string | null, label: string, required = false) => {
    if (value === null || value === '') {
      if (required) fail(key, `${label} is required.`);
      return false;
    }
    if (!isIsoDate(value)) {
      fail(key, `${label} is not a valid date.`);
      return false;
    }
    if (value > today) fail(key, `${label} cannot be in the future.`);
    return true;
  };

  for (const list of BACKGROUND_LIST_KEYS) {
    if ((background[list] ?? []).length > BACKGROUND_MAX_ROWS) {
      fail(list, `Add at most ${BACKGROUND_MAX_ROWS} ${LIST_NOUNS[list]}.`);
    }
  }

  const fm = BACKGROUND_MAX_LENGTH.family;
  background.family.forEach((f, i) => {
    const at = (field: string) => `family.${i}.${field}`;
    text(at('name'), f.name, 'Name', fm.name, true);
    if (!FAMILY_RELATIONSHIPS.includes(f.relationship)) {
      fail(at('relationship'), 'Choose a relationship.');
    }
    pastDate(at('dateOfBirth'), f.dateOfBirth, 'Date of birth');
    text(at('occupation'), f.occupation, 'Occupation', fm.occupation);
    text(at('phone'), f.phone, 'Phone', fm.phone);
    if (f.phone !== '' && f.phone.length <= fm.phone && !PHONE_PATTERN.test(f.phone)) {
      fail(at('phone'), 'Enter a valid phone number.');
    }
  });

  const wm = BACKGROUND_MAX_LENGTH.workExperience;
  background.workExperience.forEach((w, i) => {
    const at = (field: string) => `workExperience.${i}.${field}`;
    text(at('companyName'), w.companyName, 'Company', wm.companyName, true);
    text(at('jobTitle'), w.jobTitle, 'Job title', wm.jobTitle, true);
    const startValid = pastDate(at('startDate'), w.startDate, 'Start date', true);
    if (pastDate(at('endDate'), w.endDate, 'End date') && startValid && w.endDate! < w.startDate) {
      fail(at('endDate'), 'End date cannot be before the start date.');
    }
    text(at('responsibilities'), w.responsibilities, 'Responsibilities', wm.responsibilities);
    text(at('reasonForLeaving'), w.reasonForLeaving, 'Reason for leaving', wm.reasonForLeaving);
  });

  const qm = BACKGROUND_MAX_LENGTH.qualifications;
  const lastYear = Number(today.slice(0, 4));
  background.qualifications.forEach((q, i) => {
    const at = (field: string) => `qualifications.${i}.${field}`;
    if (!QUALIFICATION_TYPES.includes(q.type)) {
      fail(at('type'), 'Choose a qualification type.');
    }
    text(at('name'), q.name, 'Qualification name', qm.name, true);
    text(at('institution'), q.institution, 'Institution', qm.institution, true);
    text(at('fieldOfStudy'), q.fieldOfStudy, 'Field of study', qm.fieldOfStudy);
    const year = q.yearCompleted;
    if (
      year !== null &&
      (!Number.isInteger(year) || year < QUALIFICATION_MIN_YEAR || year > lastYear)
    ) {
      fail(
        at('yearCompleted'),
        `Year completed must be between ${QUALIFICATION_MIN_YEAR} and ${lastYear}.`,
      );
    }
    text(at('grade'), q.grade, 'Grade', qm.grade);
  });

  // A check-in permission is for a period, so (unlike the other dates) the future is allowed.
  const cm = BACKGROUND_MAX_LENGTH.checkInPermissions;
  (background.checkInPermissions ?? []).forEach((c, i) => {
    const at = (field: string) => `checkInPermissions.${i}.${field}`;
    if (c.branchId !== null && (!Number.isInteger(c.branchId) || c.branchId <= 0)) {
      fail(at('branchId'), 'Choose a branch, or leave it empty for any place.');
    }
    const day = (key: string, value: string, label: string): boolean => {
      if (value === '') {
        fail(key, `${label} is required.`);
        return false;
      }
      if (!isIsoDate(value)) {
        fail(key, `${label} is not a valid date.`);
        return false;
      }
      return true;
    };
    const fromValid = day(at('dateFrom'), c.dateFrom, 'From date');
    if (day(at('dateTo'), c.dateTo, 'To date') && fromValid && c.dateTo < c.dateFrom) {
      fail(at('dateTo'), 'To date cannot be before the from date.');
    }
    text(at('reason'), c.reason, 'Reason', cm.reason);
  });

  return errors;
}
