import { initialPolicyScope } from './policy-scope';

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
