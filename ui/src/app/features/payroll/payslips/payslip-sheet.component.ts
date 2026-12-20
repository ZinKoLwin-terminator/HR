import { Component, computed, inject, input } from '@angular/core';
import { PayrollRun, Payslip } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { isCashPayslip, payslipPaidDays } from '../../../core/utilities/payroll-period';
import { formatDuration } from '../../../shared/utilities/date.util';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { YearToDate, amountInWords, hasFractions } from './payslip-support';

/**
 * One payslip as a document: shown on the payslip screen and repeated, one per page, when a run is
 * printed. Prints the masked account only, because that is all the payslip holds; a Cash payslip
 * shows "Payment: Cash" instead.
 *
 * Amounts are shown in whole units unless a line on this payslip has a fractional part; then every
 * amount shows two decimals, so the printed lines always add up to the totals.
 */
@Component({
  selector: 'app-payslip-sheet',
  imports: [AppDatePipe, MoneyPipe],
  templateUrl: './payslip-sheet.component.html',
  styleUrl: './payslip-sheet.component.scss',
})
export class PayslipSheetComponent {
  readonly payslip = input.required<Payslip>();
  /** The payslip's run, for the pay date, period dates and payment state. Optional. */
  readonly run = input<PayrollRun | null>(null);
  /** Year-to-date totals from the employee's payslips. Left out when not known (e.g. printing a run). */
  readonly ytd = input<YearToDate | null>(null);

  private readonly settings = inject(AppSettingsService);
  protected readonly today = new Date();
  protected readonly currency = this.settings.currencyCode;

  protected readonly digits = computed(() => (hasFractions(this.payslip()) ? 2 : 0));
  protected readonly overtime = computed(() => formatDuration(this.payslip().overtimeMinutes));
  /** The days the basic was paid for, as it was prorated (4 of 30 on a 30-day fixed month). */
  protected readonly paidDays = computed(() => payslipPaidDays(this.payslip()));
  protected readonly netInWords = computed(() =>
    amountInWords(this.payslip().netSalary, this.currency()),
  );
  protected readonly paid = computed(() => this.run()?.status === 'Paid');
  protected readonly cash = computed(() => isCashPayslip(this.payslip()));
  /** Year-to-date deductions: each line when there are two or fewer, otherwise the total. */
  protected readonly ytdDeductions = computed(() => {
    const ytd = this.ytd();
    if (!ytd) return [];
    return ytd.deductions.length > 0 && ytd.deductions.length <= 2
      ? ytd.deductions.map((d) => ({ label: `${d.name}, year to date`, amount: d.amount }))
      : [{ label: 'Deductions, year to date', amount: ytd.totalDeductions }];
  });
}
