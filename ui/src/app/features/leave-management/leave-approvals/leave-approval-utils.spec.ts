import { DatedLeaveApplication, LeaveBalance } from '../../../core/models/leave.models';
import { remarksText } from '../leave-applications/leave-application-utils';
import {
  TeamMember,
  actorName,
  balanceView,
  canDecide,
  countdown,
  coverTitle,
  queueOrder,
  teamCover,
} from './leave-approval-utils';

function app(over: Partial<DatedLeaveApplication>): DatedLeaveApplication {
  return {
    id: 1,
    applicationNo: 'LV-2026-0001',
    employeeId: 1,
    leaveTypeId: 1,
    startDate: '2026-11-25',
    endDate: '2026-11-27',
    days: 3,
    halfDay: false,
    halfDayPeriod: null,
    reason: 'Fictional reason.',
    documentName: null,
    status: 'Submitted',
    appliedOn: '2026-11-20',
    approverId: null,
    actionedOn: null,
    approverRemarks: null,
    ...over,
  };
}

const balance = (over: Partial<LeaveBalance>): LeaveBalance => ({
  leaveTypeId: 1,
  code: 'AL',
  name: 'Annual leave',
  color: '#3f6fd8',
  entitled: 15,
  taken: 9,
  pending: 2,
  available: 4,
  ...over,
});

describe('leave approvals: countdown', () => {
  it('marks a start within a week as soon and a start in the past as late', () => {
    expect(countdown('2026-11-25', '2026-11-22')).toEqual({ text: 'in 3 days', tone: 'soon' });
    expect(countdown('2026-11-22', '2026-11-22')).toEqual({ text: 'today', tone: 'soon' });
    expect(countdown('2026-11-23', '2026-11-22')).toEqual({ text: 'tomorrow', tone: 'soon' });
    expect(countdown('2026-11-30', '2026-11-22')).toEqual({ text: 'in 8 days', tone: 'plain' });
    expect(countdown('2026-11-20', '2026-11-22')).toEqual({
      text: 'started 2 days ago',
      tone: 'late',
    });
  });

  it('orders the queue by start date, then by how long the request has waited', () => {
    const later = app({ id: 1, startDate: '2026-12-01' });
    const sooner = app({ id: 2, startDate: '2026-11-24', appliedOn: '2026-11-21' });
    const soonerOlder = app({ id: 3, startDate: '2026-11-24', appliedOn: '2026-11-19' });
    expect([later, sooner, soonerOlder].sort(queueOrder).map((a) => a.id)).toEqual([3, 2, 1]);
  });
});

describe('leave approvals: own requests', () => {
  it('lets nobody decide their own request, except an account without an employee', () => {
    expect(canDecide(app({ employeeId: 5 }), 5)).toBe(false);
    expect(canDecide(app({ employeeId: 9 }), 5)).toBe(true);
    expect(canDecide(app({ employeeId: 5 }), null)).toBe(true);
    expect(canDecide(app({ employeeId: 9, status: 'Approved' }), 5)).toBe(false);
  });
});

describe('leave approvals: balance', () => {
  it('shows the days before and after the request, the request already being pending', () => {
    const view = balanceView(app({ days: 2 }), balance({}))!;
    expect(view.before).toBe(6);
    expect(view.after).toBe(4);
    expect(view.used).toBe(9);
    expect(view.otherWaiting).toBe(0);
    expect(view.over).toBe(false);
  });

  it('counts other waiting requests and shows how far over the balance a request is', () => {
    const view = balanceView(app({ days: 4 }), balance({ taken: 9, pending: 7, available: 0 }))!;
    expect(view.otherWaiting).toBe(3);
    expect(view.before).toBe(3);
    expect(view.after).toBe(-1);
    expect(view.over).toBe(true);
    expect(view.usedPct + view.waitingPct + view.requestPct).toBeCloseTo(100);
  });

  it('is unknown without a balance line', () => {
    expect(balanceView(app({}), undefined)).toBeNull();
  });
});

describe('leave approvals: team cover', () => {
  const people = new Map<number, TeamMember>(
    [
      { id: 1, name: 'Requester', departmentId: 10, employmentStatus: 'Active' as const },
      { id: 2, name: 'Teammate A', departmentId: 10, employmentStatus: 'Active' as const },
      { id: 3, name: 'Teammate B', departmentId: 10, employmentStatus: 'Probation' as const },
      { id: 4, name: 'Left', departmentId: 10, employmentStatus: 'Resigned' as const },
      { id: 5, name: 'Elsewhere', departmentId: 20, employmentStatus: 'Active' as const },
    ].map((p) => [p.id, p]),
  );
  const request = app({ id: 1, employeeId: 1 });

  it('lists teammates with approved or waiting leave on the same days, once each', () => {
    const all = [
      request,
      app({
        id: 2,
        employeeId: 2,
        startDate: '2026-11-26',
        endDate: '2026-11-26',
        status: 'Approved',
      }),
      app({ id: 3, employeeId: 2, startDate: '2026-11-27', endDate: '2026-11-27' }),
      app({ id: 4, employeeId: 3, startDate: '2026-11-27', endDate: '2026-11-30' }),
      app({ id: 5, employeeId: 5, status: 'Approved' }), // another department
      app({ id: 6, employeeId: 4, status: 'Approved' }), // no longer employed
      app({ id: 7, employeeId: 3, status: 'Rejected' }),
    ];
    const cover = teamCover(request, all, people)!;
    expect(cover.teammates).toBe(2);
    expect(cover.off.map((o) => [o.name, o.waiting])).toEqual([
      ['Teammate A', false],
      ['Teammate B', true],
    ]);
    expect(coverTitle(cover)).toBe('2 of 2 teammates also off');
  });

  it('ignores leave that does not share a day and says when everyone is available', () => {
    const all = [
      request,
      app({ id: 2, employeeId: 2, startDate: '2026-11-28', endDate: '2026-11-30' }),
    ];
    const cover = teamCover(request, all, people)!;
    expect(cover.off).toEqual([]);
    expect(coverTitle(cover)).toBe('All 2 teammates available');
  });

  it('is unknown when the requester’s department is not', () => {
    expect(teamCover(app({ employeeId: 99 }), [], people)).toBeNull();
  });
});

describe('leave approvals: decision history', () => {
  it('names the employee when they cancelled their own request', () => {
    const cancelled = app({ status: 'Cancelled', actionedByName: 'Pyae Phyo Kyaw' });
    expect(actorName(cancelled, 'Pyae Phyo Kyaw', null)).toBe('Employee');
    expect(actorName({ ...cancelled, actionedByName: 'HR Officer' }, 'Pyae Phyo Kyaw', null)).toBe(
      'HR Officer',
    );
    expect(actorName(app({ status: 'Approved' }), 'X', 'Daniel Carter')).toBe('Daniel Carter');
  });

  it('treats the old "Approved." and "Cancelled." filler as no remarks', () => {
    expect(remarksText({ approverRemarks: 'Approved.' })).toBeNull();
    expect(remarksText({ approverRemarks: ' Cancelled. ' })).toBeNull();
    expect(remarksText({ approverRemarks: null })).toBeNull();
    expect(remarksText({ approverRemarks: 'Enjoy the trip.' })).toBe('Enjoy the trip.');
  });
});
