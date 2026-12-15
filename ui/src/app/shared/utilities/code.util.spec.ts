import { isValidCode, normalizeCode, upperCaseAscii } from './code.util';

describe('code.util', () => {
  it('accepts letters, digits and dashes in either case', () => {
    for (const code of ['FIN', 'fin', 'Fin-2', 'hr-ta', 'EMP001', '2FA']) {
      expect(isValidCode(code)).toBe(true);
    }
  });

  it('refuses spaces, other symbols and a leading dash', () => {
    for (const code of ['fi n', '-FIN', 'fin_', 'FIN.', '', 'ı']) {
      expect(isValidCode(code)).toBe(false);
    }
  });

  it('stores a code trimmed and in upper case, touching only the letters a-z', () => {
    expect(normalizeCode(' fin-2 ')).toBe('FIN-2');
    expect(normalizeCode('FIN')).toBe('FIN');
    expect(upperCaseAscii('ab ı ß')).toBe('AB ı ß');
  });
});
