import {
  EmployeeLeaveBalances,
  LeaveBalance,
  LeavePolicy,
} from '../../../core/models/leave.models';
import {
  cellTone,
  entitlementSource,
  firstWord,
  hasLowBalance,
  hasPendingLeave,
  isLowBalance,
  shortTypeName,
  typeUsage,
  usageBar,
} from './leave-balance-utils';

function balance(code: string, entitled: number, taken = 0, pending = 0): LeaveBalance {
  return {
    leaveTypeId: code.length,
    code,
    name: `${code} leave`,
    color: '#000',
    entitled,
    taken,
    pending,
    available: Math.max(0, entitled - taken - pending),
  };
}

function row(...balances: LeaveBalance[]): EmployeeLeaveBalances {
  return {
    employeeId: 1,
    employeeCode: 'EMP001',
    employeeName: 'May Thu Kyaw',
    departmentId: 1,
    departmentName: 'Finance',
    branchId: 1,
    branchName: 'Yangon',
    balances,
  };
}

function policy(overrides: Partial<LeavePolicy>): LeavePolicy {
  return {
    id: 1,
    name: 'Annual leave — managers',
    leaveTypeId: 1,
    jobGradeId: 6,
    employmentType: null,
    daysPerYear: 18,
    accrual: 'Upfront',
    minServiceMonths: 0,
    status: 'Active',
    ...overrides,
  };
}

describe('leave balance utils', () => {
  it('flags annual and casual balances with 2 days or fewer left', () => {
    expect(isLowBalance(balance('AL', 15, 13))).toBe(true);
    expect(isLowBalance(balance('CL', 6, 4.5))).toBe(true);
    expect(isLowBalance(balance('AL', 15, 12))).toBe(false);
    // Other types and types not granted yet are not watched
    expect(isLowBalance(balance('CPL', 5, 3))).toBe(false);
    expect(isLowBalance(balance('AL', 0))).toBe(false);
    // Pending days count against what is left
    expect(isLowBalance(balance('AL', 15, 10, 3))).toBe(true);
  });

  it('finds employees with a low balance or leave waiting for approval', () => {
    expect(hasLowBalance(row(balance('AL', 15), balance('CL', 6, 6)))).toBe(true);
    expect(hasLowBalance(row(balance('AL', 15), balance('ML', 30, 29)))).toBe(false);
    expect(hasPendingLeave(row(balance('ML', 30, 0, 1)))).toBe(true);
    expect(hasPendingLeave(row(balance('ML', 30, 2)))).toBe(false);
  });

  it('mutes untouched balances and colours low ones', () => {
    expect(cellTone(balance('ML', 30))).toBe('untouched');
    expect(cellTone(balance('ML', 30, 1))).toBe('normal');
    expect(cellTone(balance('AL', 1))).toBe('low');
  });

  it('splits the usage bar into taken and pending, never past the whole', () => {
    expect(usageBar(balance('AL', 20, 5, 5))).toEqual({ taken: 25, pending: 25 });
    expect(usageBar(balance('AL', 10, 8, 6))).toEqual({ taken: 80, pending: 20 });
    expect(usageBar(balance('AL', 0))).toEqual({ taken: 0, pending: 0 });
  });

  it('sums a leave type company-wide', () => {
    const rows = [
      row(balance('AL', 15, 5), balance('CL', 6)),
      row(balance('AL', 25, 10), balance('CL', 6, 1.5)),
    ];
    expect(typeUsage(rows, 'AL')).toMatchObject({ taken: 15, entitled: 40, percent: 38 });
    expect(typeUsage(rows, 'CL')).toMatchObject({ taken: 1.5, entitled: 12, percent: 13 });
    expect(typeUsage(rows, 'ML')).toBeNull();
  });

  it('says where an entitlement comes from', () => {
    const type = { defaultDaysPerYear: 15 };
    expect(entitlementSource(type, { kind: 'policy', policy: policy({}) })).toBe(
      'Policy: managers (default 15)',
    );
    expect(
      entitlementSource(type, {
        kind: 'policy',
        policy: policy({ jobGradeId: null, name: 'Casual leave — all staff', accrual: 'Monthly' }),
      }),
    ).toBe('Base policy · all staff · earned monthly');
    expect(entitlementSource(type, { kind: 'default' })).toBe('Leave type default');
    expect(entitlementSource(type, { kind: 'too-early', needsMonths: 3 })).toBe(
      'Not entitled yet · needs 3 months of service',
    );
  });

  it('shortens names for headers and links', () => {
    expect(shortTypeName('Annual leave')).toBe('Annual');
    expect(shortTypeName('Leave')).toBe('Leave');
    expect(firstWord(' May Thu Kyaw ')).toBe('May');
  });
});
