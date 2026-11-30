import { LateFinePolicy, PayslipFineDay, PayslipFines } from '../models/late-fine.models';
import { deriveAttendance, expectedStartMinutes, lateMinutesFor } from './attendance-calc';
import {
  fineForDay,
  fineLimit,
  policyErrors,
  policyFor,
  settleFines,
  withFines,
} from './late-fine';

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

const POLICY: Omit<LateFinePolicy, 'id'> = {
  companyId: null,
  mode: 'On',
  effectiveFrom: '2026-11-01',
  freeOccurrences: 0,
  capPercent: 10,
  approvalReference: 'LD-1',
  approvalDate: '2026-10-01',
  tiers: [
    { fromMinutes: 1, method: 'Fixed', value: 1000 },
    { fromMinutes: 16, method: 'PerMinute', value: 100 },
    { fromMinutes: 31, method: 'ProRata', value: 0 },
    { fromMinutes: 61, method: 'PercentOfDailyRate', value: 50 },
  ],
};

describe('policyErrors', () => {
  const errors = (changes: Partial<LateFinePolicy>) =>
    policyErrors({ ...POLICY, ...changes }, '2026-11-30');

  it('accepts a complete policy', () => expect(errors({})).toEqual({}));

  it('needs a limit and the approval only to deduct', () => {
    const missing = { capPercent: null, approvalReference: ' ', approvalDate: null };
    expect(Object.keys(errors(missing)).sort()).toEqual([
      'approvalDate',
      'approvalReference',
      'capPercent',
    ]);
    expect(errors({ ...missing, mode: 'Preview' })).toEqual({});
  });

  it('refuses a limit above 50%, a future approval and NaN numbers', () => {
    expect(errors({ capPercent: 51 })).toHaveProperty('capPercent');
    expect(errors({ capPercent: NaN })).toHaveProperty('capPercent');
    expect(errors({ approvalDate: '2026-12-01' })).toHaveProperty('approvalDate');
    expect(errors({ freeOccurrences: NaN })).toHaveProperty('freeOccurrences');
  });

  it('wants tiers that start at 1 and go up', () => {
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
  const rate = { basicSalary: 440000, workingDays: 22 }; // 20,000 a day, 41.67 a minute
  const at = (minutes: number) => fineForDay(POLICY.tiers, minutes, rate).amount;

  it('uses the tier the minutes fall in', () => {
    expect([1, 15].map(at)).toEqual([1000, 1000]);
    expect([16, 30].map(at)).toEqual([1600, 3000]);
    expect(at(60)).toBe(2500); // 60 of 480 minutes of 20,000
    expect(at(61)).toBe(10000);
    expect(fineForDay(POLICY.tiers, 61, { ...rate, workingDays: 0 }).amount).toBe(0);
  });

  it('prefers the company rule, even when it is off', () => {
    const all = { ...POLICY, id: 1 };
    const own = { ...POLICY, id: 2, companyId: 7, mode: 'Off' as const };
    expect(policyFor([all, own], 7)?.id).toBe(2);
    expect(policyFor([all, own], 8)?.id).toBe(1);
    expect(policyFor([], 8)).toBeNull();
  });

  it('limits by the cap and by half of gross', () => {
    expect(fineLimit({ basic: 100, gross: 200, totalDeductions: 10 }, 10)).toBe(10);
    expect(fineLimit({ basic: 100, gross: 200, totalDeductions: 95 }, 10)).toBe(5);
    expect(fineLimit({ basic: 100, gross: 100, totalDeductions: 120 }, 10)).toBe(0);
  });

  const day = (date: string, amount: number, waived = false): PayslipFineDay => ({
    date,
    lateMinutes: 20,
    amount,
    rule: '',
    waiver: waived ? { reason: 'Flood', by: 'HR', on: date } : null,
  });
  const settle = (changes: Partial<PayslipFines>) =>
    settleFines({
      mode: 'On',
      from: '2026-11-01',
      to: '2026-11-30',
      freeOccurrences: 0,
      limit: 10000,
      notes: [],
      days: [day('2026-11-02', 1000), day('2026-11-03', 2000), day('2026-11-04', 3000)],
      ...changes,
    });

  it('gives free days to the earliest late days that are not waived', () => {
    expect(settle({}).charged).toBe(6000);
    expect(settle({ freeOccurrences: 1 }).charged).toBe(5000);
    const days = [day('2026-11-02', 1000, true), day('2026-11-03', 2000), day('2026-11-04', 3000)];
    expect(settle({ freeOccurrences: 1, days }).charged).toBe(3000);
  });

  it('caps, and charges nothing in preview', () => {
    expect(settle({ limit: 4000 })).toMatchObject({ total: 6000, charged: 4000 });
    expect(settle({ mode: 'Preview' })).toMatchObject({ total: 6000, charged: 0 });
  });

  it('replaces its own payslip line and keeps the totals right', () => {
    const slip = {
      grossSalary: 100000,
      totalDeductions: 5000,
      netSalary: 95000,
      deductions: [{ code: 'TAX', name: 'Tax', amount: 5000, basis: '' }],
    };
    const fined = withFines(slip, settle({ limit: 4000 }));
    expect(fined).toMatchObject({ totalDeductions: 9000, netSalary: 91000 });
    expect(fined.deductions[1]).toMatchObject({
      code: 'LATE-FINE',
      amount: 4000,
      basis: '3 late day(s), 60 min, capped',
    });
    const cleared = withFines(fined, settle({ freeOccurrences: 3 }));
    expect(cleared).toMatchObject({ totalDeductions: 5000, netSalary: 95000 });
    expect(cleared.deductions).toHaveLength(1);
  });
});
