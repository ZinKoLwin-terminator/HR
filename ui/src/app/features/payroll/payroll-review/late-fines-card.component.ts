import { Component, computed, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { Observable, filter } from 'rxjs';
import { PayrollRun, Payslip } from '../../../core/models/payroll.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { LateFineDataService } from '../../../core/services/data/late-fine-data.services';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { FineOutcome, fineOutcomes, isCapped } from '../../../core/utilities/late-fine';
import { addDays } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { amount, dayMonth } from '../employee-salaries/employee-salary-utils';

/** Days before the pay date the labour department expects the deduction form (Form 4). */
const FORM_DAYS_BEFORE_PAY = 7;

interface FineRow {
  key: string;
  payslip: Payslip;
  date: string;
  lateMinutes: number;
  rule: string;
  amount: number;
  outcome: FineOutcome;
  reason: string;
}

/** The late fines of a processed period: what is charged and why, what blocks approval, waivers. */
@Component({
  selector: 'app-late-fines-card',
  imports: [MatButtonModule, MatIconModule, RouterLink],
  template: `
    @if (slips().length) {
      <section class="card" aria-labelledby="fines-heading">
        <header class="head">
          <div>
            <h2 id="fines-heading">Late fines</h2>
            <p>
              @if (preview()) {
                Preview: {{ currency() }} {{ money(total()) }} would be deducted. Nothing is.
              } @else {
                {{ currency() }} {{ money(total()) }} deducted from {{ chargedCount() }} payslip{{
                  chargedCount() === 1 ? '' : 's'
                }}
              }
            </p>
          </div>
          <button
            mat-stroked-button
            type="button"
            [disabled]="!rows().length"
            (click)="downloadReport()"
          >
            <mat-icon>download</mat-icon>Fine report
          </button>
        </header>

        @if (!preview() && run().status !== 'Paid') {
          <p class="note">
            <mat-icon aria-hidden="true">event</mat-icon>
            <span
              >Check with your legal adviser: the deduction form (Form 4) is due by
              {{ formDue() }}.</span
            >
          </p>
        }
        @if (issuesError(); as message) {
          <p class="note note--warn" role="alert">
            <mat-icon aria-hidden="true">error</mat-icon><span>{{ message }}</span>
          </p>
        }
        @if (issues().length) {
          <div class="note note--warn" role="status">
            <mat-icon aria-hidden="true">warning</mat-icon>
            <div>
              <strong>Settle before approving</strong>
              <ul>
                @for (i of issues(); track i.payslipId + i.date) {
                  <li>
                    {{ i.employeeCode }} {{ i.employeeName }}, {{ day(i.date) }}:
                    @if (i.kind === 'Pending') {
                      adjustment request undecided.
                      <a routerLink="/attendance/adjustments">Open adjustments</a> or waive the
                      fine.
                    } @else {
                      attendance changed after processing. Return to draft and process again.
                    }
                  </li>
                }
              </ul>
            </div>
          </div>
        }
        @if (notes().length) {
          <div class="note">
            <mat-icon aria-hidden="true">info</mat-icon>
            <ul>
              @for (n of notes(); track n) {
                <li>{{ n }}</li>
              }
            </ul>
          </div>
        }

        @if (rows().length) {
          <div class="table-wrap">
            <table aria-label="Late fines">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Date</th>
                  <th scope="col" class="num">Late</th>
                  <th scope="col">Rule</th>
                  <th scope="col" class="num">Fine</th>
                  <th scope="col">Result</th>
                  <th scope="col"><span class="cdk-visually-hidden">Action</span></th>
                </tr>
              </thead>
              <tbody>
                @for (r of visible(); track r.key) {
                  <tr>
                    <td>
                      <strong>{{ r.payslip.employeeName }}</strong>
                      <span class="sub">{{ r.payslip.employeeCode }}</span>
                    </td>
                    <td>{{ day(r.date) }}</td>
                    <td class="num">{{ r.lateMinutes }} min</td>
                    <td>{{ r.rule }}</td>
                    <td class="num">{{ money(r.amount) }}</td>
                    <td>
                      {{ r.outcome }}
                      @if (r.reason) {
                        <span class="sub">{{ r.reason }}</span>
                      }
                    </td>
                    <td class="num">
                      @if (canChange()) {
                        @if (r.outcome === 'Waived') {
                          <button
                            mat-button
                            type="button"
                            [disabled]="busy()"
                            [attr.aria-label]="'Restore fine: ' + label(r)"
                            (click)="restore(r)"
                          >
                            Restore
                          </button>
                        } @else {
                          <button
                            mat-button
                            type="button"
                            [disabled]="busy()"
                            [attr.aria-label]="'Waive fine: ' + label(r)"
                            (click)="waive(r)"
                          >
                            Waive
                          </button>
                        }
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (rows().length > visible().length) {
            <footer class="foot">
              <button mat-stroked-button type="button" (click)="showAll.set(true)">
                Show all {{ rows().length }}
              </button>
            </footer>
          }
        } @else {
          <p class="empty">Nobody was late in this period.</p>
        }
        @if (cappedCount()) {
          <p class="empty">
            {{ cappedCount() }} payslip{{ cappedCount() === 1 ? ' reaches' : 's reach' }} the
            monthly limit. The rest is dropped, not carried over.
          </p>
        }
      </section>
    }
  `,
  styles: `
    .card {
      display: block;
      overflow: hidden;
      margin-bottom: 16px;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-lg);
      background: var(--app-card-bg);
      box-shadow: var(--app-shadow-sm);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 20px 12px;
    }
    h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 800;
    }
    .head p,
    .empty {
      margin: 2px 0 0;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .empty {
      padding: 0 20px 14px;
    }
    .note {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0 20px 12px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      font-size: 13px;
    }
    .note--warn {
      background: light-dark(#fff7ed, #431407);
      color: light-dark(#9a3412, #fed7aa);
    }
    .note ul {
      margin: 0;
      padding-left: 18px;
    }
    .note a {
      color: inherit;
      font-weight: 700;
    }
    .note mat-icon {
      flex: none;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13.5px;
    }
    th,
    td {
      padding: 8px 20px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
    }
    th {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .sub {
      display: block;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      padding: 12px 20px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
  `,
})
export class LateFinesCardComponent {
  readonly run = input.required<PayrollRun>();
  readonly payslips = input.required<readonly Payslip[]>();
  /** UX only; who may waive is the service's rule. */
  readonly canWaive = input(false);
  readonly currency = input('');
  readonly changed = output<void>();

  private readonly api = inject(LateFineDataService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);

  protected readonly busy = signal(false);
  protected readonly showAll = signal(false);

  /** Payslips a rule covered. */
  protected readonly slips = computed(() => this.payslips().filter((p) => p.fines));
  /** True when no payslip is charged under an On rule. */
  protected readonly preview = computed(() =>
    this.slips().every((p) => p.fines!.mode === 'Preview'),
  );
  protected readonly rows = computed<FineRow[]>(() =>
    this.slips().flatMap((payslip) => {
      const fines = payslip.fines!;
      const outcomes = fineOutcomes(fines.days, fines.freeOccurrences);
      return fines.days.map((d, i) => ({
        key: `${payslip.id}:${d.date}`,
        payslip,
        date: d.date,
        lateMinutes: d.lateMinutes,
        rule: fines.mode === 'Preview' ? `Preview · ${d.rule}` : d.rule,
        amount: d.amount,
        outcome: outcomes[i],
        reason: d.waiver ? `${d.waiver.reason} (${d.waiver.by})` : '',
      }));
    }),
  );
  protected readonly visible = computed(() =>
    this.showAll() ? this.rows() : this.rows().slice(0, 10),
  );
  protected readonly total = computed(() =>
    this.slips().reduce(
      (sum, p) =>
        sum + (this.preview() ? Math.min(p.fines!.total, p.fines!.limit) : p.fines!.charged),
      0,
    ),
  );
  protected readonly chargedCount = computed(
    () => this.slips().filter((p) => p.fines!.charged > 0).length,
  );
  protected readonly cappedCount = computed(
    () => this.slips().filter((p) => isCapped(p.fines!)).length,
  );
  protected readonly notes = computed(() =>
    this.slips().flatMap((p) => p.fines!.notes.map((n) => `${p.employeeCode} ${n}`)),
  );
  protected readonly canChange = computed(
    () => this.canWaive() && this.run().status === 'Pending Approval',
  );
  protected readonly formDue = computed(() =>
    dayMonth(addDays(this.run().payDate, -FORM_DAYS_BEFORE_PAY), true),
  );

  // Read again whenever the payslips were (after a waiver, or a reload).
  private readonly blockers = rxResource({
    params: () =>
      this.run().status === 'Pending Approval' && this.slips().length
        ? { runId: this.run().id, slips: this.slips() }
        : undefined,
    stream: ({ params }) => this.api.issues(params.runId),
  });
  protected readonly issues = computed(() => safeValue(this.blockers) ?? []);
  protected readonly issuesError = computed(() =>
    this.blockers.error() ? errorMessage(this.blockers.error()) : '',
  );

  protected money(value: number): string {
    return amount(Math.round(value));
  }

  protected day(iso: string): string {
    return dayMonth(iso, false);
  }

  protected label(row: FineRow): string {
    return `${row.payslip.employeeName}, ${this.day(row.date)}`;
  }

  protected waive(row: FineRow): void {
    this.confirm
      .prompt({
        title: 'Waive this fine?',
        message: `${this.label(row)}: ${row.lateMinutes} min late. The waiver stays when the period is processed again.`,
        label: 'Reason',
        confirmText: 'Waive fine',
      })
      .pipe(filter((text): text is string => text !== null))
      .subscribe((reason) =>
        this.act(this.api.waive(row.payslip.id, row.date, reason), 'Fine waived.'),
      );
  }

  protected restore(row: FineRow): void {
    this.act(this.api.restore(row.payslip.id, row.date), 'Fine restored.');
  }

  private act(request: Observable<Payslip>, message: string): void {
    this.busy.set(true);
    request.subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.success(message);
        this.changed.emit();
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.toast.error(error);
      },
    });
  }

  /** One line per late day, plus what each payslip is charged (CSV). */
  protected downloadReport(): void {
    // A leading =, +, - or @ would be run as a formula by a spreadsheet.
    const cell = (v: string | number) => {
      const text = String(v);
      return `"${(/^[=+\-@]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
    };
    const lines = [
      ['Employee code', 'Employee', 'Date', 'Late minutes', 'Rule', 'Fine', 'Result', 'Waiver'],
      ...this.rows().map((r) => [
        r.payslip.employeeCode,
        r.payslip.employeeName,
        r.date,
        r.lateMinutes,
        r.rule,
        r.amount.toFixed(2),
        r.outcome,
        r.reason,
      ]),
      [],
      ['Employee code', 'Employee', 'Total before limit', 'Limit', 'Deducted'],
      ...this.slips()
        .filter((p) => p.fines!.days.length)
        .map((p) => [
          p.employeeCode,
          p.employeeName,
          p.fines!.total.toFixed(2),
          p.fines!.limit.toFixed(2),
          p.fines!.charged.toFixed(2),
        ]),
    ].map((row) => row.map(cell).join(','));
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `late-fines-sample-${this.run().startDate.slice(0, 7)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
