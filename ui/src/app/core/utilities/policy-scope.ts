/** The part of a per-company payroll rule that says which company it is for (null: every company). */
interface Scoped {
  companyId?: number | null;
}

/**
 * The scope a per-company rule page (attendance bonus, absence deduction, salary proration) opens
 * on: 0 ("All companies") when there is a rule for every company or no rule at all; otherwise the
 * first company, in the order of `companies`, that has its own rule. A customer set up with only
 * company rules then sees its rule at once instead of an empty "All companies" form.
 */
export function initialPolicyScope(
  policies: readonly Scoped[],
  companies: readonly { id: number }[],
): number {
  if (policies.some((p) => (p.companyId ?? null) === null)) return 0;
  const withRule = new Set(policies.map((p) => p.companyId));
  return companies.find((c) => withRule.has(c.id))?.id ?? 0;
}

/** The status pill of a rule: Active / Inactive, or a fine mode (On / Preview / Off). */
export type PolicyRuleTone = 'success' | 'warning' | 'neutral';

/** One line of the rules table of a per-company rule page. */
export interface PolicyRuleRow {
  /** A company id, or 0 for the rule of every company: the scope the page opens when chosen. */
  scope: number;
  appliesTo: string;
  status: string;
  tone: PolicyRuleTone;
  /** "June 2026" or "1 Jun 2026". */
  from: string;
  /** False while the rule's first day is still to come: nothing applies it yet. */
  started: boolean;
  /** The rule in a few words, e.g. "basic ÷ 30 a day". */
  detail: string;
}

/** What a page says about one of its rules; the rows add the scope, company and start. */
export interface PolicyRuleText {
  status: string;
  tone: PolicyRuleTone;
  from: string;
  detail: string;
}

/**
 * The rules of a per-company rule page, one row each: the rule for every company first, then the
 * companies' own rules in the order of `companies`. A rule of a company that is not in the list
 * (no longer visible to the user) comes last as "Company #id". `today` is yyyy-MM-dd.
 */
export function policyRuleRows<P extends Scoped & { effectiveFrom: string }>(
  policies: readonly P[],
  companies: readonly { id: number; name: string }[],
  today: string,
  describe: (policy: P) => PolicyRuleText,
): PolicyRuleRow[] {
  const order = new Map(companies.map((c, i) => [c.id, i]));
  const rank = (p: P) =>
    (p.companyId ?? null) === null ? -1 : (order.get(p.companyId!) ?? companies.length);
  return [...policies]
    .sort((a, b) => rank(a) - rank(b) || (a.companyId ?? 0) - (b.companyId ?? 0))
    .map((p) => {
      const scope = p.companyId ?? 0;
      const name = companies.find((c) => c.id === scope)?.name;
      return {
        scope,
        appliesTo: scope === 0 ? 'All companies' : (name ?? `Company #${scope}`),
        started: p.effectiveFrom.slice(0, 10) <= today,
        ...describe(p),
      };
    });
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "2026-06-01" → "June 2026". */
export function monthLabel(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  return month >= 1 && month <= 12 ? `${MONTHS[month - 1]} ${year}` : iso;
}

/** "2026-06-01" → "1 Jun 2026". */
export function dayLabel(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  return month >= 1 && month <= 12 && day ? `${day} ${MONTHS[month - 1].slice(0, 3)} ${year}` : iso;
}
