import { compactAmount, gradeBandNote } from './job-grade-ladder';

const money = (n: number) => `MMK ${n.toLocaleString('en-US')}`;
const g1 = { code: 'G1', minSalary: 400_000, maxSalary: 700_000 };
const g2 = { code: 'G2', minSalary: 600_000, maxSalary: 1_000_000 };
const g3 = { code: 'G3', minSalary: 1_100_000, maxSalary: 1_500_000 };

describe('job-grade-ladder', () => {
  it('compactAmount shortens thousands and millions', () => {
    expect(compactAmount(650_000)).toBe('650K');
    expect(compactAmount(5_500_000)).toBe('5.5M');
    expect(compactAmount(8_000_000)).toBe('8M');
    expect(compactAmount(900)).toBe('900');
  });

  it('gradeBandNote describes the ends and the overlaps', () => {
    expect(gradeBandNote(g1, null, g2, money)).toBe(
      'This is the most junior grade. Overlaps G2 by MMK 100,000 at the top.',
    );
    expect(gradeBandNote(g2, g1, g3, money)).toBe(
      'Gap of MMK 100,000 up to G3. Overlaps G1 by MMK 100,000 at the bottom.',
    );
    expect(gradeBandNote(g3, g2, null, money)).toBe('This is the most senior grade.');
    expect(gradeBandNote(g1, null, null, money)).toBe('This is the only grade.');
  });
});
