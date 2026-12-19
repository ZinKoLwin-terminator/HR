import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { PendingLeaveItem } from '../../../core/models/dashboard.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  LeaveApplicationDataService,
  LeaveDecision,
} from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { leaveDays, leaveWarning } from '../dashboard-utils';

const UNDO_MS = 6000;
const REMARKS_MAX = 250;

/**
 * The leave requests waiting for a decision. An approver can approve (✓) or reject (✕, with a
 * reason) from here; the decision is held for a few seconds so it can be undone, then sent.
 */
@Component({
  selector: 'app-pending-leaves-card',
  imports: [DatePipe, RouterLink, MatIconModule, MatTooltipModule, AvatarComponent],
  template: `
    <section class="card" aria-labelledby="pending-heading">
      <div class="card__header">
        <div>
          <h2 id="pending-heading">Leave requests waiting</h2>
          <p>
            @if (waiting() > 0) {
              {{ waiting() }} waiting for {{ canDecide() ? 'you' : 'a decision' }}
            } @else {
              Nothing waiting
            }
          </p>
        </div>
        <a routerLink="/leave/approvals" class="link-button">Review all ›</a>
      </div>
      <ul class="list">
        @for (item of visible(); track item.id) {
          @let warning = warningFor(item);
          <li class="row">
            <app-avatar [name]="item.employeeName" [size]="38" />
            <div class="row__text">
              <span class="row__title"
                >{{ item.employeeName }} <span class="row__days">{{ days(item.days) }}</span></span
              >
              <span class="row__meta"
                >{{ item.leaveTypeName }} · {{ item.startDate | date: 'd MMM' }}
                @if (item.endDate !== item.startDate) {
                  – {{ item.endDate | date: 'd MMM' }}
                }
              </span>
              @if (warning) {
                <span class="row__warning" [attr.data-tone]="warning.tone">{{ warning.text }}</span>
              }
            </div>
            @if (canDecide()) {
              <div class="row__actions">
                <button
                  type="button"
                  class="decide decide--reject"
                  [disabled]="busy()"
                  (click)="reject(item)"
                  matTooltip="Reject"
                  [attr.aria-label]="'Reject leave for ' + item.employeeName"
                >
                  <mat-icon aria-hidden="true">close</mat-icon>
                </button>
                <button
                  type="button"
                  class="decide decide--approve"
                  [disabled]="busy()"
                  (click)="decide(item, 'Approved', '')"
                  matTooltip="Approve"
                  [attr.aria-label]="'Approve leave for ' + item.employeeName"
                >
                  <mat-icon aria-hidden="true">check</mat-icon>
                </button>
              </div>
            }
          </li>
        } @empty {
          <li class="done">
            <mat-icon aria-hidden="true">task_alt</mat-icon>
            <span>All caught up. No leave requests are waiting.</span>
          </li>
        }
      </ul>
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
    .card__header {
      margin-bottom: 0;
    }
    .list {
      list-style: none;
      margin: 0 -22px;
      padding: 0;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .row:last-child {
      border-bottom: 0;
    }
    .row__text {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .row__title {
      font: var(--mat-sys-title-small);
      font-weight: 600;
    }
    .row__days {
      margin-left: 4px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .row__meta {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .row__warning {
      font: var(--mat-sys-label-medium);
    }
    .row__warning[data-tone='danger'] {
      color: light-dark(#b45309, #ffb74d);
    }
    .row__warning[data-tone='warning'] {
      color: light-dark(#b45309, #ffb74d);
    }
    .row__actions {
      display: flex;
      gap: 8px;
      flex: none;
    }
    .decide {
      display: grid;
      place-items: center;
      width: 34px;
      height: 34px;
      padding: 0;
      border-radius: 8px;
      cursor: pointer;
    }
    .decide mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .decide:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .decide--reject {
      border: 1px solid light-dark(#f3c2c2, #6b2b2b);
      background: var(--app-card-bg);
      color: var(--mat-sys-error);
    }
    .decide--approve {
      border: 0;
      background: light-dark(var(--app-color-primary), var(--app-color-primary-lighter));
      color: #fff;
    }
    .decide:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .done {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 24px 22px;
      color: var(--mat-sys-on-surface-variant);
    }
    .done mat-icon {
      color: var(--app-color-success);
    }
  `,
})
export class PendingLeavesCardComponent {
  private readonly api = inject(LeaveApplicationDataService);
  private readonly dialogs = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);

  readonly items = input.required<PendingLeaveItem[]>();
  readonly total = input(0);
  readonly today = input.required<string>();
  /** Emits after a decision was saved, so the dashboard can refresh its figures. */
  readonly decided = output<void>();

  /** Decisions shown at once but not sent yet (the Undo window), plus those being sent. */
  private readonly held = signal<ReadonlySet<number>>(new Set());
  private readonly sending = signal(0);

  protected readonly canDecide = computed(() => this.permissions.can('leave:Approve'));
  protected readonly busy = computed(() => this.sending() > 0);
  protected readonly visible = computed(() => this.items().filter((i) => !this.held().has(i.id)));
  // Only held items still in the list count: after the refresh a decided request has left `total` already.
  protected readonly waiting = computed(() =>
    Math.max(0, this.total() - (this.items().length - this.visible().length)),
  );

  protected warningFor(item: PendingLeaveItem) {
    return leaveWarning(item, this.today());
  }

  protected days(value: number): string {
    return leaveDays(value);
  }

  protected reject(item: PendingLeaveItem): void {
    this.dialogs
      .prompt({
        title: `Reject leave for ${item.employeeName}?`,
        message: 'The employee sees this reason.',
        label: 'Reason',
        required: true,
        confirmText: 'Reject',
        destructive: true,
        maxLength: REMARKS_MAX,
      })
      .subscribe((reason) => {
        if (reason) this.decide(item, 'Rejected', reason);
      });
  }

  protected decide(item: PendingLeaveItem, decision: LeaveDecision, remarks: string): void {
    this.hold(item.id, true);
    const verb = decision === 'Approved' ? 'approved' : 'rejected';
    this.toast
      .successWithAction(`${item.leaveTypeName} for ${item.employeeName} ${verb}.`, 'Undo', UNDO_MS)
      .subscribe((undone) => {
        if (undone) {
          this.hold(item.id, false);
          this.toast.info(`Decision undone. ${item.employeeName}'s request is waiting again.`);
          return;
        }
        this.sending.update((n) => n + 1);
        this.api.decide(item.id, decision, remarks).subscribe({
          next: () => {
            this.sending.update((n) => n - 1);
            this.decided.emit();
          },
          error: (error: unknown) => {
            this.sending.update((n) => n - 1);
            this.hold(item.id, false);
            this.toast.error(error);
          },
        });
      });
  }

  private hold(id: number, on: boolean): void {
    this.held.update((set) => {
      const next = new Set(set);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }
}
