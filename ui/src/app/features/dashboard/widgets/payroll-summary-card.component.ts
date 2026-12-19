import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { PayrollSummary } from '../../../core/models/dashboard.models';
import { PermissionService } from '../../../core/services/permission.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { MoneyPipe } from '../../../shared/pipes/money.pipe';
import { PAYROLL_STAGES, compactNumber, payrollStage, relativeDay } from '../dashboard-utils';

/** The latest processed payroll run: net pay, the change, where it is in its workflow. */
@Component({
  selector: 'app-payroll-summary-card',
  imports: [
    AppDatePipe,
    MoneyPipe,
    DecimalPipe,
    MatButtonModule,
    MatIconModule,
    RouterLink,
    AvatarComponent,
  ],
  template: `
    <section class="card" aria-labelledby="payroll-heading">
      <div class="card__header">
        <div>
          <h2 id="payroll-heading">Payroll</h2>
          @if (payroll(); as p) {
            <p>{{ p.periodName }} · pay date {{ p.payDate | appDate }}</p>
          } @else {
            <p>No processed period yet</p>
          }
        </div>
        <a routerLink="/payroll/processing" class="link-button">Open run ›</a>
      </div>
      @if (payroll(); as p) {
        <div class="status">
          <span class="chip" [attr.data-status]="p.status">{{ p.status }}</span>
          @if (p.processedOn) {
            <span class="muted">Processed {{ p.processedOn | appDate }}</span>
          }
        </div>
        <p class="label">Net pay</p>
        <p class="hero">{{ p.totalNet | money }}</p>
        <p class="delta" [class.delta--down]="p.netChangePercent < 0">
          {{ p.netChangePercent > 0 ? '+' : '' }}{{ p.netChangePercent | number: '1.1-1' }}% vs
          previous period
        </p>
        <dl class="tiles">
          <div>
            <dt>Payslips</dt>
            <dd>{{ p.employeeCount }}</dd>
          </div>
          <div>
            <dt>Gross</dt>
            <dd [title]="p.totalGross | money">{{ compact(p.totalGross) }}</dd>
          </div>
          <div>
            <dt>Deductions</dt>
            <dd class="negative" [title]="p.totalDeductions | money">
              − {{ compact(p.totalDeductions) }}
            </dd>
          </div>
        </dl>
        <ol class="stages" [attr.aria-label]="'Payroll stage: ' + stages[stage() - 1]">
          @for (s of stages; track s; let i = $index) {
            <li
              [class.stages__item--done]="i < stage()"
              [class.stages__item--current]="i === stage() - 1"
              [attr.aria-current]="i === stage() - 1 ? 'step' : null"
            >
              <span class="stages__bar" aria-hidden="true"></span>{{ s }}
            </li>
          }
        </ol>
        <div class="spacer"></div>
        @if (p.status === 'Pending Approval') {
          <p class="note">
            @if (p.processedBy) {
              <app-avatar [name]="p.processedBy" [size]="26" />
              <span
                >Processed by <strong>{{ p.processedBy }}</strong
                >; another payroll approver must approve it · pay date {{ payDue() }}</span
              >
            } @else {
              <mat-icon aria-hidden="true">hourglass_top</mat-icon>
              <span>Waiting for approval · pay date {{ payDue() }}</span>
            }
          </p>
          @if (canApprove()) {
            <a mat-flat-button class="primary" routerLink="/payroll/processing"
              ><mat-icon aria-hidden="true">check</mat-icon>Review and approve</a
            >
          }
        }
      } @else {
        <p class="muted">Process a payroll period to see its figures here.</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .card {
      height: 100%;
      display: flex;
      flex-direction: column;
    }
    .status {
      display: flex;
      align-items: center;
      gap: 10px;
      font: var(--mat-sys-body-small);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      font: var(--mat-sys-label-medium);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .chip::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .chip[data-status='Pending Approval'] {
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    .chip[data-status='Approved'],
    .chip[data-status='Paid'] {
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .label {
      margin: 16px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .hero {
      margin: 2px 0 0;
      font-size: 30px;
      line-height: 1.15;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--apex-active);
    }
    .delta {
      margin: 2px 0 0;
      font: var(--mat-sys-label-large);
      color: var(--apex-active);
    }
    .delta--down {
      color: var(--mat-sys-error);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 16px 0 0;
    }
    .tiles div {
      padding: 8px 12px;
      border-radius: 10px;
      border: 1px solid var(--mat-sys-outline-variant);
    }
    dt {
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 2px 0 0;
      font: var(--mat-sys-title-small);
      font-weight: 650;
      font-variant-numeric: tabular-nums;
    }
    .negative {
      color: var(--mat-sys-error);
    }
    .stages {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
      list-style: none;
      margin: 16px 0 0;
      padding: 0;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .stages__bar {
      display: block;
      height: 4px;
      margin-bottom: 6px;
      border-radius: 2px;
      background: var(--mat-sys-surface-container-highest);
    }
    .stages__item--done .stages__bar {
      background: light-dark(var(--app-color-primary-lighter), var(--app-color-accent));
    }
    .stages__item--done {
      color: var(--mat-sys-on-surface);
    }
    .stages__item--current {
      font-weight: 700;
    }
    .spacer {
      flex: 1;
      min-height: 12px;
    }
    .note {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0 0 12px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid light-dark(#f6d58a, #6b4b00);
      background: light-dark(#fffaeb, #2e2200);
      color: var(--app-on-warning-container);
      font: var(--mat-sys-body-small);
    }
    .note mat-icon {
      font-size: 20px;
      width: 20px;
      height: 20px;
    }
    .primary {
      width: 100%;
      background: var(--app-color-primary);
      color: #fff;
    }
  `,
})
export class PayrollSummaryCardComponent {
  private readonly permissions = inject(PermissionService);
  readonly payroll = input.required<PayrollSummary | null>();
  readonly today = input.required<string>();

  protected readonly stages = PAYROLL_STAGES;
  protected readonly stage = computed(() => {
    const p = this.payroll();
    return p ? payrollStage(p.status) : 1;
  });
  protected readonly payDue = computed(() => {
    const p = this.payroll();
    return p ? relativeDay(p.payDate, this.today()).toLowerCase() : '';
  });
  protected readonly canApprove = computed(() => this.permissions.can('payroll:Approve'));

  protected compact(value: number): string {
    return compactNumber(value);
  }
}
