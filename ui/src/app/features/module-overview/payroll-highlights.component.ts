import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { PayrollSummary } from '../../core/models/dashboard.models';
import { AppDatePipe } from '../../shared/pipes/app-date.pipe';
import { MoneyPipe } from '../../shared/pipes/money.pipe';

/** Payroll overview: the latest pay run and what needs doing before the next one. */
@Component({
  selector: 'app-payroll-highlights',
  imports: [DecimalPipe, MatButtonModule, MatIconModule, RouterLink, AppDatePipe, MoneyPipe],
  templateUrl: './payroll-highlights.component.html',
  styleUrl: './payroll-highlights.component.scss',
})
export class PayrollHighlightsComponent {
  /** The latest processed period, or null when none has been processed. */
  readonly payroll = input<PayrollSummary | null>(null);
  /** Current employees with no salary; null or 0 means nothing is waiting. */
  readonly missingSalaries = input<number | null>(null);

  /** Net pay as a share of gross pay, 0–100. */
  protected readonly netShare = computed(() => {
    const p = this.payroll();
    if (!p?.totalGross) return 0;
    return Math.min(100, Math.max(0, (p.totalNet / p.totalGross) * 100));
  });
}
