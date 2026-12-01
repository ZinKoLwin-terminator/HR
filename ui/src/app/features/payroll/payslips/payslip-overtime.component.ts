import { Component, computed, input } from '@angular/core';
import { PayslipOvertimeRow } from '../../../core/models/overtime-policy.models';
import { DAY_TYPE_LABELS } from '../../../core/utilities/overtime-policy-rules';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { formatDuration } from '../../../shared/utilities/date.util';
import { rateText } from '../overtime-policies/overtime-policy-utils';

/** How each approved overtime entry of a payslip was paid. Nothing is shown when there is none. */
@Component({
  selector: 'app-payslip-overtime',
  imports: [AppDatePipe, MoneyPipe],
  template: `
    @if (rows().length) {
      <section class="card" aria-labelledby="payslip-overtime-title">
        <h2 id="payslip-overtime-title">Overtime details</h2>
        <div class="wrap">
          <table aria-labelledby="payslip-overtime-title">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Kind</th>
                <th scope="col">Policy</th>
                <th scope="col" class="num">Approved</th>
                <th scope="col" class="num">Paid</th>
                <th scope="col">Rate</th>
                <th scope="col" class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              @for (r of view(); track $index) {
                <tr>
                  <td class="nowrap">{{ r.row.date | appDate }}</td>
                  <td>
                    {{ r.kind }}
                    @if (r.row.note) {
                      <span class="note">{{ r.row.note }}</span>
                    }
                  </td>
                  <td>{{ r.row.policyName }}</td>
                  <td class="num">{{ r.approved }}</td>
                  <td class="num">{{ r.paid }}</td>
                  <td class="nowrap">{{ r.rate }}</td>
                  <td class="num">{{ r.row.amount | money: 2 }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="hint">
          Amounts here are before rounding; the payslip rounds each line once. Sample rules only.
        </p>
      </section>
    }
  `,
  styles: `
    .card {
      margin-top: 16px;
      padding: 16px 20px;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-lg);
      background: var(--app-card-bg);
    }
    h2 {
      margin: 0 0 10px;
      font-size: 14px;
      font-weight: 700;
    }
    .wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12.5px;
    }
    th,
    td {
      padding: 7px 10px 7px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
      vertical-align: top;
    }
    th {
      font-size: 11px;
      font-weight: 700;
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .nowrap {
      white-space: nowrap;
    }
    .note {
      display: block;
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .hint {
      margin: 8px 0 0;
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class PayslipOvertimeComponent {
  readonly rows = input.required<readonly PayslipOvertimeRow[]>();

  protected readonly view = computed(() => {
    let previous: number | null = null;
    return this.rows().map((row) => {
      // The request's length is repeated on every row of an entry: show it once.
      const first = row.overtimeRecordId !== previous;
      previous = row.overtimeRecordId;
      return {
        row,
        kind: row.kind === 'NightPremium' ? 'Night premium' : DAY_TYPE_LABELS[row.dayType],
        approved: first ? formatDuration(row.approvedMinutes) : '',
        paid: row.kind === 'None' ? 'Not paid' : formatDuration(row.minutes),
        rate: row.rateType === null ? '—' : this.rate(row),
      };
    });
  });

  private rate(row: PayslipOvertimeRow): string {
    const text = rateText(row.rateType!, row.rateValue ?? 0);
    return row.hourlyRate === null
      ? text
      : `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(row.hourlyRate)} ${text}`;
  }
}
