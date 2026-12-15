/**
 * Record codes such as "HR-TA" or "EMP001": letters, digits and dashes, starting with a letter or
 * digit. Users may type either case; a code is always stored and sent in upper case, so "fin" is
 * saved as "FIN" and counts as the same code. Same rule as the API's `RecordCodeRules`.
 */
export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]*$/;

/**
 * Upper-cases the ASCII letters a-z only. Any other character stays as it is, so a non-ASCII
 * letter (such as the Turkish dotless i, which `toUpperCase` turns into I) still fails the rule.
 */
export function upperCaseAscii(value: string): string {
  return value.replace(/[a-z]+/g, (letters) => letters.toUpperCase());
}

/** The stored form of a code: surrounding spaces removed, letters in upper case. */
export function normalizeCode(value: string): string {
  return upperCaseAscii(value.trim());
}

/** True when the code is valid once normalized (either letter case is accepted). */
export function isValidCode(value: string): boolean {
  return CODE_PATTERN.test(normalizeCode(value));
}
