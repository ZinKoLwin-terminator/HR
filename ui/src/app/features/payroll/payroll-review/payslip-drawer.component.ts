import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Payslip } from '../../../core/models/payroll.models';
import {
  changePercent,
  isCashPayslip,
  payslipPaidDays,
} from '../../../core/utilities/payroll-period';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { formatDuration } from '../../../shared/utilities/date.util';
import { amount, dayMonth, percentText } from '../employee-salaries/employee-salary-utils';

export interface PayslipDrawerData {
  payslips: readonly Payslip[];
  index: number;
  /** Net pay of each employee in the previous processed period (by employee id). */
  previousNet: ReadonlyMap<number, number>;
  /** "Oct" or null without a previous period. */
  previousLabel: string | null;
  /** Joining dates by employee id, for the part-month note. */
  joined: ReadonlyMap<number, string>;
  /** First day of the period. */
  periodStart: string;
  currency: string;
}

/** What the drawer asks the page to do when it closes. */
export type PayslipDrawerResult = { print: Payslip } | undefined;

/** One payslip of the run, opened from the review table; ‹ › step through the visible rows. */
@Component({
  selector: 'app-payslip-drawer',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, AvatarComponent],
  template: `
    @let p = payslip();
    <header class="head">
      <app-avatar [name]="p.employeeName" [size]="44" />
      <div class="head__text">
        <h2 mat-dialog-title>{{ p.employeeName }}</h2>
        <p>{{ p.employeeCode }} · {{ p.departmentName }}</p>
      </div>
      <button
        mat-icon-button
        type="button"
        aria-label="Previous payslip"
        [disabled]="index() === 0"
        (click)="step(-1)"
      >
        <mat-icon>chevron_left</mat-icon>
      </button>
      <button
        mat-icon-button
        type="button"
        aria-label="Next payslip"
        [disabled]="index() === data.payslips.length - 1"
        (click)="step(1)"
      >
        <mat-icon>chevron_right</mat-icon>
      </button>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body" aria-live="polite">
      <section class="net">
        <span class="net__label">Net pay · {{ p.periodName }}</span>
        <strong class="net__value">{{ data.currency }} {{ money(p.netSalary) }}</strong>
        <span class="net__meta">{{ versus() }}</span>
      </section>

      @if (p.daysEmployed < p.periodDays) {
        <p class="note">
          @if (joinedOn(); as j) {
            <strong>Joined {{ j }}</strong>
          } @else {
            <strong>Part month</strong>
          }
          Pays {{ paidDays().paid }} of {{ paidDays().of }} days.
        </p>
      }
      @if (cash()) {
        <p class="note">
          <strong>Payment: Cash.</strong> The payment method is Cash, or there is no usable bank
          account: paid in cash, not in the bank transfer file.
        </p>
      }

      <div class="facts">
        <div class="fact">
          <span>Days paid</span>
          <strong>{{ paidDays().paid }} / {{ paidDays().of }}</strong>
        </div>
        <div class="fact">
          <span>Overtime</span>
          <strong>{{ p.overtimeMinutes ? duration(p.overtimeMinutes) : '—' }}</strong>
        </div>
        <div class="fact">
          <span>Unpaid leave</span>
          <strong>{{
            p.unpaidLeaveDays
              ? p.unpaidLeaveDays + (p.unpaidLeaveDays === 1 ? ' day' : ' days')
              : '—'
          }}</strong>
        </div>
      </div>

      <h3 class="section section--earn">Earnings</h3>
      <dl class="lines">
        <div class="line">
          <dt>
            Basic salary
            @if (p.basicNote) {
              <span class="basis">{{ p.basicNote }}</span>
            } @else if (paidDays().prorated) {
              <span class="basis">{{ paidDays().paid }}/{{ paidDays().of }} days</span>
            }
          </dt>
          <dd>{{ money(p.basicSalary) }}</dd>
        </div>
        @for (l of p.earnings; track $index) {
          <div class="line">
            <dt>
              {{ l.name }} <span class="basis">{{ l.basis }}</span>
            </dt>
            <dd>{{ money(l.amount) }}</dd>
          </div>
        }
        <div class="line line--total">
          <dt>Gross pay</dt>
          <dd>{{ money(p.grossSalary) }}</dd>
        </div>
      </dl>

      <h3 class="section section--deduct">Deductions</h3>
      <dl class="lines">
        @for (l of p.deductions; track $index) {
          <div class="line">
            <dt>
              {{ l.name }} <span class="basis">{{ l.basis }}</span>
            </dt>
            <dd class="minus">− {{ money(l.amount) }}</dd>
          </div>
        } @empty {
          <div class="line">
            <dt>No deductions</dt>
            <dd>—</dd>
          </div>
        }
        <div class="line line--total">
          <dt>Total deductions</dt>
          <dd class="minus">− {{ money(p.totalDeductions) }}</dd>
        </div>
      </dl>

      <p class="foot-note">
        {{ p.positionTitle }} ·
        {{ cash() ? 'Payment: Cash' : 'Bank: ' + p.bankName + ' ' + p.accountMasked }}
      </p>
    </mat-dialog-content>

    <footer class="foot">
      <span>{{ index() + 1 }} of {{ data.payslips.length }}</span>
      <button mat-stroked-button type="button" (click)="print()">
        <mat-icon>print</mat-icon>Print payslip
      </button>
    </footer>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      --plus: var(--apex-active);
      --minus: light-dark(#c62828, #fca5a5);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 16px 14px 16px 20px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .head__text {
      flex: 1;
      min-width: 0;
      h2 {
        margin: 0;
        padding: 0;
        overflow: hidden;
        font-size: 18px;
        font-weight: 800;
        text-overflow: ellipsis;
        white-space: nowrap;
        &::before {
          display: none;
        }
      }
      p {
        margin: 0;
        font-size: 12.5px;
        color: var(--mat-sys-on-surface-variant);
      }
    }
    .body {
      flex: 1;
      max-height: none !important;
      padding: 18px 20px !important;
    }
    .net {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 16px 18px;
      border: 1px solid color-mix(in srgb, var(--plus) 30%, transparent);
      border-radius: 12px;
      background: color-mix(in srgb, var(--plus) 8%, var(--app-card-bg));
    }
    .net__label {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--plus);
    }
    .net__value {
      font-size: 30px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--plus);
    }
    .net__meta {
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .note {
      margin: 12px 0 0;
      padding: 10px 12px;
      border-radius: 10px;
      background: light-dark(#e0f2fe, rgb(3 105 161 / 25%));
      color: light-dark(#075985, #bae6fd);
      font-size: 13px;
      &--danger {
        background: light-dark(#fee2e2, rgb(185 28 28 / 25%));
        color: light-dark(#991b1b, #fecaca);
      }
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-top: 12px;
    }
    .fact {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      span {
        font-size: 12px;
        color: var(--mat-sys-on-surface-variant);
      }
      strong {
        font-size: 15px;
      }
    }
    .section {
      margin: 18px 0 6px;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      &--earn {
        color: var(--plus);
      }
      &--deduct {
        color: var(--minus);
      }
    }
    .lines {
      margin: 0;
    }
    .line {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 0;
      font-size: 13.5px;
      dt {
        min-width: 0;
      }
      dd {
        margin: 0;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      &--total {
        margin-top: 4px;
        padding-top: 8px;
        border-top: 1px dashed var(--mat-sys-outline-variant);
        font-weight: 800;
      }
    }
    .basis {
      margin-left: 4px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .minus {
      color: var(--minus);
    }
    .foot-note {
      margin: 16px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 20px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class PayslipDrawerComponent {
  protected readonly data = inject<PayslipDrawerData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<PayslipDrawerComponent, PayslipDrawerResult>);

  protected readonly index = signal(this.data.index);
  protected readonly payslip = computed(() => this.data.payslips[this.index()]);
  protected readonly cash = computed(() => isCashPayslip(this.payslip()));
  /** The days the basic was paid for, as it was prorated (4 of 30 on a 30-day fixed month). */
  protected readonly paidDays = computed(() => payslipPaidDays(this.payslip()));

  protected readonly versus = computed(() => {
    const p = this.payslip();
    const before = this.data.previousNet.get(p.employeeId);
    if (!this.data.previousLabel) return 'No earlier period to compare';
    if (before === undefined) return 'No payslip last month';
    const change = changePercent(p.netSalary, before);
    return change === null
      ? `${this.data.previousLabel}: ${amount(before)}`
      : `${change === 0 ? 'Same as' : percentText(change) + ' vs'} ${this.data.previousLabel}`;
  });

  protected readonly joinedOn = computed(() => {
    const p = this.payslip();
    const joined = this.data.joined.get(p.employeeId);
    // Only when the join falls inside this period.
    return joined && joined > this.data.periodStart ? dayMonth(joined, false) : null;
  });

  protected step(by: number): void {
    const next = this.index() + by;
    if (next >= 0 && next < this.data.payslips.length) this.index.set(next);
  }

  protected money(value: number): string {
    return amount(Math.round(value));
  }

  protected duration(minutes: number): string {
    return formatDuration(minutes);
  }

  protected print(): void {
    this.ref.close({ print: this.payslip() });
  }
}
