import { SalaryAssignment } from '../../../core/models/payroll.models';
import {
  REMARKS_MAX,
  bandPosition,
  buildRows,
  changePercent,
  compactAmount,
  composeRemarks,
  noteMaxLength,
  parseRemarks,
  percentText,
  relativeDate,
  salaryKpis,
} from './employee-salary-utils';

const row = (
  id: number,
  employeeId: number,
  effectiveFrom: string,
  basicSalary: number,
  remarks = '',
): SalaryAssignment => ({ id, employeeId, structureId: 1, basicSalary, effectiveFrom, remarks });

describe('employee salary utils', () => {
  describe('reason in remarks', () => {
    it('writes the reason in front of the note and reads it back', () => {
      const remarks = composeRemarks('Annual revision', '  Good year ');
      expect(remarks).toBe('Annual revision · Good year');
      expect(parseRemarks(remarks)).toEqual({ reason: 'Annual revision', note: 'Good year' });
    });

    it('keeps the reason alone, the note alone, and unknown text as the note', () => {
      expect(composeRemarks('Promotion', '')).toBe('Promotion');
      expect(parseRemarks('Promotion')).toEqual({ reason: 'Promotion', note: '' });
      expect(composeRemarks(null, 'Fixed typo')).toBe('Fixed typo');
      expect(parseRemarks('Promotional bonus')).toEqual({
        reason: null,
        note: 'Promotional bonus',
      });
      expect(parseRemarks(null)).toEqual({ reason: null, note: '' });
    });

    it('leaves room for the reason inside the API limit', () => {
      expect(noteMaxLength(null)).toBe(REMARKS_MAX);
      const max = noteMaxLength('Correction');
      expect(composeRemarks('Correction', 'x'.repeat(max)).length).toBe(REMARKS_MAX);
    });
  });

  describe('rows', () => {
    const today = '2026-11-23';
    const rows = buildRows(
      [
        row(1, 7, '2025-01-01', 1000, 'Starting salary'),
        row(2, 7, '2026-01-01', 1100, 'Annual revision · Good year'),
        row(3, 7, '2026-12-01', 1210),
        row(4, 8, '2026-12-25', 500),
      ],
      today,
    );
    const byId = new Map(rows.map((r) => [r.assignment.id, r]));

    it('tells current, scheduled and past rows apart', () => {
      expect(byId.get(1)!.state).toBe('Past');
      expect(byId.get(2)!.state).toBe('Current');
      expect(byId.get(3)!.state).toBe('Scheduled');
      // Only a future row: nothing current yet.
      expect(byId.get(4)!.state).toBe('Scheduled');
    });

    it('works out the change against the row before and the next scheduled change', () => {
      expect(byId.get(1)!.changePercent).toBeNull();
      expect(byId.get(2)!.changePercent).toBe(10);
      expect(byId.get(3)!.changePercent).toBe(10);
      expect(byId.get(2)!.nextChange).toBe('2026-12-01');
      expect(byId.get(2)!.reason).toBe('Annual revision');
      expect(byId.get(2)!.note).toBe('Good year');
    });

    it('sums the summary tiles', () => {
      const k = salaryKpis(rows, today);
      expect(k.monthlyBasic).toBe(1100);
      expect(k.withSalary).toBe(1);
      expect(k.scheduled).toBe(2);
      expect(k.nextScheduled).toBe('2026-12-01');
      // Only revisions effective this year up to today count.
      expect(k.averageChange).toBe(10);
      expect(k.revisions).toBe(1);
    });
  });

  it('formats band, change, dates and amounts', () => {
    expect(bandPosition(650_000, 450_000, 800_000)).toBe(57);
    expect(bandPosition(100, 450, 800)).toBe(0);
    expect(bandPosition(5, 5, 5)).toBe(0);
    expect(changePercent(3_900_000, 4_200_000)).toBe(7.7);
    expect(changePercent(0, 10)).toBeNull();
    expect(percentText(7.7)).toBe('+7.7%');
    expect(percentText(-3)).toBe('–3.0%');
    expect(relativeDate('2026-11-18', '2026-11-23')).toBe('5 days ago');
    expect(relativeDate('2026-12-01', '2026-11-23')).toBe('in 8 days');
    expect(relativeDate('2026-01-01', '2026-11-23')).toBe('11 months ago');
    expect(relativeDate('2023-06-01', '2026-11-23')).toBe('3 years ago');
    expect(compactAmount(40_700_000)).toBe('40.7M');
    expect(compactAmount(850_000)).toBe('850K');
  });
});
