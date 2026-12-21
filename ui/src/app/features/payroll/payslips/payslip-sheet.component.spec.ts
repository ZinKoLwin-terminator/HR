import { TestBed } from '@angular/core/testing';
import { Payslip } from '../../../core/models/payroll.models';
import { PayslipSheetComponent } from './payslip-sheet.component';

const payslip: Payslip = {
  id: 7,
  runId: 1,
  periodName: 'October 2026',
  employeeId: 3,
  employeeCode: 'EMP003',
  employeeName: 'Fictional Person',
  departmentId: 2,
  departmentName: 'Finance',
  positionTitle: 'Analyst',
  companyName: 'Example Org',
  bankName: 'Example Bank',
  accountMasked: '•••• 4821',
  basicSalary: 1000,
  earnings: [{ code: 'TRN', name: 'Transport', basis: 'Fixed', amount: 100 }],
  deductions: [{ code: 'TAX', name: 'Income tax', basis: 'Sample rate', amount: 50 }],
  grossSalary: 1100,
  totalDeductions: 50,
  netSalary: 1050,
  periodDays: 31,
  daysEmployed: 31,
  workingDays: 22,
  unpaidLeaveDays: 0,
  overtimeMinutes: 0,
  generatedOn: '2026-10-31',
} as unknown as Payslip;

describe('PayslipSheetComponent (printed payslip)', () => {
  function render(value: Payslip) {
    const fixture = TestBed.createComponent(PayslipSheetComponent);
    fixture.componentRef.setInput('payslip', value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows period, employee, department, lines, totals and the demonstration note', () => {
    const text = render(payslip).textContent ?? '';
    for (const expected of [
      'October 2026',
      'Fictional Person',
      'EMP003',
      'Finance',
      'Transport',
      'Income tax',
      'Gross pay',
      'Net pay',
      'Total deductions',
      'demonstration',
    ]) {
      expect(text).toContain(expected);
    }
  });

  it('shows only the masked account', () => {
    const text = render(payslip).textContent ?? '';
    expect(text).toContain('Example Bank •••• 4821');
    // No run of digits long enough to be an account number appears anywhere on the sheet.
    expect(text).not.toMatch(/\d{8,}/);
  });

  it('shows "Payment: Cash" and no bank line on a Cash payslip', () => {
    const text =
      render({ ...payslip, paymentMethod: 'Cash', bankName: null, accountMasked: null })
        .textContent ?? '';
    expect(text).toContain('Payment');
    expect(text).toContain('Payment: Cash.');
    expect(text).not.toContain('Bank account');
    expect(text).not.toContain('bank transfer');
    expect(text).not.toContain('null');
  });

  it('shows whole amounts and net pay in words when nothing has a fraction', () => {
    const text = render(payslip).textContent ?? '';
    expect(text).toContain('One thousand fifty');
    expect(text).not.toMatch(/1,050\.00/);
  });

  it('shows two decimals on every amount when any line has a fraction, so lines add up', () => {
    const text =
      render({
        ...payslip,
        deductions: [{ code: 'TAX', name: 'Income tax', basis: 'Sample rate', amount: 50.29 }],
        totalDeductions: 50.29,
        netSalary: 1049.71,
      }).textContent ?? '';
    expect(text).toMatch(/1,049\.71/);
    expect(text).toMatch(/1,100\.00/);
  });

  it('says "Monthly" and the days paid of the month on a full month', () => {
    const el = render(payslip);
    expect(el.querySelector('.lines .basis')?.textContent?.trim()).toBe('Monthly');
    expect(el.querySelector('.attendance dd')?.textContent?.trim()).toBe('31 / 31');
  });

  it('says the days of the fixed month the basic was paid for, not the calendar days employed', () => {
    // Joined on 27 October: employed 5 of 31 days; a 30-day fixed month pays 4 of 30.
    const el = render({ ...payslip, daysEmployed: 5, paidDays: 4, paidDaysOf: 30 });
    expect(el.querySelector('.lines .basis')?.textContent?.trim()).toBe('Prorated, 4 of 30 days');
    expect(el.querySelector('.attendance dd')?.textContent?.trim()).toBe('4 / 30');
  });

  it('says the days of each salary when the salary changed in the month', () => {
    const basicNote = '14/31 days × 600000 + 17/31 days × 700000';
    const el = render({ ...payslip, basicNote });
    expect(el.querySelector('.lines .basis')?.textContent?.trim()).toBe(basicNote);
  });

  it('falls back to the days employed on a payslip stored without the days paid', () => {
    const el = render({ ...payslip, daysEmployed: 5 });
    expect(el.querySelector('.lines .basis')?.textContent?.trim()).toBe('Prorated, 5 of 31 days');
    expect(el.querySelector('.attendance dd')?.textContent?.trim()).toBe('5 / 31');
  });

  it('is labelled for assistive technology and carries a print date', () => {
    const el = render(payslip);
    expect(el.querySelector('article')?.getAttribute('aria-label')).toContain('Fictional Person');
    expect(el.querySelector('.print-only')?.textContent).toContain('Printed on');
  });
});
