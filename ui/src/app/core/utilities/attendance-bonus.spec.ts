import { AttendanceBonusPolicy } from '../models/payroll.models';
import {
  BonusDaysInput,
  bonusAmountFor,
  bonusPolicyErrors,
  bonusPolicyFor,
  bonusTierRange,
  countBonusDays,
} from './attendance-bonus';

const TIERS = [
  { fromDays: 0, amount: 60000 },
  { fromDays: 0.5, amount: 30000 },
  { fromDays: 1.5, amount: 0 },
];

// June 2026: the 1st is a Monday; Saturdays and Sundays are the business weekend.
const MON_FRI = [1, 2, 3, 4, 5];
const present = (from: number, to: number, skip: number[] = []) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)
    .filter((d) => !skip.includes(d))
    .map((d) => ({
      date: `2026-06-${String(d).padStart(2, '0')}`,
      checkIn: '08:55',
      status: 'Present' as const,
    }));

function input(changes: Partial<BonusDaysInput> = {}): BonusDaysInput {
  return {
    from: '2026-06-01',
    to: '2026-06-30',
    lastCountedDay: '2026-06-30',
    joiningDate: '2020-01-01',
    exitDate: null,
    companyId: 1,
    shiftOn: () => ({ workDays: MON_FRI }),
    holidays: [],
    weekendDays: [0, 6],
    leaves: [],
    records: present(1, 30),
    ...changes,
  };
}

describe('attendance bonus rules', () => {
  it('pays the tier of the count', () => {
    expect(bonusAmountFor(TIERS, 0)).toBe(60000);
    expect(bonusAmountFor(TIERS, 0.5)).toBe(30000);
    expect(bonusAmountFor(TIERS, 1)).toBe(30000);
    expect(bonusAmountFor(TIERS, 1.5)).toBe(0);
    expect(bonusAmountFor(TIERS, 7)).toBe(0);
    expect(bonusAmountFor([], 0)).toBe(0);
  });

  it('describes the ranges of the tiers', () => {
    expect(bonusTierRange(TIERS, 0)).toBe('0 days');
    expect(bonusTierRange(TIERS, 1)).toBe('0.5–1 day');
    expect(bonusTierRange(TIERS, 2)).toBe('1.5+ days');
  });

  it('prefers the company rule, even an inactive one, over the rule for every company', () => {
    const all = { companyId: null, isActive: true };
    const own = { companyId: 2, isActive: false };
    expect(bonusPolicyFor([all, own], 2)).toBe(own);
    expect(bonusPolicyFor([all, own], 3)).toBe(all);
    expect(bonusPolicyFor([own], 3)).toBeNull();
  });

  it('checks the rule', () => {
    const valid: Omit<AttendanceBonusPolicy, 'id'> = {
      companyId: null,
      isActive: true,
      effectiveFrom: '2026-06-01',
      salaryComponentId: 3,
      tiers: TIERS,
      excludedJobGradeIds: [],
    };
    expect(bonusPolicyErrors(valid)).toEqual({});
    expect(
      bonusPolicyErrors({
        ...valid,
        effectiveFrom: '2026-06-15',
        salaryComponentId: 0,
        tiers: [
          { fromDays: 0.5, amount: 1 },
          { fromDays: 0.25, amount: -1 },
          { fromDays: 1, amount: 1 },
          { fromDays: 1, amount: 1.234 },
        ],
      }),
    ).toEqual({
      effectiveFrom: 'Choose a month.',
      salaryComponentId: 'Choose an earning component.',
      'tiers.0.fromDays': 'The first tier starts at 0 days.',
      'tiers.1.fromDays': 'Enter 0 to 31 days in steps of 0.5.',
      'tiers.1.amount': 'Enter 0 or more (0 = no bonus).',
      'tiers.3.fromDays': 'Must be more than the tier above.',
      'tiers.3.amount': 'Use at most 2 decimals.',
    });
    expect(bonusPolicyErrors({ ...valid, tiers: [] })).toEqual({
      tiers: 'Add at least one tier.',
    });
  });
});

describe('countBonusDays', () => {
  it('counts nothing for a month with a check-in on every working day', () => {
    expect(countBonusDays(input())).toEqual({
      leave: 0,
      absent: 0,
      notEmployed: 0,
      count: 0,
      disputed: false,
      disputedDates: [],
      absences: [],
    });
  });

  it('counts a working day without a record, without a check-in or marked Absent', () => {
    const records = [
      ...present(1, 30, [2, 3, 4]),
      { date: '2026-06-03', checkIn: null, status: 'Absent' as const },
      { date: '2026-06-04', checkIn: null, status: 'Present' as const },
    ];
    expect(countBonusDays(input({ records })).absent).toBe(3);
  });

  it('counts a check-in without a check-out as present (lateness has no effect)', () => {
    const records = [
      ...present(1, 30, [2]),
      { date: '2026-06-02', checkIn: '11:40', status: 'Late' as const },
    ];
    expect(countBonusDays(input({ records })).count).toBe(0);
  });

  it('never counts weekends and holidays of the company', () => {
    const holidays = [
      { date: '2026-06-02', name: 'Sample day', type: 'Public' as const, companyId: null },
      { date: '2026-06-03', name: 'Other company', type: 'Company' as const, companyId: 9 },
    ];
    // No records at all: 22 working days, less the holiday of the company.
    const result = countBonusDays(input({ records: [], holidays }));
    expect(result.absent).toBe(21);
  });

  it('follows the shift of each day, and the business week without a shift', () => {
    // Saturday 6th is a working day of the shift from the 6th on; without a shift it is not.
    const shiftOn = (date: string) =>
      date >= '2026-06-06' ? { workDays: [1, 2, 3, 4, 5, 6] } : null;
    const records = present(1, 30, [6, 13]);
    expect(countBonusDays(input({ shiftOn, records })).absent).toBe(2);
    expect(countBonusDays(input({ shiftOn: () => null, records })).absent).toBe(0);
  });

  it('counts approved leave, whole and half days', () => {
    const leaves = [
      { startDate: '2026-06-08', endDate: '2026-06-09', halfDay: false },
      { startDate: '2026-06-10', endDate: '2026-06-10', halfDay: true },
      { startDate: '2026-06-11', endDate: '2026-06-11', halfDay: true },
    ];
    // Leave days without records; a check-in on the 10th only.
    const records = [
      ...present(1, 30, [8, 9, 10, 11]),
      { date: '2026-06-10', checkIn: '13:00', status: 'Half Day' as const },
    ];
    const result = countBonusDays(input({ leaves, records }));
    // 2 whole days, half day with a check-in 0.5, half day without one 0.5 + 0.5 absent.
    expect(result).toMatchObject({ leave: 3, absent: 0.5, count: 3.5 });
  });

  it('counts leave across months only inside the month', () => {
    const leaves = [{ startDate: '2026-05-28', endDate: '2026-06-02', halfDay: false }];
    expect(countBonusDays(input({ leaves, records: present(3, 30) })).leave).toBe(2);
  });

  it('counts the days after a known exit even when they are still to come', () => {
    const leaver = countBonusDays(
      input({ lastCountedDay: '2026-06-15', exitDate: '2026-06-26', records: present(1, 15) }),
    );
    expect(leaver).toMatchObject({ notEmployed: 2, absent: 0, count: 2 });
  });

  it('counts the working days before joining and after exit', () => {
    const joiner = countBonusDays(input({ joiningDate: '2026-06-08', records: present(8, 30) }));
    expect(joiner).toMatchObject({ notEmployed: 5, count: 5 });
    const leaver = countBonusDays(input({ exitDate: '2026-06-26', records: present(1, 26) }));
    expect(leaver).toMatchObject({ notEmployed: 2, count: 2 });
  });

  it('counts only approved leave after the last counted day', () => {
    const leaves = [{ startDate: '2026-06-25', endDate: '2026-06-25', halfDay: false }];
    const result = countBonusDays(
      input({ lastCountedDay: '2026-06-15', leaves, records: present(1, 15) }),
    );
    expect(result).toMatchObject({ leave: 1, absent: 0, count: 1 });
  });

  it('flags an absent day with a pending request', () => {
    const records = present(1, 30, [2]);
    const disputed = countBonusDays(input({ records, disputedDates: new Set(['2026-06-02']) }));
    expect(disputed).toMatchObject({ absent: 1, disputed: true });
    const other = countBonusDays(input({ records, disputedDates: new Set(['2026-06-03']) }));
    expect(other.disputed).toBe(false);
  });
});
