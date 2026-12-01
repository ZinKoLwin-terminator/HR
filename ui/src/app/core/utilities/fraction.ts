/**
 * Exact arithmetic for pay rules: a fraction of two BigInts. Decimal inputs (12.5, 899999.99) are read
 * digit by digit, so no binary rounding error can move a half cent the wrong way.
 */
export interface Fraction {
  readonly n: bigint;
  /** Always positive. */
  readonly d: bigint;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b;
  while (y > 0n) [x, y] = [y, x % y];
  return x;
}

function reduced(n: bigint, d: bigint): Fraction {
  const sign = d < 0n ? -1n : 1n;
  const divisor = gcd(n, d * sign) || 1n;
  return { n: (n * sign) / divisor, d: (d * sign) / divisor };
}

export const ZERO: Fraction = { n: 0n, d: 1n };

/** The exact value of a decimal number as it is written (0.1 is one tenth). */
export function fraction(value: number): Fraction {
  if (!Number.isFinite(value)) return ZERO;
  let text = String(value);
  if (text.includes('e')) text = value.toFixed(12);
  const [whole, decimals = ''] = text.split('.');
  return reduced(BigInt(whole + decimals), 10n ** BigInt(decimals.length));
}

export function ratio(n: number, d: number): Fraction {
  return divide(fraction(n), fraction(d));
}

export function add(a: Fraction, b: Fraction): Fraction {
  return reduced(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function multiply(...factors: readonly Fraction[]): Fraction {
  return factors.reduce((a, b) => reduced(a.n * b.n, a.d * b.d));
}

export function divide(a: Fraction, b: Fraction): Fraction {
  return reduced(a.n * b.d, a.d * b.n);
}

/** Negative when a < b, 0 when equal, positive when a > b. */
export function compare(a: Fraction, b: Fraction): number {
  const difference = a.n * b.d - b.n * a.d;
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

/** Rounded to `digits` decimals, half away from zero. */
export function round(value: Fraction, digits: number): number {
  const scale = 10n ** BigInt(digits);
  const size = value.n < 0n ? -value.n : value.n;
  const scaled = (2n * size * scale + value.d) / (2n * value.d);
  // Number("12.34") is the closest double to the decimal text.
  const text = scaled.toString().padStart(digits + 1, '0');
  const cut = text.length - digits;
  const rounded = Number(digits ? `${text.slice(0, cut)}.${text.slice(cut)}` : text);
  return value.n < 0n ? -rounded : rounded;
}
