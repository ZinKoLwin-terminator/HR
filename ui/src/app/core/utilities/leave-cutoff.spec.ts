import { applyCutoffText, leaveDeadline } from './leave-cutoff';

const day = { startTime: '09:00', endTime: '18:00', isNightShift: false, secondHalfStart: null };
const night = { startTime: '22:00', endTime: '06:00', isNightShift: true, secondHalfStart: null };

describe('leave cutoff', () => {
  it('counts from the shift start, or from the second half for afternoon leave', () => {
    const on = (date: string, time: string) => ({ date, time });
    expect(leaveDeadline('2027-03-01', day, null, 0)).toEqual(on('2027-03-01', '09:00'));
    expect(leaveDeadline('2027-03-01', day, 'Morning', 0)).toEqual(on('2027-03-01', '09:00'));
    expect(leaveDeadline('2027-03-01', day, 'Afternoon', 0)).toEqual(on('2027-03-01', '13:30'));
    expect(leaveDeadline('2027-03-01', day, null, 120)).toEqual(on('2027-03-01', '11:00'));
  });

  it('moves to the day before or after when the minutes cross midnight', () => {
    expect(leaveDeadline('2027-03-01', day, null, -600)).toEqual({
      date: '2027-02-28',
      time: '23:00',
    });
    expect(leaveDeadline('2027-03-01', night, 'Afternoon', 0)).toEqual({
      date: '2027-03-02',
      time: '02:00',
    });
  });

  it('describes the setting', () => {
    expect(applyCutoffText(null)).toBe('Any time');
    expect(applyCutoffText(0)).toBe('At shift start');
    expect(applyCutoffText(-60)).toBe('1 hour before shift start');
    expect(applyCutoffText(120)).toBe('2 hours after shift start');
    expect(applyCutoffText(45)).toBe('45 minutes after shift start');
  });
});
