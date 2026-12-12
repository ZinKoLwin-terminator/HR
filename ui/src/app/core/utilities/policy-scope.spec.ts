import { dayLabel, initialPolicyScope, monthLabel, policyRuleRows } from './policy-scope';

describe('initialPolicyScope', () => {
  const companies = [{ id: 2 }, { id: 1 }, { id: 3 }];

  it('opens on All companies when there is no rule', () => {
    expect(initialPolicyScope([], companies)).toBe(0);
  });

  it('opens on All companies when a rule for every company exists', () => {
    expect(initialPolicyScope([{ companyId: 1 }, { companyId: null }], companies)).toBe(0);
  });

  it('treats a missing company id as a rule for every company', () => {
    expect(initialPolicyScope([{}], companies)).toBe(0);
  });

  it('opens on the only company with its own rule', () => {
    expect(initialPolicyScope([{ companyId: 1 }], companies)).toBe(1);
  });

  it('takes the first company in list order when several have their own rule', () => {
    expect(initialPolicyScope([{ companyId: 3 }, { companyId: 1 }], companies)).toBe(1);
  });

  it('ignores rules of companies that are not listed', () => {
    expect(initialPolicyScope([{ companyId: 9 }], companies)).toBe(0);
  });
});

describe('policyRuleRows', () => {
  const companies = [
    { id: 2, name: 'Alpha Co' },
    { id: 1, name: 'Beta Co' },
  ];
  const describeRule = (p: { companyId: number | null; effectiveFrom: string }) => ({
    status: 'Active',
    tone: 'success' as const,
    from: p.effectiveFrom,
    detail: `rule ${p.companyId ?? 'all'}`,
  });

  it('lists All companies first, then companies in the given order', () => {
    const rows = policyRuleRows(
      [
        { companyId: 1, effectiveFrom: '2026-06-01' },
        { companyId: null, effectiveFrom: '2026-06-01' },
        { companyId: 2, effectiveFrom: '2026-06-01' },
      ],
      companies,
      '2026-12-12',
      describeRule,
    );
    expect(rows.map((r) => [r.scope, r.appliesTo])).toEqual([
      [0, 'All companies'],
      [2, 'Alpha Co'],
      [1, 'Beta Co'],
    ]);
    expect(rows[1].detail).toBe('rule 2');
  });

  it('names a company that is not in the list by its id, last', () => {
    const rows = policyRuleRows(
      [
        { companyId: 9, effectiveFrom: '2026-06-01' },
        { companyId: 1, effectiveFrom: '2026-06-01' },
      ],
      companies,
      '2026-12-12',
      describeRule,
    );
    expect(rows.map((r) => r.appliesTo)).toEqual(['Beta Co', 'Company #9']);
  });

  it('marks a rule whose first day is still to come', () => {
    const rows = policyRuleRows(
      [
        { companyId: null, effectiveFrom: '2027-01-01' },
        { companyId: 1, effectiveFrom: '2026-12-12' },
      ],
      companies,
      '2026-12-12',
      describeRule,
    );
    expect(rows.map((r) => r.started)).toEqual([false, true]);
  });

  it('is empty without rules', () => {
    expect(policyRuleRows([], companies, '2026-12-12', describeRule)).toEqual([]);
  });
});

describe('monthLabel and dayLabel', () => {
  it('writes a month and a day in words', () => {
    expect(monthLabel('2026-06-01')).toBe('June 2026');
    expect(dayLabel('2027-01-01')).toBe('1 Jan 2027');
  });

  it('returns text it cannot read unchanged', () => {
    expect(monthLabel('')).toBe('');
    expect(dayLabel('soon')).toBe('soon');
  });
});
