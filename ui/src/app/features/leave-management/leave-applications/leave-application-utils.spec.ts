import { Holiday } from '../../../core/models/attendance.models';
import { LeaveApplication, LeaveBalance } from '../../../core/models/leave.models';
import {
  balanceText,
  canCancelApproved,
  dateRangeLabel,
  leaveDays,
  overlapsRange,
  startsSoon,
  statusLabel,
} from './leave-application-utils';

const holiday = (date: string, name: string, companyId: number | null = null): Holiday =>
  ({ id: 1, date, name, type: 'Public', companyId }) as Holiday;

const app = (changes: Partial<LeaveApplication>): LeaveApplication =>
  ({
    id: 1,
    status: 'Submitted',
    startDate: '2026-11-26',
    endDate: '2026-11-26',
    days: 1,
    halfDay: false,
    ...changes,
  }) as LeaveApplication;

const balance = (available: number): LeaveBalance => ({
  leaveTypeId: 2,
  code: 'CL',
  name: 'Casual leave',
  color: '#0f9d76',
  entitled: 6,
  taken: 0,
  pending: 0,
  available,
});

describe('leave application helpers', () => {
  const weekend = [0, 6];

  it('marks each day as leave, weekend or holiday and counts only working days', () => {
    // Thu 24 Dec – Mon 28 Dec 2026: Christmas on Friday, then a weekend
    const days = leaveDays(
      '2026-12-24',
      '2026-12-28',
      false,
      weekend,
      [holiday('2026-12-25', 'Christmas Day')],
      5,
    );
    expect(days.cells.map((c) => c.kind)).toEqual([
      'leave',
      'holiday',
      'weekend',
      'weekend',
      'leave',
    ]);
    expect(days.cells[0]).toMatchObject({ weekday: 'THU', day: '24', note: 'leave' });
    expect(days.cells[1].note).toBe('Christmas Day');
    expect(days.count).toBe(2);
    expect(days.skipsDays).toBe(true);
  });

  it('applies only holidays for every company or the employee’s own company', () => {
    const holidays = [holiday('2026-12-24', 'Company day', 9)];
    expect(leaveDays('2026-12-24', '2026-12-24', false, weekend, holidays, 5).count).toBe(1);
    expect(leaveDays('2026-12-24', '2026-12-24', false, weekend, holidays, 9).count).toBe(0);
  });

  it('counts a half day as 0.5 and draws at most 14 cells', () => {
    const half = leaveDays('2026-11-26', '2026-11-26', true, weekend, [], null);
    expect(half.count).toBe(0.5);
    expect(half.cells[0].note).toBe('half day');

    const long = leaveDays('2026-11-02', '2026-11-30', false, weekend, [], null);
    expect(long.cells).toHaveLength(14);
    expect(long.more).toBe(15);
    expect(long.count).toBe(21);
  });

  it('returns nothing for a reversed range', () => {
    expect(leaveDays('2026-11-30', '2026-11-02', false, weekend, [], null).cells).toEqual([]);
  });

  it('writes date ranges compactly', () => {
    expect(dateRangeLabel('2026-12-10', '2026-12-12')).toBe('Thu 10 – Sat 12 Dec');
    expect(dateRangeLabel('2026-11-30', '2026-12-04')).toBe('Mon 30 Nov – Fri 4 Dec');
    expect(dateRangeLabel('2026-11-26', '2026-11-26', true)).toBe('Thu 26 Nov 2026');
    expect(dateRangeLabel('2026-12-31', '2027-01-04')).toBe('Thu 31 Dec 2026 – Mon 4 Jan 2027');
  });

  it('flags waiting or approved leave that starts within a week', () => {
    const today = '2026-11-22';
    expect(startsSoon(app({ startDate: '2026-11-25' }), today)).toBe('In 3 days');
    expect(startsSoon(app({ startDate: '2026-11-23' }), today)).toBe('Tomorrow');
    expect(startsSoon(app({ startDate: '2026-12-10' }), today)).toBeNull();
    expect(startsSoon(app({ startDate: '2026-11-25', status: 'Draft' }), today)).toBeNull();
  });

  it('allows cancelling approved leave only before it starts', () => {
    const today = '2026-11-22';
    expect(canCancelApproved(app({ status: 'Approved', startDate: '2026-11-23' }), today)).toBe(
      true,
    );
    expect(canCancelApproved(app({ status: 'Approved', startDate: '2026-11-22' }), today)).toBe(
      false,
    );
  });

  it('shows the balance before and after a counted request, else what is available', () => {
    expect(balanceText(app({ days: 0.5 }), balance(5.5))).toBe(
      'Casual leave balance: 6 → 5.5 days',
    );
    expect(balanceText(app({ status: 'Draft' }), balance(6))).toBe(
      'Casual leave balance: 6 days available',
    );
    expect(balanceText(app({}), undefined)).toBeNull();
  });

  it('calls submitted requests "Waiting"', () => {
    expect(statusLabel('Submitted')).toBe('Waiting');
    expect(statusLabel('Approved')).toBe('Approved');
  });
});

describe('overlapsRange', () => {
  const leave = app({ startDate: '2026-12-14', endDate: '2026-12-18' });

  it('keeps leave whose dates touch the range', () => {
    expect(overlapsRange(leave, '2026-12-16', '2026-12-16')).toBe(true);
    expect(overlapsRange(leave, '2026-12-18', '2026-12-20')).toBe(true);
    expect(overlapsRange(leave, '2026-12-10', '2026-12-14')).toBe(true);
  });

  it('drops leave outside the range', () => {
    expect(overlapsRange(leave, '2026-12-19', '2026-12-31')).toBe(false);
    expect(overlapsRange(leave, '2026-12-01', '2026-12-13')).toBe(false);
  });

  it('keeps everything, undated drafts too, without a range', () => {
    const draft = app({ status: 'Draft', startDate: null, endDate: null });
    expect(overlapsRange(draft, null, null)).toBe(true);
    expect(overlapsRange(leave, null, null)).toBe(true);
    expect(overlapsRange(draft, '2026-12-16', '2026-12-16')).toBe(false);
  });
});
