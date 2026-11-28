import {
  holidayAppliesTo,
  holidayDatesByCompany,
  holidayDatesFor,
  holidayClash,
  holidaysFor,
} from './holiday-scope';

describe('holiday scope', () => {
  const HOLIDAYS = [
    { date: '2026-12-25', companyId: null },
    { date: '2026-12-24', companyId: 2 },
    { date: '2026-12-31', companyId: 1 },
  ];

  it('applies a holiday for every company to everyone', () => {
    expect(holidayAppliesTo({ companyId: null }, 1)).toBe(true);
    expect(holidayAppliesTo({ companyId: null }, 2)).toBe(true);
    expect(holidayAppliesTo({ companyId: null }, null)).toBe(true);
    expect(holidayAppliesTo({ companyId: null }, undefined)).toBe(true);
  });

  it("applies a company's holiday only to that company's employees", () => {
    expect(holidayAppliesTo({ companyId: 2 }, 2)).toBe(true);
    expect(holidayAppliesTo({ companyId: 2 }, 1)).toBe(false);
    expect(holidayAppliesTo({ companyId: 2 }, null)).toBe(false);
  });

  it('treats a record saved without a company as for every company', () => {
    expect(holidayAppliesTo({} as { companyId: number | null }, 3)).toBe(true);
  });

  it('filters lists and dates per company', () => {
    expect(holidaysFor(HOLIDAYS, 2).map((h) => h.date)).toEqual(['2026-12-25', '2026-12-24']);
    expect([...holidayDatesFor(HOLIDAYS, 1)]).toEqual(['2026-12-25', '2026-12-31']);
    expect([...holidayDatesFor(HOLIDAYS, null)]).toEqual(['2026-12-25']);
    const datesFor = holidayDatesByCompany(HOLIDAYS);
    expect(datesFor(2).has('2026-12-24')).toBe(true);
    expect(datesFor(1).has('2026-12-24')).toBe(false);
    expect(datesFor(2)).toBe(datesFor(2));
  });

  it('lets one date hold one holiday for everyone, or one per company', () => {
    expect(holidayClash(null, null)).toBe(true);
    expect(holidayClash(null, 2)).toBe(true);
    expect(holidayClash(2, null)).toBe(true);
    expect(holidayClash(2, 2)).toBe(true);
    expect(holidayClash(1, 2)).toBe(false);
  });
});
