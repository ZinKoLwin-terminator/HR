import { Branch, BranchType, GeofenceMode } from '../../../core/models/organization.models';
import { FieldConfig, FieldOption, FormValues } from '../../../shared/components/crud/crud.models';
import { EmployeeRef, personField } from '../organization-lookups';

export const BRANCH_TYPES: readonly BranchType[] = [
  'Head Office',
  'Branch',
  'Regional Office',
  'Warehouse',
];
export const BRANCH_TYPE_OPTIONS: FieldOption[] = BRANCH_TYPES.map((t) => ({ value: t, label: t }));

export const GEOFENCE_MODES: readonly { value: GeofenceMode; label: string }[] = [
  { value: 'Off', label: 'Off' },
  { value: 'Monitor', label: 'Monitor' },
  { value: 'Enforce', label: 'Enforce' },
];
const DEFAULT_RADIUS_METERS = 150;

/** The location-check values a form starts with. */
export function geofenceValues(branch?: Branch | null): FormValues {
  return {
    geofenceMode: branch?.geofenceMode ?? 'Off',
    latitude: branch?.latitude ?? null,
    longitude: branch?.longitude ?? null,
    geofenceRadiusMeters: branch?.geofenceRadiusMeters ?? DEFAULT_RADIUS_METERS,
  };
}

const blank = (value: unknown) => value === null || value === undefined || value === '';

/** Both coordinates or neither; both once the check is on. */
function coordinateRule(own: string, other: string): (values: FormValues) => string | null {
  return (values) =>
    blank(values[own]) && (!blank(values[other]) || values['geofenceMode'] !== 'Off')
      ? 'Required for the location check'
      : null;
}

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
    {
      key: 'geofenceMode',
      label: 'Location check',
      type: 'select',
      required: true,
      options: () => [...GEOFENCE_MODES],
      hintFor: (values) =>
        values['geofenceMode'] === 'Enforce'
          ? 'Check-in needs the mobile app, inside the radius'
          : values['geofenceMode'] === 'Monitor'
            ? 'Positions are logged; nobody is refused'
            : 'Positions are not read',
    },
    {
      key: 'geofenceRadiusMeters',
      label: 'Allowed radius (metres)',
      type: 'number',
      required: true,
      min: 30,
      max: 5000,
      hint: '150 m suits most sites; GPS is less exact under a metal roof',
      rule: (values) =>
        blank(values['geofenceRadiusMeters']) ||
        Number.isInteger(Number(values['geofenceRadiusMeters']))
          ? null
          : 'Use a whole number',
    },
    {
      key: 'latitude',
      label: 'Latitude',
      type: 'number',
      min: -90,
      max: 90,
      placeholder: 'e.g. 16.910000',
      rule: coordinateRule('latitude', 'longitude'),
    },
    {
      key: 'longitude',
      label: 'Longitude',
      type: 'number',
      min: -180,
      max: 180,
      placeholder: 'e.g. 96.080000',
      rule: coordinateRule('longitude', 'latitude'),
    },
  ];
}

export const BRANCH_FORM_SECTIONS: readonly { title: string; keys: readonly string[] }[] = [
  { title: 'Branch', keys: ['code', 'name'] },
  { title: 'Location', keys: ['address', 'city', 'country'] },
  { title: 'Contact', keys: ['email', 'phone'] },
  { title: 'Management', keys: ['managerEmployeeId', 'openedDate'] },
  {
    title: 'Attendance location',
    keys: ['geofenceMode', 'geofenceRadiusMeters', 'latitude', 'longitude'],
  },
];
