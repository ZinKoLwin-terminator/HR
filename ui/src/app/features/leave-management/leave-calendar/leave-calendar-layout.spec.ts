import { LeaveCalendarDay, LeaveCalendarEntry } from '../../../core/models/leave.models';
import { addDays } from '../../../shared/utilities/date.util';
import { dayEntries, filterByStatus, layoutWeeks, shortTypeName } from './leave-calendar-layout';

/** Monday 2026-11-02 … Sunday 2026-11-15: two weeks. */
const START = '2026-11-02';

let nextId = 1;
function leave(
  name: string,
  startDate: string,
  endDate: string,
  status: LeaveCalendarEntry['status'] = 'Approved',
): LeaveCalendarEntry {
  const id = nextId++;
  return {
    applicationId: id,
    employeeId: id,
    employeeName: name,
    leaveTypeId: 1,
    leaveTypeName: 'Annual Leave',
    color: '#3f6fd8',
    status,
    halfDay: false,
    startDate,
    endDate,
    halfDayPeriod: null,
    departmentName: 'Sales',
  };
}

/** Days of the grid with each leave on the days it covers (as the data services return them). */
function grid(leaves: LeaveCalendarEntry[], weeks = 2): LeaveCalendarDay[] {
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const date = addDays(START, i);
    return {
      date,
      inMonth: true,
      isWeekend: i % 7 >= 5,
      holiday: null,
      entries: leaves.filter((l) => date >= l.startDate && date <= l.endDate),
    };
  });
}

describe('leave calendar layout', () => {
  it('draws one bar per leave per week and marks where it carries on', () => {
    const long = leave('Phyu Phyu Win', '2026-10-05', '2027-01-08');
    const short = leave('Zaw Lin Oo', '2026-11-03', '2026-11-06');
    const weeks = layoutWeeks(grid([long, short]));

    expect(weeks).toHaveLength(2);
    const [first, second] = weeks;
    expect(first.bars).toHaveLength(2);
    const longBar = first.bars.find((b) => b.entry === long)!;
    expect(longBar).toMatchObject({
      col: 0,
      span: 7,
      lane: 0,
      continuesBefore: true,
      continuesAfter: true,
    });
    expect(first.bars.find((b) => b.entry === short)).toMatchObject({
      col: 1,
      span: 4,
      lane: 1,
      continuesBefore: false,
      continuesAfter: false,
    });
    expect(second.bars).toHaveLength(1);
    expect(second.bars[0]).toMatchObject({ col: 0, span: 7, lane: 0 });
  });

  it('reuses a lane once the earlier leave has ended', () => {
    const a = leave('A', '2026-11-02', '2026-11-03');
    const b = leave('B', '2026-11-05', '2026-11-06');
    const [week] = layoutWeeks(grid([a, b], 1));
    expect(week.bars.map((bar) => bar.lane)).toEqual([0, 0]);
    expect(week.lanes).toBe(1);
  });

  it('counts leave beyond the lane limit as "+N more" under its days', () => {
    const people = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => leave(n, '2026-11-04', '2026-11-04'));
    const [week] = layoutWeeks(grid(people, 1), 4);
    expect(week.bars).toHaveLength(4);
    expect(week.lanes).toBe(4);
    expect(week.more).toEqual([{ col: 2, count: 2 }]);
  });

  it('keeps only approved or only waiting leave when asked', () => {
    const approved = leave('A', '2026-11-02', '2026-11-02');
    const waiting = leave('W', '2026-11-02', '2026-11-02', 'Submitted');
    const days = grid([approved, waiting], 1);
    expect(filterByStatus(days, 'all')[0].entries).toHaveLength(2);
    expect(filterByStatus(days, 'approved')[0].entries).toEqual([approved]);
    expect(filterByStatus(days, 'waiting')[0].entries).toEqual([waiting]);
  });

  it('lists a day by earliest start, then name, and shortens type names', () => {
    const later = leave('Aung', '2026-11-04', '2026-11-04');
    const earlier = leave('Zaw', '2026-11-01', '2026-11-04');
    const day = grid([later, earlier], 1)[2];
    expect(dayEntries(day).map((e) => e.employeeName)).toEqual(['Zaw', 'Aung']);
    expect(shortTypeName('Annual Leave')).toBe('Annual');
    expect(shortTypeName('Maternity leave')).toBe('Maternity');
    expect(shortTypeName('Leave')).toBe('Leave');
  });
});
