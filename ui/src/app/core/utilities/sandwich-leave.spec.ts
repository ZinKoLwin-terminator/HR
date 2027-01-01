import { SandwichLeaveRule } from '../models/leave.models';
import {
  SandwichDaysOff,
  SandwichSpan,
  balanceDays,
  sandwichConnected,
  sandwichRuleErrors,
  sandwichRuleFor,
  sandwichUnpaidDays,
} from './sandwich-leave';

// November 2026: the 20th is a Friday, the 23rd a Monday. The same cases as the API's SandwichLeaveTests.
const RULE: SandwichLeaveRule = {
  id: 1,
  companyId: null,
  holidayEnabled: true,
  weekendEnabled: true,
  exemptFromDays: 5,
  effectiveFrom: '2026-01-01',
};
const off = (changes: Partial<SandwichDaysOff> = {}): SandwichDaysOff => ({
  weekendDays: [0, 6],
  holidays: new Set(),
  workedDays: new Set(),
  ...changes,
});
const leave = (
  applicationId: number,
  startDate: string,
  endDate = startDate,
  halfDay = false,
): SandwichSpan => ({ applicationId, startDate, endDate, halfDay });
const dates = (rule: SandwichLeaveRule | null, leaves: SandwichSpan[], days = off()) =>
  sandwichUnpaidDays(rule, leaves, days).map((d) => d.date);

describe('sandwichUnpaidDays', () => {
  const FRIDAY = leave(1, '2026-11-20');
  const MONDAY = leave(2, '2026-11-23');

  it('needs whole-day leave on both sides', () => {
    expect(sandwichUnpaidDays(RULE, [FRIDAY, MONDAY], off())).toEqual([
      { applicationId: 1, date: '2026-11-20' },
      { applicationId: 2, date: '2026-11-23' },
    ]);
    expect(dates(RULE, [FRIDAY])).toEqual([]);
    expect(dates(RULE, [FRIDAY, leave(2, '2026-11-23', '2026-11-23', true)])).toEqual([]);
    expect(dates(RULE, [FRIDAY, leave(2, '2026-11-24')])).toEqual([]);
  });

  it('makes only the two days next to the days off unpaid', () => {
    expect(dates(RULE, [leave(1, '2026-11-19', '2026-11-24')])).toEqual([
      '2026-11-20',
      '2026-11-23',
    ]);
  });

  it('has a switch for holidays, which take a weekend that touches them, and one for weekends', () => {
    const holiday = off({ holidays: new Set(['2026-11-23']) });
    const around = [FRIDAY, leave(2, '2026-11-24')];
    expect(dates({ ...RULE, weekendEnabled: false }, around, holiday)).toHaveLength(2);
    expect(dates({ ...RULE, holidayEnabled: false }, around, holiday)).toEqual([]);
    expect(dates({ ...RULE, weekendEnabled: false }, [FRIDAY, MONDAY])).toEqual([]);
    expect(dates(null, [FRIDAY, MONDAY])).toEqual([]);
  });

  it('leaves out long leave, worked days off and days off before the start of the rule', () => {
    const long = [leave(1, '2026-11-18', '2026-11-24')];
    expect(dates(RULE, long)).toEqual([]);
    expect(dates({ ...RULE, exemptFromDays: null }, long)).toHaveLength(2);
    const worked = off({ workedDays: new Set(['2026-11-21']) });
    expect(dates(RULE, [FRIDAY, MONDAY], worked)).toEqual([]);
    expect(dates({ ...RULE, effectiveFrom: '2026-11-22' }, [FRIDAY, MONDAY])).toEqual([]);
  });

  it('connects leave with only days off between', () => {
    const others = [MONDAY, leave(3, '2026-11-25')];
    expect([...sandwichConnected(FRIDAY, others, off())]).toEqual([2]);
  });
});

describe('sandwich rule', () => {
  it('uses the own rule of a company, even when it is off', () => {
    const own = { ...RULE, id: 2, companyId: 7, holidayEnabled: false, weekendEnabled: false };
    expect(sandwichRuleFor([RULE, own], 7)).toBe(own);
    expect(sandwichRuleFor([RULE, own], 8)).toBe(RULE);
  });

  it('checks the date and the days', () => {
    expect(sandwichRuleErrors(RULE)).toEqual({});
    expect(sandwichRuleErrors({ ...RULE, exemptFromDays: null })).toEqual({});
    expect(
      Object.keys(sandwichRuleErrors({ ...RULE, exemptFromDays: 2, effectiveFrom: '' })),
    ).toEqual(['effectiveFrom', 'exemptFromDays']);
  });

  it('does not take an unpaid day from the balance', () => {
    const day = { reason: null, waivedByName: null, waivedOn: null };
    expect(
      balanceDays({
        days: 3,
        unpaidDays: [
          { ...day, date: '2026-11-20', outcome: 'Unpaid' },
          { ...day, date: '2026-11-23', outcome: 'Waived' },
        ],
      }),
    ).toBe(2);
  });
});
