import { EmployeeShiftState, keptRotationAnchor } from './shift-assignment';
import { dayNumber } from './shift-rotation';

const state = (overrides: Partial<EmployeeShiftState> = {}): EmployeeShiftState => ({
  shiftId: 4,
  nextShiftId: null,
  nextShiftFrom: null,
  rotationPatternId: null,
  rotationAnchorDate: null,
  nextRotationPatternId: null,
  nextRotationAnchorDate: null,
  ...overrides,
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
      nextShiftFrom: '2027-01-10',
      nextRotationPatternId: P,
      nextRotationAnchorDate: '2027-01-08',
    });
    expect(keptRotationAnchor([scheduled], P, 6, '2027-01-20')).toBe('2027-01-08');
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
