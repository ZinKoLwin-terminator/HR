import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { Observable, filter, switchMap } from 'rxjs';
import { LeaveApplication, LeaveUnpaidDay } from '../../../core/models/leave.models';
import { AuthService } from '../../../core/services/auth.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { LeaveApplicationDataService } from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { shortDate } from './leave-application-utils';

/**
 * The days of approved leave the sandwich rule found. An approver, never for their own leave, can
 * keep an unpaid day paid with a reason, or work the days out again.
 */
@Component({
  selector: 'app-unpaid-days-panel',
  imports: [MatButtonModule],
  template: `
    @if (days().length || canChange()) {
      <section aria-labelledby="unpaid-days-title">
        <p class="title" id="unpaid-days-title">Unpaid days (sandwich rule)</p>
        @if (days().length) {
          <ul>
            @for (d of days(); track d.date) {
              <li>
                <span class="text">
                  <strong>{{ date(d.date) }}</strong> · {{ outcome(d) }}
                </span>
                @if (canChange() && d.outcome === 'Unpaid') {
                  <button
                    mat-button
                    type="button"
                    [disabled]="busy()"
                    [attr.aria-label]="'Keep ' + date(d.date) + ' paid'"
                    (click)="waive(d)"
                  >
                    Keep paid
                  </button>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="none">None.</p>
        }
        @if (canChange()) {
          <button mat-stroked-button type="button" [disabled]="busy()" (click)="refresh()">
            Work out again
          </button>
          <span class="hint">After a holiday, the attendance or the rule changed</span>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .title {
      margin: 0 0 4px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    ul {
      margin: 0 0 8px;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 36px;
      font-size: 14px;
    }
    .text {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .none {
      margin: 0 0 8px;
      font-size: 14px;
    }
    .hint {
      margin-left: 8px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class UnpaidDaysPanelComponent {
  private readonly api = inject(LeaveApplicationDataService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);

  readonly application = input.required<LeaveApplication>();
  /** Whether the leave type follows the sandwich rule. */
  readonly covered = input(false);
  readonly changed = output<LeaveApplication>();

  private readonly saved = signal<LeaveApplication | null>(null);
  protected readonly busy = signal(false);
  protected readonly days = computed(() => (this.saved() ?? this.application()).unpaidDays ?? []);
  protected readonly canChange = computed(() => {
    const a = this.application();
    return (
      a.status === 'Approved' &&
      (this.covered() || this.days().length > 0) &&
      this.permissions.can('leave:Approve') &&
      this.auth.session()?.employeeId !== a.employeeId
    );
  });
  protected readonly date = (iso: string) => shortDate(iso, true);

  protected outcome(day: LeaveUnpaidDay): string {
    switch (day.outcome) {
      case 'Unpaid':
        return 'unpaid, deducted by payroll';
      case 'Waived':
        return `kept paid by ${day.waivedByName ?? 'an approver'}: ${day.reason ?? ''}`;
      case 'MonthClosed':
        return 'stayed paid: the payroll of its month was finished';
    }
  }

  protected waive(day: LeaveUnpaidDay): void {
    this.run(
      this.confirm
        .prompt({
          title: 'Keep this day paid?',
          message: `${this.date(day.date)} will be paid and uses a day of the leave balance again.`,
          label: 'Reason',
          required: true,
          confirmText: 'Keep paid',
          maxLength: 250,
        })
        .pipe(
          filter((reason): reason is string => reason !== null),
          switchMap((reason) => this.send(day, reason)),
        ),
      'The day stays paid.',
    );
  }

  protected refresh(): void {
    this.busy.set(true);
    this.run(
      this.api.refreshUnpaidDays(this.application().id),
      'The unpaid days were worked out again.',
    );
  }

  private send(day: LeaveUnpaidDay, reason: string): Observable<LeaveApplication> {
    this.busy.set(true);
    return this.api.waiveUnpaidDays(this.application().id, [day.date], reason);
  }

  private run(request: Observable<LeaveApplication>, message: string): void {
    request.subscribe({
      next: (application) => {
        this.busy.set(false);
        this.saved.set(application);
        this.changed.emit(application);
        this.toast.success(message);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.toast.error(error);
      },
    });
  }
}
