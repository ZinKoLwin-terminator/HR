import { KpiCategory, KpiTemplate } from '../../../core/models/kpi.models';

/** Longest code the API accepts. */
export const CATEGORY_CODE_MAX = 20;
export const CATEGORY_NAME_MAX = 100;
export const CATEGORY_DESCRIPTION_MAX = 300;
/** The API's code rule: upper-case letters, digits and dashes, not starting with a dash. */
export const CATEGORY_CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;

/**
 * Icon tones. A category stores no colour, so the tone is picked from the code: the same
 * category always gets the same colour, on every screen and for every user.
 */
export const CATEGORY_TONES = [
  'navy',
  'teal',
  'blue',
  'violet',
  'amber',
  'rose',
  'green',
  'slate',
] as const;
export type CategoryTone = (typeof CATEGORY_TONES)[number];

export function categoryTone(code: string): CategoryTone {
  let hash = 0;
  for (const char of code.trim().toUpperCase()) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return CATEGORY_TONES[hash % CATEGORY_TONES.length];
}

/** Two letters for the icon: the first letters of the first two words, or the first two letters of one word. */
export function categoryInitials(name: string): string {
  const words = name
    .trim()
    .split(/[\s\-_/&]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[1][0]}`;
  return letters.toUpperCase();
}

/**
 * A code made from a name: upper case, anything else than letters and digits becomes a dash.
 * Longer than the limit, it is cut at the last whole word that fits ("Customer Satisfaction" → "CUSTOMER").
 */
export function codeFromName(name: string): string {
  const code = name
    .normalize('NFKD')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (code.length <= CATEGORY_CODE_MAX) return code;
  const cut = code.slice(0, CATEGORY_CODE_MAX + 1);
  const lastDash = cut.lastIndexOf('-');
  return (lastDash > 0 ? cut.slice(0, lastDash) : code.slice(0, CATEGORY_CODE_MAX)).replace(
    /-+$/,
    '',
  );
}

/** A category with the KPIs (KPI templates) that belong to it. */
export interface CategoryRow {
  category: KpiCategory;
  /** By name. */
  kpis: KpiTemplate[];
  activeKpis: number;
  /** Average default weight of the active KPIs; null when there is none. */
  averageWeight: number | null;
}

export function categoryRows(categories: KpiCategory[], kpis: KpiTemplate[]): CategoryRow[] {
  const byCategory = new Map<number, KpiTemplate[]>();
  for (const kpi of kpis) {
    const list = byCategory.get(kpi.categoryId) ?? [];
    list.push(kpi);
    byCategory.set(kpi.categoryId, list);
  }
  return [...categories]
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
    .map((category) => {
      const list = (byCategory.get(category.id) ?? []).sort((a, b) => a.name.localeCompare(b.name));
      const active = list.filter((k) => k.status === 'Active');
      return {
        category,
        kpis: list,
        activeKpis: active.length,
        averageWeight: active.length
          ? Math.round(active.reduce((sum, k) => sum + k.defaultWeight, 0) / active.length)
          : null,
      };
    });
}

/** Whether a row matches the search text (code or name, any case). */
export function matchesSearch(category: KpiCategory, search: string): boolean {
  const text = search.trim().toLowerCase();
  return (
    !text ||
    category.code.toLowerCase().includes(text) ||
    category.name.toLowerCase().includes(text)
  );
}

export interface CategoryFormValues {
  name: string;
  code: string;
  description: string;
}

/**
 * The checks the form can make before saving: required fields, lengths, the code format and
 * duplicates among the categories already loaded. The server still decides.
 */
export function categoryFormErrors(
  values: CategoryFormValues,
  others: KpiCategory[],
): Partial<Record<keyof CategoryFormValues, string>> {
  const errors: Partial<Record<keyof CategoryFormValues, string>> = {};
  const name = values.name.trim();
  const code = values.code.trim();
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();

  if (!name) errors.name = 'Enter a category name';
  else if (name.length > CATEGORY_NAME_MAX)
    errors.name = `Use at most ${CATEGORY_NAME_MAX} characters`;
  else if (others.some((c) => same(c.name, name)))
    errors.name = 'A category with this name already exists';

  if (!code) errors.code = 'Enter a code';
  else if (code.length > CATEGORY_CODE_MAX)
    errors.code = `Use at most ${CATEGORY_CODE_MAX} characters`;
  else if (!CATEGORY_CODE_PATTERN.test(code))
    errors.code = 'Use capital letters, numbers and dashes, e.g. QUALITY';
  else if (others.some((c) => same(c.code, code))) errors.code = `${code} is already used`;

  if (values.description.length > CATEGORY_DESCRIPTION_MAX)
    errors.description = `Use at most ${CATEGORY_DESCRIPTION_MAX} characters`;
  return errors;
}
