import { FieldConfig } from '../../../shared/components/crud/crud.models';
import { RecordFormSection } from '../record-pages.models';

/** The job grade fields other than status, shared by the list and the form page. */
export const JOB_GRADE_FIELDS: FieldConfig[] = [
  {
    key: 'code',
    label: 'Grade code',
    type: 'text',
    required: true,
    pattern: 'code',
    maxLength: 6,
    lockedOnEdit: true,
    hint: 'e.g. G10',
  },
  { key: 'name', label: 'Grade name', type: 'text', required: true, maxLength: 60 },
  {
    key: 'level',
    label: 'Level',
    type: 'number',
    required: true,
    min: 1,
    max: 20,
    hint: '1 = most junior',
  },
  {
    key: 'minSalary',
    label: 'Minimum monthly salary',
    type: 'number',
    required: true,
    min: 0,
    max: 1_000_000_000,
  },
  {
    key: 'maxSalary',
    label: 'Maximum monthly salary',
    type: 'number',
    required: true,
    min: 0,
    max: 1_000_000_000,
  },
  { key: 'description', label: 'Description', type: 'textarea', maxLength: 300 },
];

export const JOB_GRADE_SECTIONS: RecordFormSection[] = [
  {
    id: 'grade',
    title: 'Grade',
    description: 'How the grade is identified and where it ranks. The code is fixed once saved.',
    keys: ['code', 'name', 'level'],
  },
  {
    id: 'salary',
    title: 'Salary band',
    description: 'The sample monthly salary range of the grade.',
    keys: ['minSalary', 'maxSalary'],
  },
  {
    id: 'about',
    title: 'About',
    description: 'What the grade covers.',
    keys: ['description'],
  },
];
