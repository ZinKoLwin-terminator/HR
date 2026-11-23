import { FieldConfig } from '../../../shared/components/crud/crud.models';
import { OrgLookups, nameMap, options } from '../organization-lookups';
import { RecordFormSection } from '../record-pages.models';

/** The position fields other than status, shared by the list and the form page. */
export function positionFields(l: OrgLookups): FieldConfig[] {
  const departmentName = nameMap(l.departments, (d) => d.name);
  const departmentOptions = options(l.departments, (d) => d.name);
  const gradeOptions = options(l.grades, (g) => `${g.code} · ${g.name}`);
  return [
    {
      key: 'departmentId',
      label: 'Department',
      type: 'select',
      required: true,
      options: () => departmentOptions,
    },
    {
      key: 'sectionId',
      label: 'Section',
      type: 'select',
      nullable: true,
      dependsOn: 'departmentId',
      hint: 'Only sections of the selected department',
      options: (values) =>
        options(
          l.sections.filter((s) => s.departmentId === values['departmentId']),
          (s) => s.name,
        ),
    },
    {
      key: 'code',
      label: 'Position code',
      type: 'text',
      required: true,
      pattern: 'code',
      maxLength: 12,
      lockedOnEdit: true,
      hint: 'e.g. POS-034',
    },
    { key: 'title', label: 'Position title', type: 'text', required: true, maxLength: 100 },
    {
      key: 'jobGradeId',
      label: 'Job grade',
      type: 'select',
      required: true,
      options: () => gradeOptions,
    },
    {
      key: 'headcount',
      label: 'Approved headcount',
      type: 'number',
      required: true,
      min: 1,
      max: 500,
    },
    {
      key: 'reportsToPositionId',
      label: 'Reports to',
      type: 'select',
      nullable: true,
      options: (_values, { id }) =>
        options(
          l.positions.filter((p) => p.id !== id),
          (p) => `${p.title} (${departmentName(p.departmentId)})`,
        ),
    },
    { key: 'description', label: 'Description', type: 'textarea', maxLength: 300 },
  ];
}

export const POSITION_SECTIONS: RecordFormSection[] = [
  {
    id: 'position',
    title: 'Position',
    description: 'Where it sits and how it is identified. The code is fixed once saved.',
    keys: ['departmentId', 'sectionId', 'code', 'title'],
  },
  {
    id: 'grade',
    title: 'Grade and headcount',
    description: 'Its job grade, how many people it is approved for, and who it reports to.',
    keys: ['jobGradeId', 'headcount', 'reportsToPositionId'],
  },
  {
    id: 'about',
    title: 'About',
    description: 'What the position does.',
    keys: ['description'],
  },
];
