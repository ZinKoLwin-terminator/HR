import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { PayslipBrandService } from './payslip-brand.service';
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
  imports: [AppDatePipe, DecimalPipe, MoneyPipe],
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
  private readonly logos = toSignal(inject(PayslipBrandService).logos$, {
    initialValue: new Map<string, string>() as ReadonlyMap<string, string>,
  });
  private readonly logoFailed = signal(false);
  /** The company's own logo, when it has one that loads; otherwise the sheet shows its initial. */
  protected readonly logoUrl = computed(() =>
    this.logoFailed() ? null : (this.logos().get(this.payslip().companyName) ?? null),
  );
  protected onLogoError(): void {
    this.logoFailed.set(true);
  }
  protected readonly today = new Date();
  protected readonly currency = this.settings.currencyCode;

  protected readonly digits = computed(() => (hasFractions(this.payslip()) ? 2 : 0));
  /** The amounts of the printed table, without the currency (it is named in the header). */
  protected readonly amountFormat = computed(() => `1.${this.digits()}-${this.digits()}`);
  protected readonly overtime = computed(() => formatDuration(this.payslip().overtimeMinutes));
  /** The days the basic was paid for, as it was prorated (4 of 30 on a 30-day fixed month). */
  protected readonly paidDays = computed(() => payslipPaidDays(this.payslip()));
  protected readonly netInWords = computed(() =>
    amountInWords(this.payslip().netSalary, this.currency()),
  );
  /** The earning lines, basic salary first. */
  protected readonly earningLines = computed(() => {
    const p = this.payslip();
    const days = this.paidDays();
    const basis = p.basicNote
      ? p.basicNote
      : days.prorated
        ? `Prorated, ${days.paid} of ${days.of} days`
        : 'Monthly';
    return [{ name: 'Basic salary', basis, amount: p.basicSalary }, ...p.earnings];
  });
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
