import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { OvertimeRecord, ShiftRef } from '../../../core/models/attendance.models';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { parseIsoDate } from '../../../shared/utilities/date.util';
import { hours, overtimeBar } from './overtime-utils';

export interface OvertimeDetailsData {
  record: OvertimeRecord;
  name: string;
  code: string;
  shift: ShiftRef | null;
  /** Approve and reject are offered (pending, the Approve permission, not the user's own entry). */
  canDecide: boolean;
  /** Delete is offered (pending and the Delete permission). */
  canDelete: boolean;
  /** Opened from the row's Reject button: the remarks box gets the focus. */
  rejecting: boolean;
}

export type OvertimeDetailsResult =
  | { action: 'approve'; remarks: string }
  | { action: 'reject'; remarks: string }
  | { action: 'delete' };

/** One overtime entry: times against the shift, reason, history, and the decision for a pending one. */
@Component({
  selector: 'app-overtime-details-dialog',
  imports: [
    DatePipe,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    AvatarComponent,
    StatusBadgeComponent,
  ],
  template: `
    <header class="head">
      <app-avatar [name]="data.name" [size]="40" />
      <div class="head__text">
        <h2 mat-dialog-title>{{ data.name }}</h2>
        <p>
          <app-status-badge [status]="r.status" />
          <span>{{ data.code }} · {{ date | date: 'EEE, d MMM y' }}</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body body--tight-top">
      <section class="panel" aria-label="Overtime hours">
        <div class="panel__top">
          <div>
            <span class="caps">Overtime</span>
            <span class="times">{{ r.startTime }} – {{ r.endTime }}</span>
          </div>
          <div class="total">
            <span class="caps">Total</span>
            <span class="total__value">{{ total }}</span>
          </div>
        </div>
        <div class="bar" aria-hidden="true">
          @if (bar.shift; as s) {
            <span class="bar__shift" [style.left.%]="s.left" [style.width.%]="s.width"></span>
          }
          <span
            class="bar__ot"
            [style.left.%]="bar.overtime.left"
            [style.width.%]="bar.overtime.width"
          ></span>
        </div>
        <div class="legend">
          <span>
            @if (data.shift; as s) {
              {{ s.name }} {{ s.startTime }} – {{ s.endTime }}
            } @else {
              Shift not known
            }
          </span>
          <span>{{ bar.caption }}</span>
        </div>
      </section>

      <section>
        <h3 class="caps">Reason</h3>
        <p class="reason">{{ r.reason || '—' }}</p>
      </section>

      <section class="history" aria-label="History">
        <ol>
          <li>
            <span class="dot dot--done" aria-hidden="true"></span>
            <div>
              <span class="history__title">Requested</span>
              <span class="history__sub">Submitted {{ requested | date: 'd MMM y' }}</span>
            </div>
          </li>
          <li>
            <span class="dot" [attr.data-status]="r.status" aria-hidden="true"></span>
            <div>
              @if (r.status === 'Pending') {
                <span class="history__title">Waiting for a decision</span>
                <span class="history__sub">HR or the line manager can approve</span>
              } @else {
                <span class="history__title"
                  >{{ r.status }} by {{ r.decidedBy || 'an approver' }}</span
                >
                <span class="history__sub">
                  @if (decided) {
                    {{ decided | date: 'd MMM y' }}
                  }
                  @if (decisionRemarks) {
                    · “{{ decisionRemarks }}”
                  }
                </span>
              }
            </div>
          </li>
        </ol>
      </section>

      @if (data.canDecide) {
        <section class="remarks">
          <label class="label" for="ot-remarks">
            Remarks <span class="muted">(required to reject)</span>
          </label>
          <textarea
            id="ot-remarks"
            rows="2"
            maxlength="250"
            placeholder="Shown to the employee"
            [class.invalid]="remarksError()"
            [attr.aria-invalid]="remarksError()"
            [attr.aria-describedby]="remarksError() ? 'ot-remarks-error' : null"
            [attr.cdkFocusInitial]="data.rejecting ? '' : null"
            [value]="remarks()"
            (input)="onRemarks($any($event.target).value)"
          ></textarea>
          @if (remarksError()) {
            <p class="error" id="ot-remarks-error" role="alert">
              Add a reason so the employee knows why.
            </p>
          }
        </section>
      }
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (data.canDelete && r.status === 'Pending') {
        <button mat-button type="button" class="delete" (click)="close({ action: 'delete' })">
          <mat-icon>delete</mat-icon>Delete
        </button>
      }
      <span class="spacer"></span>
      @if (data.canDecide) {
        <button mat-stroked-button type="button" class="reject" (click)="reject()">
          <mat-icon>close</mat-icon>Reject
        </button>
        <button mat-flat-button type="button" class="approve" (click)="approve()">
          <mat-icon>check</mat-icon>Approve
        </button>
      } @else {
        <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      }
    </mat-dialog-actions>
  `,
  styleUrl: '../approvals/approval-dialog.scss',
  styles: `
    .panel__top {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px;
    }
    .times {
      font-size: 22px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .total {
      text-align: right;
    }
    .total__value {
      font-size: 22px;
      font-weight: 800;
      color: var(--apex-active);
    }
    .bar {
      position: relative;
      height: 8px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      overflow: hidden;
    }
    .bar__shift,
    .bar__ot {
      position: absolute;
      top: 0;
      bottom: 0;
    }
    .bar__shift {
      background: light-dark(#cbd5e1, #475569);
    }
    .bar__ot {
      border-radius: 999px;
      background: light-dark(var(--app-color-primary-lighter), var(--app-color-accent));
    }
    .legend {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class OvertimeDetailsDialogComponent {
  protected readonly data = inject<OvertimeDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<OvertimeDetailsDialogComponent, OvertimeDetailsResult>>(MatDialogRef);

  protected readonly r = this.data.record;
  protected readonly date = parseIsoDate(this.r.date);
  protected readonly requested = this.r.requestedOn ? parseIsoDate(this.r.requestedOn) : this.date;
  protected readonly decided = this.r.decidedOn ? parseIsoDate(this.r.decidedOn) : null;
  protected readonly total = hours(this.r.minutes);
  protected readonly bar = overtimeBar(this.r.startTime, this.r.endTime, this.data.shift);
  /** The approver's remarks, without the placeholder the mock stores ("Approved." / "Rejected."). */
  protected readonly decisionRemarks =
    this.r.remarks && this.r.remarks !== `${this.r.status}.` ? this.r.remarks : '';

  protected readonly remarks = signal('');
  private readonly rejectTried = signal(false);
  protected readonly remarksError = computed(() => this.rejectTried() && !this.remarks().trim());

  protected onRemarks(value: string): void {
    this.remarks.set(value);
  }

  protected approve(): void {
    this.close({ action: 'approve', remarks: this.remarks().trim() });
  }

  protected reject(): void {
    this.rejectTried.set(true);
    if (this.remarks().trim()) {
      this.close({ action: 'reject', remarks: this.remarks().trim() });
    } else {
      document.getElementById('ot-remarks')?.focus();
    }
  }

  protected close(result: OvertimeDetailsResult): void {
    this.dialogRef.close(result);
  }
}
