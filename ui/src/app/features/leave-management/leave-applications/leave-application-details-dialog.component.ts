import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { catchError, of } from 'rxjs';
import { LeaveApplication, LeaveBalance, LeaveType } from '../../../core/models/leave.models';
import { LeaveBalanceDataService } from '../../../core/services/data/leave-data.services';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import {
  LeaveDays,
  NO_DATES,
  balanceText,
  dateRangeLabel,
  dayPartText,
  remarksText,
  shortDate,
  statusTitle,
} from './leave-application-utils';
import { LeaveDayCellsComponent } from './leave-day-cells.component';
import { UnpaidDaysPanelComponent } from './unpaid-days-panel.component';

export interface LeaveApplicationDetailsData {
  application: LeaveApplication;
  person: { name: string; code: string };
  type: LeaveType | undefined;
  /** Who approved or rejected it, when known. */
  approverName: string | null;
  days: LeaveDays;
  canEdit: boolean;
  canDelete: boolean;
  canSubmit: boolean;
  /** Withdraw a waiting request. */
  canWithdraw: boolean;
  /** Cancel approved leave that has not started. */
  canCancel: boolean;
  /** Its unpaid days were changed in the dialog: the list should read the leave again. */
  unpaidDaysChanged?: () => void;
}

/** What the user chose; the page asks for confirmation and runs it. */
export type LeaveApplicationDetailsResult =
  'edit' | 'delete' | 'submit' | 'withdraw' | 'cancel' | undefined;

interface Step {
  title: string;
  hint: string;
  state: 'done' | 'todo' | 'good' | 'bad' | 'off';
}

/** One leave request: progress, the days it uses, balance, reason, document and remarks. */
@Component({
  selector: 'app-leave-application-details-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    AvatarComponent,
    LeaveDayCellsComponent,
    UnpaidDaysPanelComponent,
  ],
  templateUrl: './leave-application-details-dialog.component.html',
  styleUrl: './leave-application-details-dialog.component.scss',
})
export class LeaveApplicationDetailsDialogComponent {
  protected readonly data = inject<LeaveApplicationDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LeaveApplicationDetailsDialogComponent, LeaveApplicationDetailsResult>>(
      MatDialogRef,
    );
  private readonly balancesApi = inject(LeaveBalanceDataService);

  protected readonly a = this.data.application;
  protected readonly color = this.data.type?.color ?? '#6b7280';
  protected readonly statusText = statusTitle(this.a.status);
  protected readonly when = dateRangeLabel(this.a.startDate, this.a.endDate, true) || NO_DATES;
  /** "afternoon only", "morning only" or "half day"; empty for a full day. */
  protected readonly dayPart = this.a.halfDay
    ? this.a.halfDayPeriod
      ? `${dayPartText(this.a)} only`
      : 'half day'
    : '';

  /** The employee's balance for the year the leave starts in; hidden when it cannot be read. */
  private readonly balances = rxResource({
    stream: () =>
      this.balancesApi
        .getForEmployee(this.a.employeeId, Number((this.a.startDate ?? todayIso()).slice(0, 4)))
        .pipe(catchError(() => of([] as LeaveBalance[]))),
  });

  protected readonly balance = computed(() => {
    const balance = (safeValue(this.balances) ?? []).find(
      (b) => b.leaveTypeId === this.a.leaveTypeId,
    );
    const text = balanceText(this.a, balance);
    return text && this.data.days.skipsDays
      ? `${text} · weekends and holidays aren't counted`
      : text;
  });

  protected readonly steps: Step[] = this.buildSteps();

  /** Remarks box: green for an approval, red for a rejection, grey for a cancellation note. */
  protected readonly remarks = computed(() => {
    const text = remarksText(this.a);
    if (!text) return null;
    const by = this.data.approverName;
    switch (this.a.status) {
      case 'Approved':
        return { tone: 'good', title: by ? `Remarks from ${by}` : 'Approver remarks', text };
      case 'Rejected':
        return { tone: 'bad', title: by ? `Remarks from ${by}` : 'Reason for rejection', text };
      case 'Cancelled':
        return { tone: 'plain', title: 'Cancellation note', text };
      default:
        return null;
    }
  });

  protected close(result?: LeaveApplicationDetailsResult): void {
    this.dialogRef.close(result);
  }

  private buildSteps(): Step[] {
    const a = this.a;
    const by = this.data.approverName;
    const draft = a.status === 'Draft';
    const decision: Step = (() => {
      switch (a.status) {
        case 'Approved':
          return {
            title: 'Approved',
            hint: by ? `by ${by}` : this.on(a.actionedOn),
            state: 'good',
          };
        case 'Rejected':
          return { title: 'Rejected', hint: by ? `by ${by}` : this.on(a.actionedOn), state: 'bad' };
        case 'Cancelled':
          return { title: 'Cancelled', hint: this.on(a.actionedOn), state: 'off' };
        default:
          return { title: 'Decision', hint: 'Waiting', state: 'todo' };
      }
    })();
    return [
      {
        title: 'Draft',
        hint: draft ? `Created ${shortDate(a.appliedOn)}` : 'Created',
        state: 'done',
      },
      draft
        ? { title: 'Submitted', hint: 'Not sent yet', state: 'todo' }
        : { title: 'Submitted', hint: `Sent ${shortDate(a.appliedOn)}`, state: 'done' },
      decision,
    ];
  }

  private on(date: string | null): string {
    return date ? shortDate(date) : '';
  }
}
