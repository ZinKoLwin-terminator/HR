import { DashboardSummary, PendingLeaveItem } from '../../core/models/dashboard.models';
import {
  attentionItems,
  compactNumber,
  headcountAxis,
  headcountChange,
  leaveDays,
  leaveWarning,
  payrollStage,
  recentPresence,
  relativeDay,
} from './dashboard-utils';

const TODAY = '2026-11-23';

function leave(over: Partial<PendingLeaveItem>): PendingLeaveItem {
  return {
    id: 1,
    employeeName: 'Test Person',
    leaveTypeName: 'Annual leave',
    startDate: '2026-11-30',
    endDate: '2026-11-30',
    days: 1,
    appliedOn: '2026-11-20',
    ...over,
  };
}

describe('dashboard utils', () => {
  it('names the day relative to today', () => {
    expect(relativeDay(TODAY, TODAY)).toBe('Today');
    expect(relativeDay('2026-11-24', TODAY)).toBe('Tomorrow');
    expect(relativeDay('2026-11-30', TODAY)).toBe('in 7 days');
    expect(relativeDay('2026-11-20', TODAY)).toBe('3 days ago');
  });

  it('shortens large amounts', () => {
    expect(compactNumber(136_700_000)).toBe('136.7M');
    expect(compactNumber(9_800_000)).toBe('9.8M');
    expect(compactNumber(54_000)).toBe('54K');
    expect(compactNumber(58)).toBe('58');
  });

  it('warns about backdated, imminent and clashing leave, most urgent first', () => {
    expect(leaveWarning(leave({ startDate: '2026-11-21' }), TODAY)).toEqual({
      text: 'Backdated — started 2 days ago',
      tone: 'danger',
    });
    expect(leaveWarning(leave({ startDate: '2026-11-24' }), TODAY)?.text).toBe('Starts tomorrow');
    expect(
      leaveWarning(leave({ othersOffInDepartment: 2, department: 'Sales' }), TODAY)?.text,
    ).toBe('2 others from Sales are off then');
    expect(leaveWarning(leave({}), TODAY)).toBeNull();
  });

  it('writes a half day as ½ day', () => {
    expect(leaveDays(0.5)).toBe('½ day');
    expect(leaveDays(1)).toBe('1 day');
    expect(leaveDays(3)).toBe('3 days');
  });

  it('takes the presence % of the last six working days, skipping empty days', () => {
    const point = (date: string, present: number) => ({
      date,
      present,
      late: 0,
      absent: 10 - present,
      onLeave: 0,
    });
    const days = recentPresence(
      [
        point('2026-11-14', 5),
        { date: '2026-11-15', present: 0, late: 0, absent: 0, onLeave: 0 },
        point('2026-11-16', 9),
        point('2026-11-17', 8),
        point('2026-11-18', 7),
        point('2026-11-19', 6),
        point('2026-11-20', 9),
        point('2026-11-21', 8),
      ],
      6,
    );
    expect(days.map((d) => d.percent)).toEqual([90, 80, 70, 60, 90, 80]);
  });

  it('sums joiners and exits and puts the axis on multiples of 5 around the data', () => {
    const points = [53, 54, 55, 58].map((headcount, i) => ({
      month: `2026-0${i + 1}`,
      headcount,
      joiners: 2,
      exits: 1,
    }));
    expect(headcountChange(points)).toEqual({ joined: 8, left: 4, net: 5, turnoverPercent: 7.3 });
    expect(headcountAxis([53, 58])).toEqual({ min: 50, max: 60 });
  });

  it('maps the run status to its workflow stage', () => {
    expect(payrollStage('Draft')).toBe(1);
    expect(payrollStage('Pending Approval')).toBe(2);
    expect(payrollStage('Paid')).toBe(4);
  });

  it('lists only the work the caller can act on', () => {
    const summary = {
      pendingLeaveApprovals: 7,
      pendingLeaves: [leave({ startDate: '2026-11-24' }), leave({ startDate: '2026-11-21' })],
      payroll: {
        periodName: 'November 2026',
        status: 'Pending Approval',
        payDate: '2026-11-30',
      },
      attention: {
        pendingOvertime: 2,
        oldestOvertimeRequestedOn: '2026-11-19',
        pendingAdjustments: 0,
        oldestAdjustmentDate: null,
        employeesWithoutSalary: 2,
        probationReviews: [{ employeeId: 9, name: 'Test Person', date: '2026-12-01' }],
      },
    } as unknown as DashboardSummary;

    const all = attentionItems(summary, () => true, TODAY);
    expect(all.map((i) => i.key)).toEqual(['leave', 'payroll', 'overtime', 'salary', 'probation']);
    expect(all[0].detail).toBe('1 starts tomorrow, 1 is backdated');
    expect(all[1].detail).toBe('Pending approval · pay date in 7 days');

    const none = attentionItems(summary, () => false, TODAY);
    expect(none.map((i) => i.key)).toEqual(['overtime', 'salary']);
  });
});
