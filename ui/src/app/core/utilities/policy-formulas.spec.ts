import {
  absenceExample,
  absenceFormula,
  bonusExample,
  bonusFormula,
  formatAmount,
  prorationExample,
  prorationFormula,
} from './policy-formulas';

const tiers = [
  { fromDays: 0, amount: 100000 },
  { fromDays: 0.5, amount: 50000 },
  { fromDays: 1.5, amount: 0 },
];

describe('policy formulas', () => {
  it('formats amounts with thousands separators and at most 2 decimals', () => {
    expect(formatAmount(450000)).toBe('450,000');
    expect(formatAmount(53225.806)).toBe('53,225.81');
  });

  describe('attendance bonus', () => {
    it('lists what is counted, each tier and the excluded grades', () => {
      const f = bonusFormula(tiers, 'MMK', ['YN-G4']);
      expect(f.formula).toContain('tier');
      expect(f.steps).toEqual([
        expect.stringContaining('approved leave days'),
        '0 days counted → MMK 100,000',
        '0.5–1 day counted → MMK 50,000',
        '1.5+ days counted → no bonus',
        'Not paid to job grades YN-G4.',
      ]);
    });

    it('leaves out the grade line when no grade is excluded', () => {
      expect(bonusFormula(tiers, 'MMK').steps).toHaveLength(4);
    });

    it('works out an example', () => {
      expect(bonusExample(tiers, 0, 'MMK')).toBe(
        '0 days counted is in the tier 0 days → MMK 100,000',
      );
      expect(bonusExample(tiers, 1, 'MMK')).toBe(
        '1 day counted is in the tier 0.5–1 day → MMK 50,000',
      );
      expect(bonusExample(tiers, 2, 'MMK')).toBe(
        '2 days counted is in the tier 1.5+ days → no bonus',
      );
    });
  });

  describe('absence deduction', () => {
    it('shows the divisor of a fixed month', () => {
      expect(absenceFormula('FixedDays', 30).formula).toBe(
        'Absence deduction = basic salary ÷ 30 × absent days',
      );
    });

    it('names working and calendar days', () => {
      expect(absenceFormula('WorkingDays', null).formula).toContain('working days of the month');
      expect(absenceFormula('CalendarDays', null).formula).toContain('calendar days of the month');
    });

    it('works out an example', () => {
      expect(absenceExample(450000, 30, 1, 'MMK')).toBe(
        '450,000 ÷ 30 × 1 day = MMK 15,000 deducted',
      );
      expect(absenceExample(500000, 30, 1.5, 'MMK')).toBe(
        '500,000 ÷ 30 × 1.5 days = MMK 25,000 deducted',
      );
    });
  });

  describe('salary proration', () => {
    it('shows the fixed month', () => {
      expect(prorationFormula('FixedDays', 30).formula).toBe(
        'Basic paid = basic salary × (30 − days not employed) ÷ 30',
      );
    });

    it('shows calendar days', () => {
      expect(prorationFormula('CalendarDays', null).formula).toBe(
        'Basic paid = basic salary × days employed ÷ days of the month',
      );
    });

    it('works out a part month on a fixed month', () => {
      // 31-day month, 5 days employed: 26 days not employed → 4 of 30 paid.
      expect(prorationExample(330000, 31, 5, 30, 'MMK')).toBe(
        '330,000 × (30 − 26) ÷ 30 = MMK 44,000 basic',
      );
    });

    it('pays a full month in full on a fixed month', () => {
      expect(prorationExample(330000, 31, 31, 30, 'MMK')).toBe(
        '330,000 (full month) = MMK 330,000 basic',
      );
    });

    it('shows days employed over the fixed days', () => {
      expect(prorationFormula('DaysEmployed', 30).formula).toBe(
        'Basic paid = basic salary × days employed ÷ 30 (at most the full salary)',
      );
    });

    it('works out a part month on days employed', () => {
      expect(prorationExample(500000, 31, 27, 30, 'MMK', true)).toBe(
        '500,000 × 27 ÷ 30 = MMK 450,000 basic',
      );
      expect(prorationExample(360000, 31, 30, 30, 'MMK', true)).toBe(
        '360,000 × 30 ÷ 30 = MMK 360,000 basic',
      );
    });

    it('leaves out the days employed after the fixed days, as payroll does', () => {
      // Joined on the 27th of a 31-day month: 5 days employed, the 31st is past the 30 fixed days.
      expect(prorationExample(330000, 31, 5, 30, 'MMK', true, 1)).toBe(
        '330,000 × 4 ÷ 30 = MMK 44,000 basic',
      );
    });

    it('works out a part month by calendar days', () => {
      expect(prorationExample(330000, 31, 5, null, 'MMK')).toBe(
        '330,000 × 5 ÷ 31 = MMK 53,225.81 basic',
      );
    });
  });
});
