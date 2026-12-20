import {
  BACKGROUND_MAX_LENGTH,
  BackgroundListKey,
  FAMILY_RELATIONSHIPS,
  QUALIFICATION_MIN_YEAR,
  QUALIFICATION_TYPES,
} from '../../../core/models/employee-background.models';
import { FieldConfig, FieldOption } from '../../../shared/components/crud/crud.models';
import { OrgLookups, options } from '../../organization/organization-lookups';
import { todayIso } from '../../../shared/utilities/date.util';

/** One repeatable background list on the employee form (family, work experience, qualifications, check-in permissions). */
export interface BackgroundSectionConfig {
  /** The list in the model and the FormArray name: error paths are `${key}.0.field`. */
  key: BackgroundListKey;
  /** Section id in the page (`sec-${id}`) and the side navigation. */
  id: string;
  title: string;
  description: string;
  icon: string;
  /** One row, as read out: "Family member" (legend "Family member 2"). */
  rowLabel: string;
  /** Text of the Add button. */
  addLabel: string;
  /** Plural, for "Up to 20 family members". */
  plural: string;
  /** Shown while the list has no rows. */
  emptyText: string;
  /** Field whose value names a row (Remove button label). */
  nameKey: string;
  fields: FieldConfig[];
  /** Cross-field rules of a row: [start key, end key] of a date range. */
  dateRange?: [string, string];
}

const toOptions = (values: readonly string[]): FieldOption[] =>
  values.map((v) => ({ value: v, label: v }));

const RELATIONSHIP_OPTIONS = toOptions(FAMILY_RELATIONSHIPS);
const QUALIFICATION_TYPE_OPTIONS = toOptions(QUALIFICATION_TYPES);

/**
 * `org` gives the branches a check-in permission can name (an empty one is any place). Without it
 * (a caller that has no lookups) the branch field only offers any place.
 */
export function buildBackgroundSections(org?: OrgLookups): BackgroundSectionConfig[] {
  const fm = BACKGROUND_MAX_LENGTH.family;
  const wm = BACKGROUND_MAX_LENGTH.workExperience;
  const qm = BACKGROUND_MAX_LENGTH.qualifications;
  const cm = BACKGROUND_MAX_LENGTH.checkInPermissions;
  const currentYear = Number(todayIso().slice(0, 4));
  return [
    {
      key: 'family',
      id: 'family',
      title: 'Family',
      description: 'Spouse, children, parents and other family members.',
      icon: 'family_restroom',
      rowLabel: 'Family member',
      addLabel: 'Add family member',
      plural: 'family members',
      emptyText: 'No family members added.',
      nameKey: 'name',
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, maxLength: fm.name },
        {
          key: 'relationship',
          label: 'Relationship',
          type: 'select',
          required: true,
          options: () => RELATIONSHIP_OPTIONS,
        },
        { key: 'dateOfBirth', label: 'Date of birth', type: 'date', notInFuture: true },
        { key: 'occupation', label: 'Occupation', type: 'text', maxLength: fm.occupation },
        {
          key: 'phone',
          label: 'Phone',
          type: 'tel',
          maxLength: fm.phone,
          placeholder: '+95 9 …',
        },
        {
          key: 'isDependent',
          label: 'Dependent',
          type: 'toggle',
          hint: 'For information only; not used by payroll.',
        },
      ],
    },
    {
      key: 'workExperience',
      id: 'work-experience',
      title: 'Work experience',
      description: 'Jobs held before joining, most recent first.',
      icon: 'work_history',
      rowLabel: 'Work experience',
      addLabel: 'Add work experience',
      plural: 'work experience entries',
      emptyText: 'No work experience added.',
      nameKey: 'companyName',
      dateRange: ['startDate', 'endDate'],
      fields: [
        {
          key: 'companyName',
          label: 'Company',
          type: 'text',
          required: true,
          maxLength: wm.companyName,
        },
        {
          key: 'jobTitle',
          label: 'Job title',
          type: 'text',
          required: true,
          maxLength: wm.jobTitle,
        },
        { key: 'startDate', label: 'Start date', type: 'date', required: true, notInFuture: true },
        {
          key: 'endDate',
          label: 'End date',
          type: 'date',
          notInFuture: true,
          hint: 'Leave empty if there is none',
        },
        {
          key: 'responsibilities',
          label: 'Responsibilities',
          type: 'textarea',
          maxLength: wm.responsibilities,
          fullWidth: true,
        },
        {
          key: 'reasonForLeaving',
          label: 'Reason for leaving',
          type: 'text',
          maxLength: wm.reasonForLeaving,
          fullWidth: true,
        },
      ],
    },
    {
      key: 'qualifications',
      id: 'qualifications',
      title: 'Qualifications',
      description: 'Degrees, diplomas, certificates and training.',
      icon: 'school',
      rowLabel: 'Qualification',
      addLabel: 'Add qualification',
      plural: 'qualifications',
      emptyText: 'No qualifications added.',
      nameKey: 'name',
      fields: [
        {
          key: 'type',
          label: 'Type',
          type: 'select',
          required: true,
          options: () => QUALIFICATION_TYPE_OPTIONS,
        },
        {
          key: 'name',
          label: 'Qualification name',
          type: 'text',
          required: true,
          maxLength: qm.name,
          placeholder: 'e.g. B.Sc. Physics',
        },
        {
          key: 'institution',
          label: 'Institution',
          type: 'text',
          required: true,
          maxLength: qm.institution,
        },
        { key: 'fieldOfStudy', label: 'Field of study', type: 'text', maxLength: qm.fieldOfStudy },
        {
          key: 'yearCompleted',
          label: 'Year completed',
          type: 'number',
          min: QUALIFICATION_MIN_YEAR,
          max: currentYear,
          rule: (values) => {
            const year = values['yearCompleted'];
            const given = year !== null && year !== undefined && year !== '';
            return given && !Number.isInteger(Number(year)) ? 'Enter a whole year.' : null;
          },
        },
        { key: 'grade', label: 'Grade / result', type: 'text', maxLength: qm.grade },
      ],
    },
    {
      key: 'checkInPermissions',
      id: 'check-in-permissions',
      title: 'Check-in permissions',
      description:
        'Where this employee may check in, from one day to another, in addition to the rule of the branch.',
      icon: 'location_on',
      rowLabel: 'Check-in permission',
      addLabel: 'Add check-in permission',
      plural: 'check-in permissions',
      emptyText: 'No check-in permissions: the employee checks in by the rule of the branch.',
      nameKey: 'reason',
      dateRange: ['dateFrom', 'dateTo'],
      fields: [
        {
          key: 'branchId',
          label: 'Branch',
          type: 'select',
          nullable: true,
          nullLabel: 'Any place',
          hint: 'Leave on "Any place" to allow check-in anywhere in this period.',
          options: () => options(org?.branches ?? [], (b) => b.name),
        },
        { key: 'dateFrom', label: 'From', type: 'date', required: true },
        { key: 'dateTo', label: 'To (included)', type: 'date', required: true },
        {
          key: 'reason',
          label: 'Reason',
          type: 'text',
          maxLength: cm.reason,
          fullWidth: true,
          placeholder: 'e.g. Cover at the Mandalay branch',
        },
      ],
    },
  ];
}
