/** A grade's place in the salary ladder. */
export interface GradeBand {
  code: string;
  minSalary: number;
  maxSalary: number;
}

/** Short amount for tight spaces: 650000 → "650K", 5500000 → "5.5M". */
export function compactAmount(value: number): string {
  const trim = (n: number) => String(Math.round(n * 10) / 10);
  if (Math.abs(value) >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (Math.abs(value) >= 1_000) return `${trim(value / 1_000)}K`;
  return String(value);
}

/**
 * One sentence on how a grade's band sits against its neighbours, e.g. "This is the most junior
 * grade. Overlaps G2 by MMK 100,000 at the top."
 */
export function gradeBandNote(
  grade: GradeBand,
  below: GradeBand | null,
  above: GradeBand | null,
  money: (n: number) => string,
): string {
  const parts: string[] = [];
  if (!below && !above) return 'This is the only grade.';
  if (!below) parts.push('This is the most junior grade.');
  if (!above) parts.push('This is the most senior grade.');
  if (above) {
    const overlap = grade.maxSalary - above.minSalary;
    parts.push(
      overlap > 0
        ? `Overlaps ${above.code} by ${money(overlap)} at the top.`
        : overlap < 0
          ? `Gap of ${money(-overlap)} up to ${above.code}.`
          : `Meets ${above.code} at the top.`,
    );
  }
  if (below) {
    const overlap = below.maxSalary - grade.minSalary;
    if (overlap > 0) parts.push(`Overlaps ${below.code} by ${money(overlap)} at the bottom.`);
  }
  return parts.join(' ');
}
