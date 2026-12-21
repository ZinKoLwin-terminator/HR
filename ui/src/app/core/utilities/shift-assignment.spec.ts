import { ScheduledShift } from '../models/employee.models';
import {
  EmployeeShiftState,
  assignmentTarget,
  cancelsScheduledMove,
  isUnchangedShiftAssignment,
  keptRotationAnchor,
  laterMoves,
} from './shift-assignment';
import { dayNumber } from './shift-rotation';

const state = (overrides: Partial<EmployeeShiftState> = {}): EmployeeShiftState => ({
  shiftId: 4,
  rotationPatternId: null,
  rotationAnchorDate: null,
  scheduledShifts: [],
  ...overrides,
});

const move = (effectiveFrom: string, shiftId: number | null): ScheduledShift => ({
  effectiveFrom,
  shiftId,
  rotationPatternId: null,
  rotationAnchorDate: null,
});

describe('several scheduled moves', () => {
  // On shift 4 today; shift 2 from 4 January, shift 3 from 18 January.
  const moves = [move('2027-01-04', 2), move('2027-01-18', 3)];
  const waiting = state({ scheduledShifts: moves });
  const to = (shiftId: number, effectiveFrom: string) =>
    [waiting, assignmentTarget({ shiftId, effectiveFrom }), effectiveFrom] as const;

  it('compares with what applies on the start date, not with today only', () => {
    // Shift 2 already applies from 4 to 17 January; shift 4 only until the 3rd.
    expect(isUnchangedShiftAssignment(...to(2, '2027-01-11'))).toBe(true);
    expect(isUnchangedShiftAssignment(...to(4, '2027-01-11'))).toBe(false);
    expect(isUnchangedShiftAssignment(...to(4, '2026-12-28'))).toBe(true);
    // The same shift is already scheduled for that very date.
    expect(isUnchangedShiftAssignment(...to(3, '2027-01-18'))).toBe(true);
    expect(isUnchangedShiftAssignment(...to(3, '2027-01-04'))).toBe(false);
  });

  it('cancels only the move that starts on the same date, by what applies before it', () => {
    expect(cancelsScheduledMove(...to(4, '2027-01-04'))).toBe(true);
    expect(isUnchangedShiftAssignment(...to(4, '2027-01-04'))).toBe(false);
    expect(cancelsScheduledMove(...to(2, '2027-01-18'))).toBe(true);
    // On another date nothing is cancelled, and today's shift does not cancel the second move.
    expect(cancelsScheduledMove(...to(4, '2027-01-05'))).toBe(false);
    expect(cancelsScheduledMove(...to(4, '2027-01-18'))).toBe(false);
  });

  it('a move to the shift that applies already anyway is cancelled, as the API does', () => {
    const redundant = state({ scheduledShifts: [move('2027-01-04', 4)] });
    const target = assignmentTarget({ shiftId: 4, effectiveFrom: '2027-01-04' });
    expect(isUnchangedShiftAssignment(redundant, target, '2027-01-04')).toBe(false);
    expect(cancelsScheduledMove(redundant, target, '2027-01-04')).toBe(true);
  });

  it('names the moves that stay after a new assignment', () => {
    expect(laterMoves(waiting, '2026-12-28')).toEqual(moves);
    expect(laterMoves(waiting, '2027-01-04')).toEqual([moves[1]]);
    expect(laterMoves(waiting, '2027-01-18')).toEqual([]);
  });
});

describe('keptRotationAnchor', () => {
  const P = 2;
  const onP = (anchor: string) => state({ rotationPatternId: P, rotationAnchorDate: anchor });

  it('keeps the anchor every selected employee shares on the same pattern', () => {
    expect(keptRotationAnchor([onP('2027-01-01')], P, 6, '2027-02-01')).toBe('2027-01-01');
    expect(keptRotationAnchor([onP('2027-01-01'), onP('2027-01-01')], P, 6, '2027-02-01')).toBe(
      '2027-01-01',
    );
    // A scheduled move to the pattern counts too.
    const scheduled = state({
      scheduledShifts: [
        {
          effectiveFrom: '2027-01-10',
          shiftId: null,
          rotationPatternId: P,
          rotationAnchorDate: '2027-01-08',
        },
      ],
    });
    expect(keptRotationAnchor([scheduled], P, 6, '2027-01-20')).toBe('2027-01-08');
    // One that starts after the new assignment does not.
    expect(keptRotationAnchor([scheduled], P, 6, '2027-01-09')).toBeNull();
  });

  it('suggests nothing when the employees differ, or one is not on the pattern', () => {
    expect(
      keptRotationAnchor([onP('2027-01-01'), onP('2027-01-02')], P, 6, '2027-02-01'),
    ).toBeNull();
    expect(keptRotationAnchor([onP('2027-01-01'), state()], P, 6, '2027-02-01')).toBeNull();
    expect(keptRotationAnchor([onP('2027-01-01')], 1, 14, '2027-02-01')).toBeNull();
    expect(keptRotationAnchor([onP('2027-01-01')], null, 6, '2027-02-01')).toBeNull();
    expect(keptRotationAnchor([], P, 6, '2027-02-01')).toBeNull();
    expect(keptRotationAnchor([onP('2027-01-01')], P, 6, null)).toBeNull();
  });

  it('moves an anchor the start date would refuse by whole cycles, keeping the phase', () => {
    // More than 366 days before the start date.
    const far = keptRotationAnchor([onP('2026-01-01')], P, 6, '2027-03-01')!;
    expect(far <= '2027-03-01').toBe(true);
    expect(dayNumber('2027-03-01') - dayNumber(far)).toBeLessThan(6);
    expect((dayNumber(far) - dayNumber('2026-01-01')) % 6).toBe(0);
    // After an earlier start date (a scheduled anchor).
    const later = keptRotationAnchor([onP('2027-01-20')], P, 6, '2027-01-10')!;
    expect(later).toBe('2027-01-08');
  });
});
