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
