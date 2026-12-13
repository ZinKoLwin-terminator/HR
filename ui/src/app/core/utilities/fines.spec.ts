import { FinePolicy } from '../models/fine.models';
import { deriveAttendance, expectedStartMinutes, lateMinutesFor } from './attendance-calc';
import { fineForDay, fineLimit, fineRoom, policyErrors, policyFor, settleFines } from './fines';

const NIGHT = {
  startTime: '22:00',
  endTime: '06:00',
  breakMinutes: 45,
  graceMinutes: 10,
  isNightShift: true,
};
const DAY = {
  startTime: '09:00',
  endTime: '18:00',
  breakMinutes: 60,
  graceMinutes: 15,
  isNightShift: false,
};

describe('late minutes', () => {
  it('counts a check-in after midnight from the start of the night before', () => {
    expect(lateMinutesFor(NIGHT, '00:30')).toBe(150);
    expect(deriveAttendance(NIGHT, '00:30', '06:00')).toMatchObject({
      status: 'Late',
      lateMinutes: 150,
      workedMinutes: 330 - 45,
      earlyLeaveMinutes: 0,
    });
  });

  it('does not make an early or on-time night arrival late', () => {
    expect(lateMinutesFor(NIGHT, '21:45')).toBe(0);
    expect(lateMinutesFor(NIGHT, '22:10')).toBe(0);
    expect(lateMinutesFor(NIGHT, '22:11')).toBe(11);
  });

  it('counts from the second half of the shift after morning leave', () => {
    expect(expectedStartMinutes(DAY, 'Morning')).toBe(13 * 60 + 30);
    const shift = { ...DAY, secondHalfStart: '13:00' };
    expect(lateMinutesFor(shift, '13:15', 'Morning')).toBe(0);
    expect(lateMinutesFor(shift, '13:40', 'Morning')).toBe(40);
    expect(lateMinutesFor(shift, '09:40', 'Afternoon')).toBe(40);
    expect(expectedStartMinutes({ ...NIGHT, secondHalfStart: '02:00' }, 'Morning')).toBe(26 * 60);
  });

  it('clears late and early minutes when the status is set to Present', () => {
    expect(deriveAttendance(DAY, '09:40', '17:00', 'Present')).toMatchObject({
      status: 'Present',
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
    });
    expect(deriveAttendance(DAY, '09:40', '18:00', 'Late').lateMinutes).toBe(40);
  });
});

const POLICY: Omit<FinePolicy, 'id'> = {
  companyId: null,
  mode: 'On',
  effectiveFrom: '2026-11-01',
  freeOccurrences: 0,
  capPercent: 10,
  tiers: [
    { fromMinutes: 1, method: 'Fixed', value: 1000 },
    { fromMinutes: 16, method: 'PerMinute', value: 100 },
    { fromMinutes: 31, method: 'ProRata', value: 0 },
    { fromMinutes: 61, method: 'PercentOfDailyRate', value: 50 },
  ],
};

describe('policyErrors', () => {
  const errors = (changes: Partial<FinePolicy>) => policyErrors({ ...POLICY, ...changes });

  it('accepts a complete rule and needs a limit only to make fines', () => {
    expect(errors({})).toEqual({});
    expect(errors({ capPercent: null })).toHaveProperty('capPercent');
    expect(errors({ capPercent: null, mode: 'Preview' })).toEqual({});
  });

  it('refuses a limit above 100%, NaN numbers and tiers out of order', () => {
    expect(errors({ capPercent: 101 })).toHaveProperty('capPercent');
    expect(errors({ capPercent: 100 })).not.toHaveProperty('capPercent');
    expect(errors({ capPercent: NaN })).toHaveProperty('capPercent');
    expect(errors({ freeOccurrences: NaN })).toHaveProperty('freeOccurrences');
    expect(errors({ tiers: [] })).toHaveProperty('tiers');
    const tier = (fromMinutes: number, value = 1) => ({
      fromMinutes,
      method: 'Fixed' as const,
      value,
    });
    expect(errors({ tiers: [tier(5)] })).toHaveProperty(['tiers.0.fromMinutes']);
    expect(errors({ tiers: [tier(1), tier(1)] })).toHaveProperty(['tiers.1.fromMinutes']);
    expect(errors({ tiers: [tier(1, -1)] })).toHaveProperty(['tiers.0.value']);
  });
});

describe('fines', () => {
  const rate = { basicSalary: 440000, workingDays: 22 }; // 20,000 a day
  const at = (minutes: number) => fineForDay(POLICY.tiers, minutes, rate).amount;

  it('uses the tier the minutes fall in', () => {
    expect([1, 15, 16, 30, 60, 61].map(at)).toEqual([1000, 1000, 1600, 3000, 2500, 10000]);
    expect(fineForDay(POLICY.tiers, 61, { ...rate, workingDays: 0 }).amount).toBe(0);
  });

  it('prefers the company rule, even when it is off', () => {
    const all = { ...POLICY, id: 1 };
    const own = { ...POLICY, id: 2, companyId: 7, mode: 'Off' as const };
    expect(policyFor([all, own], 7)?.id).toBe(2);
    expect(policyFor([all, own], 8)?.id).toBe(1);
    expect(policyFor([], 8)).toBeNull();
  });

  it('limits by the cap and by what is left of gross', () => {
    expect(fineLimit({ basic: 100, gross: 200, totalDeductions: 10 }, 10)).toBe(10);
    expect(fineLimit({ basic: 100, gross: 200, totalDeductions: 195 }, 10)).toBe(5);
    expect(fineLimit({ basic: 100, gross: 100, totalDeductions: 120 }, 10)).toBe(0);
    expect(fineLimit({ basic: 100, gross: 200, totalDeductions: 10 }, null)).toBe(190);
  });

  it('leaves fines gross less the other deductions', () => {
    expect(fineRoom({ gross: 200, totalDeductions: 10 })).toBe(190);
    expect(fineRoom({ gross: 200, totalDeductions: 140 })).toBe(60);
    expect(fineRoom({ gross: 100, totalDeductions: 120 })).toBe(0);
  });

  it('does not count late fines toward the staff fine cap', () => {
    const types = new Map([
      [1, { code: 'LATE', name: 'Late fine', carryOver: false, kind: 'Attendance' as const }],
      [2, { code: 'GENERAL', name: 'General fine', carryOver: false, kind: 'Manual' as const }],
    ]);
    const due = [
      { id: 2, fineTypeId: 2, date: '2026-11-03', remaining: 25 },
      { id: 1, fineTypeId: 1, date: '2026-11-02', remaining: 30 },
    ];
    // Cap 10 for staff fines, room 100 for all: the late fine in full, the staff fine up to the cap.
    const { charges } = settleFines(due, types, 100, 10);
    expect(charges).toEqual([
      { fineId: 1, amount: 30, dropped: 0 },
      { fineId: 2, amount: 10, dropped: 15 },
    ]);
    // Late fines still stop at the room of the payslip.
    expect(settleFines(due.slice(1), types, 20, 0).charges).toEqual([
      { fineId: 1, amount: 20, dropped: 10 },
    ]);
  });

  it('settles in date order within the room, dropping or carrying the rest by type', () => {
    const types = new Map([
      [1, { code: 'LATE', name: 'Late fine', carryOver: false, kind: 'Attendance' as const }],
      [2, { code: 'DAMAGE', name: 'Damage', carryOver: true, kind: 'Manual' as const }],
    ]);
    const due = [
      { id: 3, fineTypeId: 2, date: '2026-11-05', remaining: 500 },
      { id: 1, fineTypeId: 1, date: '2026-11-02', remaining: 100 },
      { id: 2, fineTypeId: 1, date: '2026-11-04', remaining: 100 },
      { id: 4, fineTypeId: 1, date: '2026-11-06', remaining: 70 },
      { id: 5, fineTypeId: 2, date: '2026-11-07', remaining: 10 },
    ];
    const { lines, charges } = settleFines(due, types, 300, 300);
    expect(lines).toEqual([
      { code: 'FINE-LATE', name: 'Late fine', amount: 200, basis: '2 fine(s)' },
      { code: 'FINE-DAMAGE', name: 'Damage', amount: 100, basis: '1 fine(s)' },
    ]);
    expect(charges).toEqual([
      { fineId: 1, amount: 100, dropped: 0 },
      { fineId: 2, amount: 100, dropped: 0 },
      { fineId: 3, amount: 100, dropped: 0 }, // 400 carried over
      { fineId: 4, amount: 0, dropped: 70 },
    ]);
  });
});
