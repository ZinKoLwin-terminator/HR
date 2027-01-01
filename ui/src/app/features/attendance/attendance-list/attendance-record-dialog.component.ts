import { formatDate } from '@angular/common';
import { Component, LOCALE_ID, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { AttendanceListItem } from '../../../core/models/attendance.models';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { parseIsoDate } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OvertimePromptService } from '../overtime/overtime-prompt';
import {
  dayTimeline,
  lateAfter,
  shiftHours,
  shortDuration,
  statusLabel,
  statusTone,
} from './attendance-list.utils';

export interface AttendanceRecordDialogData {
  record: AttendanceListItem;
}

const TITLE_ID = 'attendance-record-dialog-title';

/** Opens the details of one attendance record (Attendance records and Late & early). */
export function openAttendanceRecord(dialog: MatDialog, record: AttendanceListItem): void {
  dialog.open<AttendanceRecordDialogComponent, AttendanceRecordDialogData>(
    AttendanceRecordDialogComponent,
    {
      data: { record },
      width: '640px',
      maxWidth: '96vw',
      ariaLabelledBy: TITLE_ID,
      autoFocus: 'dialog',
    },
  );
}

/**
 * One attendance day: check-in and check-out against the shift on a timeline, the late / early /
 * overtime minutes, the shift and grace rules, and links to request an adjustment or open the
 * employee's attendance history.
 */
@Component({
  selector: 'app-attendance-record-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, AvatarComponent],
  template: `
    <header class="head">
      <app-avatar [name]="r.employeeName" [size]="48" shape="rounded" />
      <div class="head__text">
        <h2 class="head__name" [id]="titleId">{{ r.employeeName }}</h2>
        <p class="head__meta">
          <span class="pill" [class]="'tone-' + tone"
            ><span class="dot" aria-hidden="true"></span>{{ status }}</span
          >
          <span>{{ r.employeeCode }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ longDate }}</span>
        </p>
      </div>
      <button mat-icon-button type="button" class="head__close" mat-dialog-close aria-label="Close">
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <div class="body">
      <section class="day" aria-label="Day timeline">
        <div class="day__times">
          <div class="time">
            <span class="time__label">Check-in</span>
            <span class="time__value" [class.time__value--late]="isLate">{{
              r.checkIn ?? '—'
            }}</span>
          </div>
          <mat-icon class="day__arrow" aria-hidden="true">chevron_right</mat-icon>
          <div class="time">
            <span class="time__label">Check-out</span>
            <span class="time__value" [class.time__value--early]="isEarly">{{
              r.checkOut ?? '—'
            }}</span>
          </div>
          <div class="time time--end">
            <span class="time__label">Worked</span>
            <span class="time__value time__value--worked">{{ worked }}</span>
          </div>
        </div>

        @if (timeline(); as t) {
          <div class="timeline" role="img" [attr.aria-label]="timelineLabel">
            <div class="timeline__row timeline__row--shift">
              @if (t.shift; as s) {
                <span
                  class="seg seg--shift"
                  [style.left.%]="s.left"
                  [style.width.%]="s.width"
                ></span>
              }
            </div>
            <div class="timeline__row timeline__row--activity">
              @for (seg of t.activity; track seg.kind) {
                <span
                  class="seg"
                  [class]="'seg seg--' + seg.kind"
                  [style.left.%]="seg.left"
                  [style.width.%]="seg.width"
                ></span>
              }
            </div>
          </div>
        }
        <ul class="legend" aria-label="Legend">
          <li><span class="key key--shift" aria-hidden="true"></span>Shift {{ hours || '—' }}</li>
          <li><span class="key key--work" aria-hidden="true"></span>At work</li>
          <li><span class="key key--late" aria-hidden="true"></span>Late</li>
          <li><span class="key key--early" aria-hidden="true"></span>Left early</li>
        </ul>
      </section>

      <div class="tiles">
        <div class="tile" [class.tile--late]="r.lateMinutes > 0">
          <span class="tile__label">Late by</span>
          <span class="tile__value">{{ late }}</span>
        </div>
        <div class="tile" [class.tile--early]="r.earlyLeaveMinutes > 0">
          <span class="tile__label">Left early by</span>
          <span class="tile__value">{{ early }}</span>
        </div>
        <div class="tile" [class.tile--overtime]="r.overtimeMinutes > 0">
          <span class="tile__label">Overtime</span>
          <span class="tile__value">{{ overtime }}</span>
        </div>
      </div>

      <dl class="facts">
        <div class="fact">
          <dt>Department</dt>
          <dd>{{ r.departmentName }}</dd>
        </div>
        <div class="fact">
          <dt>Shift</dt>
          <dd>{{ shiftText }}</dd>
        </div>
        <div class="fact">
          <dt>Grace period</dt>
          <dd>{{ graceText }}</dd>
        </div>
        <div class="fact">
          <dt>Check-in source</dt>
          <dd>{{ r.checkInSource || '—' }}</dd>
        </div>
        <div class="fact">
          <dt>Check-out source</dt>
          <dd>{{ r.checkOutSource || '—' }}</dd>
        </div>
        <div class="fact fact--wide">
          <dt>Remarks</dt>
          <dd>{{ r.remarks || '—' }}</dd>
        </div>
      </dl>
    </div>

    <footer class="foot">
      @if (canAdjust()) {
        <button mat-button type="button" class="foot__link" (click)="requestAdjustment()">
          Request an adjustment
        </button>
      }
      @if (missingOvertime()) {
        <button mat-button type="button" class="foot__link" (click)="requestOvertime()">
          Request overtime
        </button>
      }
      <span class="foot__spacer"></span>
      @if (canSeeEmployee()) {
        <button mat-stroked-button type="button" class="foot__history" (click)="openHistory()">
          Employee history
        </button>
      }
      <button mat-flat-button type="button" mat-dialog-close>Close</button>
    </footer>
  `,
  styleUrls: ['./attendance-tones.scss', './attendance-record-dialog.component.scss'],
})
export class AttendanceRecordDialogComponent {
  private readonly data = inject<AttendanceRecordDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<AttendanceRecordDialogComponent>>(MatDialogRef);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly locale = inject(LOCALE_ID);
  private readonly overtimePrompt = inject(OvertimePromptService);
  private readonly toast = inject(UiNotificationService);

  protected readonly titleId = TITLE_ID;
  protected readonly r = this.data.record;
  protected readonly status = statusLabel(this.r.status);
  protected readonly tone = statusTone(this.r.status);
  protected readonly longDate = formatDate(parseIsoDate(this.r.date), 'EEEE, d MMM y', this.locale);
  protected readonly isLate = this.r.lateMinutes > 0;
  protected readonly isEarly = this.r.earlyLeaveMinutes > 0;
  protected readonly worked = shortDuration(this.r.workedMinutes);
  protected readonly late = shortDuration(this.r.lateMinutes);
  protected readonly early = shortDuration(this.r.earlyLeaveMinutes);
  protected readonly overtime = shortDuration(this.r.overtimeMinutes);
  protected readonly hours = shiftHours(this.r);
  protected readonly shiftText =
    this.r.shiftName && this.r.shiftName !== '—'
      ? this.hours
        ? `${this.r.shiftName} · ${this.hours}`
        : this.r.shiftName
      : '—';
  protected readonly graceText = this.r.shiftStart
    ? `${this.r.graceMinutes ?? 0} min · late after ${lateAfter(this.r)}`
    : '—';
  protected readonly timeline = computed(() => dayTimeline(this.r));
  protected readonly timelineLabel = [
    this.hours ? `Shift ${this.hours}` : 'No shift',
    this.r.checkIn
      ? `checked in ${this.r.checkIn}${this.isLate ? `, ${this.late} late` : ''}`
      : 'no check-in',
    this.r.checkOut
      ? `checked out ${this.r.checkOut}${this.isEarly ? `, ${this.early} early` : ''}`
      : 'no check-out',
  ].join('; ');

  // UX only; the server enforces.
  protected readonly canAdjust = computed(() => this.permissions.can('attendance:Create'));
  protected readonly canSeeEmployee = computed(() => this.permissions.can('employees:View'));

  /** The overtime of this day, when it was recorded and nobody requested it. */
  private readonly suggestions = rxResource({
    params: () => (this.canAdjust() ? this.r : undefined),
    stream: ({ params }) => this.overtimePrompt.missing([params], 'showMissingRequest'),
  });
  protected readonly missingOvertime = computed(() => safeValue(this.suggestions)?.get(this.r.id));

  protected requestOvertime(): void {
    const suggestion = this.missingOvertime();
    if (!suggestion) return;
    this.dialogRef.close();
    this.overtimePrompt.request(suggestion, this.r.employeeName).subscribe((saved) => {
      if (saved) {
        this.toast.success(
          `Overtime of ${shortDuration(saved.minutes)} requested for ${this.r.employeeName}.`,
        );
      }
    });
  }

  protected openHistory(): void {
    this.dialogRef.close();
    void this.router.navigate(['/employees', this.r.employeeId], {
      queryParams: { tab: 'attendance' },
    });
  }

  protected requestAdjustment(): void {
    this.dialogRef.close();
    void this.router.navigate(['/attendance/adjustments'], {
      queryParams: { employeeId: this.r.employeeId, date: this.r.date },
    });
  }
}
