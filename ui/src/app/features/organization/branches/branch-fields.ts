import { BranchType } from '../../../core/models/organization.models';
import { FieldConfig, FieldOption } from '../../../shared/components/crud/crud.models';
import { EmployeeRef, personField } from '../organization-lookups';

export const BRANCH_TYPES: readonly BranchType[] = [
  'Head Office',
  'Branch',
  'Regional Office',
  'Warehouse',
];
export const BRANCH_TYPE_OPTIONS: FieldOption[] = BRANCH_TYPES.map((t) => ({ value: t, label: t }));

/**
 * The branch fields other than company, type and status (which the company page's branch dialog
 * shows as a locked company, chips and a switch).
 */
export function branchDetailFields(
  employees: readonly EmployeeRef[],
  canPickPeople: boolean,
  usedCodes: ReadonlySet<string> = new Set(),
): FieldConfig[] {
  return [
    {
      key: 'code',
      label: 'Branch code',
      type: 'text',
      required: true,
      pattern: 'code',
      maxLength: 12,
      lockedOnEdit: true,
      placeholder: 'e.g. YGN-HQ',
      hint: 'Letters, numbers and dashes, e.g. YGN-HQ',
      rule: (values) =>
        usedCodes.has(
          String(values['code'] ?? '')
            .trim()
            .toUpperCase(),
        )
          ? 'This code is already used'
          : null,
    },
    {
      key: 'name',
      label: 'Branch name',
      type: 'text',
      required: true,
      maxLength: 100,
      placeholder: 'e.g. Yangon head office',
    },
    {
      key: 'address',
      label: 'Address',
      type: 'text',
      maxLength: 200,
      fullWidth: true,
      placeholder: 'Building, street, township',
    },
    {
      key: 'city',
      label: 'City',
      type: 'text',
      required: true,
      maxLength: 60,
      placeholder: 'e.g. Yangon',
    },
    { key: 'country', label: 'Country', type: 'text', required: true, maxLength: 60 },
    {
      key: 'email',
      label: 'Email',
      type: 'email',
      maxLength: 120,
      placeholder: 'branch@company.com',
    },
    { key: 'phone', label: 'Phone', type: 'tel', placeholder: '09…' },
    {
      key: 'managerEmployeeId',
      label: 'Branch manager',
      type: 'select',
      nullable: true,
      ...personField('managerEmployeeId', employees, canPickPeople),
    },
    {
      key: 'openedDate',
      label: 'Opened date',
      type: 'date',
      required: true,
      notInFuture: true,
    },
  ];
}

export const BRANCH_FORM_SECTIONS: readonly { title: string; keys: readonly string[] }[] = [
  { title: 'Branch', keys: ['code', 'name'] },
  { title: 'Location', keys: ['address', 'city', 'country'] },
  { title: 'Contact', keys: ['email', 'phone'] },
  { title: 'Management', keys: ['managerEmployeeId', 'openedDate'] },
];
