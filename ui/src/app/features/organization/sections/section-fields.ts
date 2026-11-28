import { FieldConfig } from '../../../shared/components/crud/crud.models';
import { OrgLookups, options, personField } from '../organization-lookups';
import { RecordFormSection } from '../record-pages.models';

/**
 * The section fields other than status, shared by the list and the form page. Without
 * employees:View (`canPickPeople` false) the supervisor is read-only.
 */
export function sectionFields(l: OrgLookups, canPickPeople: boolean): FieldConfig[] {
  const departmentOptions = options(l.departments, (d) => d.name);
  return [
    {
      key: 'departmentId',
      label: 'Department',
      type: 'select',
      required: true,
      options: () => departmentOptions,
    },
    {
      key: 'code',
      label: 'Section code',
      type: 'text',
      required: true,
      pattern: 'code',
      maxLength: 12,
      lockedOnEdit: true,
      hint: 'e.g. HR-TA',
    },
    { key: 'name', label: 'Section name', type: 'text', required: true, maxLength: 100 },
    {
      key: 'supervisorEmployeeId',
      label: 'Supervisor',
      type: 'select',
      nullable: true,
      ...personField('supervisorEmployeeId', l.employees, canPickPeople),
    },
    { key: 'description', label: 'Description', type: 'textarea', maxLength: 300 },
  ];
}

export const SECTION_SECTIONS: RecordFormSection[] = [
  {
    id: 'section',
    title: 'Section',
    description:
      'The department it belongs to and how it is identified. The code is fixed once saved.',
    keys: ['departmentId', 'code', 'name'],
  },
  {
    id: 'management',
    title: 'Management',
    description: 'Who supervises the section.',
    keys: ['supervisorEmployeeId'],
  },
  {
    id: 'about',
    title: 'About',
    description: 'What the section does.',
    keys: ['description'],
  },
];
