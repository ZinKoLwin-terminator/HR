import { FieldConfig } from '../../../shared/components/crud/crud.models';
import { OrgLookups, options, personField } from '../organization-lookups';
import { RecordFormSection } from '../record-pages.models';

/**
 * The department fields other than status, shared by the list and the form page. Without
 * employees:View (`canPickPeople` false) the head is read-only.
 */
export function departmentFields(l: OrgLookups, canPickPeople: boolean): FieldConfig[] {
  const companyOptions = options(l.companies, (c) => c.name);
  return [
    {
      key: 'companyId',
      label: 'Company',
      type: 'select',
      required: true,
      options: () => companyOptions,
    },
    {
      key: 'branchId',
      label: 'Branch',
      type: 'select',
      required: true,
      dependsOn: 'companyId',
      hint: 'Only branches of the selected company',
      options: (values) =>
        options(
          l.branches.filter((b) => b.companyId === values['companyId']),
          (b) => b.name,
        ),
    },
    {
      key: 'code',
      label: 'Department code',
      type: 'text',
      required: true,
      pattern: 'code',
      maxLength: 10,
      lockedOnEdit: true,
      hint: 'e.g. FIN (letters, numbers, dashes)',
    },
    { key: 'name', label: 'Department name', type: 'text', required: true, maxLength: 100 },
    {
      key: 'headEmployeeId',
      label: 'Department head',
      type: 'select',
      nullable: true,
      ...personField('headEmployeeId', l.employees, canPickPeople),
    },
    { key: 'costCenter', label: 'Cost center', type: 'text', maxLength: 20 },
    { key: 'description', label: 'Description', type: 'textarea', maxLength: 300 },
  ];
}

export const DEPARTMENT_SECTIONS: RecordFormSection[] = [
  {
    id: 'department',
    title: 'Department',
    description: 'Where it sits and how it is identified. The code is fixed once saved.',
    keys: ['companyId', 'branchId', 'code', 'name'],
  },
  {
    id: 'management',
    title: 'Management',
    description: 'Who heads the department and where its costs are booked.',
    keys: ['headEmployeeId', 'costCenter'],
  },
  {
    id: 'about',
    title: 'About',
    description: 'What the department does.',
    keys: ['description'],
  },
];
