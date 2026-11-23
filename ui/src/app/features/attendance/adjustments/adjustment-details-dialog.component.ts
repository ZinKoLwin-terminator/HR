import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { AttendanceAdjustment } from '../../../core/models/attendance.models';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { parseIsoDate } from '../../../shared/utilities/date.util';
import { AdjustmentChange, AdjustmentEffect } from './adjustment-utils';

export interface AdjustmentDetailsData {
  request: AttendanceAdjustment;
  name: string;
  code: string;
  /** Recorded against requested lines, and what approving does (worked out by the page). */
  changes: readonly AdjustmentChange[];
  effects: readonly AdjustmentEffect[];
  /** Approve and reject are offered (pending, the Approve permission, not the user's own request). */
  canDecide: boolean;
  /** Delete is offered (pending and the Delete permission). */
  canDelete: boolean;
  /** Opened from the row's Reject button: the remarks box gets the focus. */
  rejecting: boolean;
}

export type AdjustmentDetailsResult =
  | { action: 'approve'; remarks: string }
  | { action: 'reject'; remarks: string }
  | { action: 'delete' };

/** One adjustment request: recorded against requested times, effect, reason, history, decision. */
@Component({
  selector: 'app-adjustment-details-dialog',
  imports: [
    DatePipe,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    AvatarComponent,
    StatusBadgeComponent,
  ],
  template: `
    <header class="head head--ruled">
      <app-avatar [name]="data.name" [size]="40" />
      <div class="head__text">
        <h2 mat-dialog-title>{{ data.name }}</h2>
        <p>
          <app-status-badge [status]="r.status" />
          <span>{{ data.code ? data.code + ' · ' : '' }}{{ date | date: 'EEE, d MMM y' }}</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <div class="compare-box">
        <table class="compare" aria-label="Recorded and requested times">
          <thead>
            <tr>
              <th scope="col"><span class="cdk-visually-hidden">Field</span></th>
              <th scope="col">Recorded</th>
              <th scope="col">Requested</th>
            </tr>
          </thead>
          <tbody>
            @for (line of data.changes; track line.label) {
              <tr>
                <th scope="row">{{ line.label }}</th>
                <td class="old" [class.old--missing]="line.recorded.startsWith('no ')">
                  {{ line.recorded }}
                </td>
                <td class="new" [class.new--same]="line.note === 'no change'">
                  {{ line.requested }}
                  @if (line.note) {
                    <span class="delta" [class.delta--same]="!line.changed">{{ line.note }}</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @if (data.effects.length) {
        <div class="effects" role="group" aria-label="Effect">
          @for (e of data.effects; track e.kind) {
            <span class="effect" [attr.data-kind]="e.kind">{{ e.label }}</span>
          }
        </div>
      }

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
              <span class="history__sub"
                >Submitted {{ requested | date: 'd MMM' }} by {{ data.name }}</span
              >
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
                  @if (r.status === 'Approved') {
                    · applied to the attendance record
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
          <label class="label" for="adj-remarks">
            Remarks <span class="muted">(required to reject)</span>
          </label>
          <textarea
            id="adj-remarks"
            rows="2"
            maxlength="250"
            placeholder="Shown to the employee"
            [class.invalid]="remarksError()"
            [attr.aria-invalid]="remarksError()"
            [attr.aria-describedby]="remarksError() ? 'adj-remarks-error' : null"
            [attr.cdkFocusInitial]="data.rejecting ? '' : null"
            [value]="remarks()"
            (input)="remarks.set($any($event.target).value)"
          ></textarea>
          @if (remarksError()) {
            <p class="error" id="adj-remarks-error" role="alert">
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
  styleUrls: ['../approvals/approval-dialog.scss', './adjustment-effects.scss'],
  styles: `
    .compare-box {
      overflow: hidden;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .compare {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      font-variant-numeric: tabular-nums;
    }
    .compare th,
    .compare td {
      padding: 8px 12px;
      text-align: left;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .compare tbody tr:last-child th,
    .compare tbody tr:last-child td {
      border-bottom: 0;
    }
    .compare thead th {
      padding-top: 7px;
      padding-bottom: 7px;
      background: var(--mat-sys-surface-container-low);
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .compare tbody th {
      width: 30%;
      font-size: 12px;
      font-weight: 500;
      color: var(--mat-sys-on-surface-variant);
    }
    .old {
      width: 35%;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .old--missing {
      font-weight: 500;
      font-style: italic;
    }
    .new {
      width: 35%;
      font-weight: 800;
      color: var(--mat-sys-on-surface);
    }
    .new--same {
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .delta {
      margin-left: 4px;
      font-size: 11px;
      font-weight: 700;
      color: light-dark(#0f766e, #5eead4);
    }
    .delta--same {
      font-weight: 500;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class AdjustmentDetailsDialogComponent {
  protected readonly data = inject<AdjustmentDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<AdjustmentDetailsDialogComponent, AdjustmentDetailsResult>>(MatDialogRef);

  protected readonly r = this.data.request;
  protected readonly date = parseIsoDate(this.r.date);
  protected readonly requested = this.r.requestedOn ? parseIsoDate(this.r.requestedOn) : this.date;
  protected readonly decided = this.r.decidedOn ? parseIsoDate(this.r.decidedOn) : null;
  /** The approver's remarks, without the placeholder the mock stores ("Approved." / "Rejected."). */
  protected readonly decisionRemarks =
    this.r.remarks && this.r.remarks !== `${this.r.status}.` ? this.r.remarks : '';

  protected readonly remarks = signal('');
  private readonly rejectTried = signal(false);
  protected readonly remarksError = computed(() => this.rejectTried() && !this.remarks().trim());

  protected approve(): void {
    this.close({ action: 'approve', remarks: this.remarks().trim() });
  }

  protected reject(): void {
    this.rejectTried.set(true);
    if (this.remarks().trim()) {
      this.close({ action: 'reject', remarks: this.remarks().trim() });
    } else {
      document.getElementById('adj-remarks')?.focus();
    }
  }

  protected close(result: AdjustmentDetailsResult): void {
    this.dialogRef.close(result);
  }
}
