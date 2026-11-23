import { AttendanceTrendDay } from '../../../core/models/attendance.models';
import {
  attendanceRate,
  delayLabel,
  departmentRows,
  latestScheduledBefore,
  segmentsOf,
  trendColumns,
} from './attendance-overview.view';

const day = (date: string, counts: Partial<AttendanceTrendDay> = {}): AttendanceTrendDay => {
  const c = { present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0, ...counts };
  return { date, ...c, scheduled: c.present + c.late + c.halfDay + c.absent + c.onLeave };
};

describe('attendance overview view helpers', () => {
  it('rates checked in (present, late, half day) against scheduled minus leave', () => {
    // 12 checked in of 13 expected (14 scheduled, 1 on leave) → 92%.
    expect(
      attendanceRate(day('2026-11-20', { present: 8, late: 3, halfDay: 1, absent: 1, onLeave: 1 })),
    ).toBe(92);
    expect(attendanceRate(day('2026-11-20', { absent: 2 }))).toBe(0);
    expect(attendanceRate(day('2026-11-22'))).toBeNull();
    expect(attendanceRate(day('2026-11-22', { onLeave: 2 }))).toBeNull();
  });

  it('builds bar segments in display order, skipping empty kinds', () => {
    const segments = segmentsOf(day('d', { present: 2, absent: 1, halfDay: 1 }), 4);
    expect(segments.map((s) => [s.kind, s.percent])).toEqual([
      ['present', 50],
      ['half', 25],
      ['absent', 25],
    ]);
  });

  it('scales department bars to the largest department', () => {
    const rows = departmentRows([
      {
        departmentId: 1,
        department: 'Eng',
        present: 3,
        late: 1,
        halfDay: 0,
        absent: 0,
        onLeave: 0,
        total: 4,
      },
      {
        departmentId: 2,
        department: 'IT',
        present: 0,
        late: 0,
        halfDay: 0,
        absent: 1,
        onLeave: 1,
        total: 2,
      },
    ]);
    expect(rows[0].segments.reduce((sum, s) => sum + s.percent, 0)).toBe(100);
    expect(rows[1].segments.map((s) => s.percent)).toEqual([25, 25]);
    expect(rows[1].checkedIn).toBe(0);
    expect(rows[1].label).toBe('IT: 0 of 2 checked in (1 on leave, 1 absent)');
  });

  it('turns the trend into columns: heights against the busiest day, gaps, selection', () => {
    const trend = [
      day('2026-11-14', { present: 5 }),
      day('2026-11-15'),
      day('2026-11-16', { present: 6, late: 2, halfDay: 1, absent: 1 }),
    ];
    const columns = trendColumns(trend, '2026-11-16', (d) => d);
    expect(columns.map((c) => c.height)).toEqual([50, 0, 100]);
    expect(columns.map((c) => c.weekday)).toEqual(['S', 'S', 'M']);
    expect(columns.map((c) => c.day)).toEqual([14, 15, 16]);
    expect(columns.map((c) => c.selected)).toEqual([false, false, true]);
    expect(columns[1].segments).toEqual([]);
    expect(columns[1].label).toBe('2026-11-15: nobody scheduled');
    expect(columns[2].rate).toBe(90);
    expect(columns[2].label).toBe(
      '2026-11-16: 10 scheduled, 6 present, 2 late, 1 half day, 1 absent, 90% checked in',
    );
  });

  it('finds the latest earlier day someone was scheduled', () => {
    const trend = [
      day('2026-11-20', { present: 1 }),
      day('2026-11-21', { present: 1 }),
      day('2026-11-22'),
    ];
    expect(latestScheduledBefore(trend, '2026-11-22')).toBe('2026-11-21');
    expect(latestScheduledBefore(trend, '2026-11-20')).toBeNull();
  });

  it('labels delays in minutes, then hours', () => {
    expect(delayLabel(34)).toBe('34 min');
    expect(delayLabel(69)).toBe('1h 09m');
  });
});
