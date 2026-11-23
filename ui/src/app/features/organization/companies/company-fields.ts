import { Company } from '../../../core/models/organization.models';
import { FieldConfig, FormValues } from '../../../shared/components/crud/crud.models';
import { STATUS_OPTIONS } from '../organization-lookups';

/** The company fields, shared by the list's add dialog and the edit page. */
export const COMPANY_FIELDS: FieldConfig[] = [
  {
    key: 'code',
    label: 'Company code',
    type: 'text',
    required: true,
    pattern: 'code',
    maxLength: 10,
    lockedOnEdit: true,
    hint: 'e.g. AHT (letters, numbers, dashes)',
  },
  { key: 'name', label: 'Company name', type: 'text', required: true, maxLength: 100 },
  {
    key: 'legalName',
    label: 'Legal name',
    type: 'text',
    required: true,
    maxLength: 150,
    fullWidth: true,
    hint: 'As shown on the registration certificate.',
  },
  { key: 'registrationNumber', label: 'Registration number', type: 'text', maxLength: 40 },
  { key: 'taxId', label: 'Tax ID', type: 'text', maxLength: 40 },
  { key: 'industry', label: 'Industry', type: 'text', required: true, maxLength: 80 },
  {
    key: 'foundedDate',
    label: 'Founded date',
    type: 'date',
    required: true,
    notInFuture: true,
  },
  { key: 'email', label: 'Email', type: 'email', required: true, maxLength: 120 },
  { key: 'phone', label: 'Phone', type: 'tel', required: true },
  {
    key: 'website',
    label: 'Website',
    type: 'url',
    maxLength: 150,
    placeholder: 'https://',
  },
  {
    key: 'address',
    label: 'Address',
    type: 'textarea',
    maxLength: 200,
    fullWidth: true,
    placeholder: 'Building, street, township',
  },
  { key: 'city', label: 'City', type: 'text', required: true, maxLength: 60 },
  { key: 'country', label: 'Country', type: 'text', required: true, maxLength: 60 },
  {
    key: 'status',
    label: 'Status',
    type: 'select',
    required: true,
    options: () => STATUS_OPTIONS,
  },
];

export interface CompanySection {
  id: string;
  title: string;
  description: string;
  keys: readonly string[];
}

/** How the edit page groups the fields (status has its own switch card). */
export const COMPANY_SECTIONS: readonly CompanySection[] = [
  {
    id: 'info',
    title: 'Company information',
    description:
      'The legal identity of the company. The code is fixed once the company is created.',
    // Three per row: code, name, founded / legal name (full row) / registration, tax ID, industry.
    keys: ['code', 'name', 'foundedDate', 'legalName', 'registrationNumber', 'taxId', 'industry'],
  },
  {
    id: 'contact',
    title: 'Contact',
    description: 'Where HR and other companies in the group can reach this company.',
    keys: ['email', 'phone', 'website'],
  },
  {
    id: 'location',
    title: 'Location',
    description: 'The registered address of the company.',
    keys: ['address', 'city', 'country'],
  },
];

/** Optional details worth filling in; the detail page nudges when they are blank. */
export const COMPANY_OPTIONAL_DETAILS: readonly { key: keyof Company; label: string }[] = [
  { key: 'registrationNumber', label: 'registration number' },
  { key: 'taxId', label: 'tax ID' },
  { key: 'website', label: 'website' },
  { key: 'address', label: 'address' },
];

/** The optional details of a company that are still blank. */
export function missingDetails(company: Company | FormValues): { key: string; label: string }[] {
  return COMPANY_OPTIONAL_DETAILS.filter((d) => {
    const value = (company as Record<string, unknown>)[d.key];
    return value === null || value === undefined || String(value).trim() === '';
  });
}

/** Up to three letters from the company name, for the tile in the header ("APEX Distribution" → "AD"). */
export function companyInitials(name: string): string {
  // Words only: symbols such as "&" are not initials ("Finance & Accounts" → "FA").
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w));
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

/** Joins labels as "a, b and c". */
export function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}
