import { TestBed } from '@angular/core/testing';
import { PayslipOvertimeRow } from '../../../core/models/overtime-policy.models';
import { Payslip } from '../../../core/models/payroll.models';
import { PayslipOvertimeComponent } from './payslip-overtime.component';
import { PayslipSheetComponent } from './payslip-sheet.component';

const row = (o: Partial<PayslipOvertimeRow>): PayslipOvertimeRow => ({
  overtimeRecordId: 1,
  policyName: 'Default',
  date: '2026-11-03',
  kind: 'Overtime',
  dayType: 'Normal',
  approvedMinutes: 160,
  minutes: 120,
  rateType: 'Multiplier',
  rateValue: 1.5,
  hourlyRate: 4326.9231,
  amount: 12980.7692,
  note: null,
  ...o,
});

function render(rows: PayslipOvertimeRow[]) {
  const fixture = TestBed.createComponent(PayslipOvertimeComponent);
  fixture.componentRef.setInput('rows', rows);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('PayslipOvertimeComponent', () => {
  it('shows nothing without rows (payslips from before overtime policies)', () => {
    expect(render([]).textContent?.trim()).toBe('');
  });

  it('shows each row, the request once per entry, and why time was not paid', () => {
    const el = render([
      row({ note: 'Rounded from 160 minutes.' }),
      row({ minutes: 30, rateValue: 2, amount: 4326.9231 }),
      row({
        overtimeRecordId: 2,
        kind: 'NightPremium',
        rateType: 'FixedPerHour',
        rateValue: 500,
        hourlyRate: null,
      }),
      row({
        overtimeRecordId: 3,
        kind: 'None',
        dayType: 'RestDay',
        minutes: 0,
        rateType: null,
        rateValue: null,
        hourlyRate: null,
        amount: 0,
        note: 'No matching punches.',
      }),
    ]);
    const cells = Array.from(el.querySelectorAll('tbody tr')).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent?.trim()),
    );
    expect(cells[0][1]).toContain('Rounded from 160 minutes.');
    expect(cells[0].slice(3, 6)).toEqual(['2h 40m', '2h 00m', '4,326.92 ×1.5']);
    expect(cells[1][3]).toBe('');
    expect(cells[2][1]).toBe('Night premium');
    expect(cells[2][5]).toBe('500 per hour');
    expect(cells[3][1]).toContain('Rest day');
    expect(cells[3].slice(4, 6)).toEqual(['Not paid', '—']);
  });
});

it('the payslip sheet shows every overtime line, although they share the code OT', () => {
  const fixture = TestBed.createComponent(PayslipSheetComponent);
  fixture.componentRef.setInput('payslip', {
    id: 1,
    companyName: 'Example',
    employeeName: 'Fictional Person',
    earnings: [
      { code: 'OT', name: 'Overtime – Normal day', amount: 100, basis: '1 h × 100' },
      { code: 'OT', name: 'Overtime – Rest day', amount: 200, basis: '1 h × 200' },
    ],
    deductions: [],
    basicSalary: 0,
    grossSalary: 300,
    totalDeductions: 0,
    netSalary: 300,
  } as unknown as Payslip);
  fixture.detectChanges();
  const text = (fixture.nativeElement as HTMLElement).textContent;
  expect(text).toContain('Overtime – Normal day');
  expect(text).toContain('Overtime – Rest day');
});
