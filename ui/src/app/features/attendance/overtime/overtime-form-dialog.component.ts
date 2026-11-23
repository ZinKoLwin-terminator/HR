import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { map, startWith } from 'rxjs';
import { OvertimeRecord, ShiftRef } from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { FieldOption } from '../../../shared/components/crud/crud.models';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import {
  OVERTIME_MAX_MINUTES,
  OVERTIME_MIN_MINUTES,
  OVERTIME_REASONS,
  hours,
  overtimeMinutes,
} from './overtime-utils';

export interface OvertimeFormData {
  employees: readonly FieldOption[];
  /** The employee's shift, when the role can see it. */
  shiftOf: (employeeId: number) => ShiftRef | null;
}

const DURATION_MESSAGE = 'Duration must be between 15 minutes and 12 hours.';

/** Overtime end, checked against the start: same limits as the server. */
function durationRule(control: AbstractControl): ValidationErrors | null {
  const start = control.parent?.get('startTime')?.value as string | undefined;
  const minutes = overtimeMinutes(start, control.value as string);
  if (!start || !control.value) return null;
  return minutes < OVERTIME_MIN_MINUTES || minutes > OVERTIME_MAX_MINUTES
    ? { rule: DURATION_MESSAGE }
    : null;
}

/** Add an overtime entry: employee (with the shift end), date, times with a live total, reason. */
@Component({
  selector: 'app-overtime-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    FieldErrorComponent,
  ],
  template: `
    <header class="head head--ruled">
      <span class="tile" aria-hidden="true"><mat-icon>add</mat-icon></span>
      <div class="head__text">
        <h2 mat-dialog-title>Add overtime entry</h2>
        <p>Time worked after the scheduled shift</p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="body">
        @if (formError()) {
          <div class="banner" role="alert">
            <mat-icon aria-hidden="true">error</mat-icon>
            <span>{{ formError() }}</span>
          </div>
        }

        <div class="field">
          <span class="label" id="ot-employee-label">
            Employee <span class="req" aria-hidden="true">*</span>
          </span>
          <mat-form-field subscriptSizing="dynamic">
            <mat-select
              formControlName="employeeId"
              placeholder="Choose an employee…"
              aria-labelledby="ot-employee-label"
            >
              @for (option of data.employees; track option.value) {
                <mat-option [value]="option.value">{{ option.label }}</mat-option>
              }
            </mat-select>
            @if (shift(); as s) {
              <mat-hint>{{ s.name }} · shift ends at {{ s.endTime }}</mat-hint>
            }
            <mat-error
              ><app-field-error [control]="form.controls.employeeId" label="Employee"
            /></mat-error>
          </mat-form-field>
        </div>

        <div class="field field--date">
          <label class="label" for="ot-date">
            Date <span class="req" aria-hidden="true">*</span>
          </label>
          <mat-form-field subscriptSizing="dynamic">
            <input matInput id="ot-date" type="date" formControlName="date" [max]="today" />
            <mat-error><app-field-error [control]="form.controls.date" label="Date" /></mat-error>
          </mat-form-field>
        </div>

        <div class="row">
          <div class="field">
            <label class="label" for="ot-start">
              Overtime start <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input matInput id="ot-start" type="time" formControlName="startTime" />
              <mat-hint>{{
                shift() ? 'Shift ends at ' + shift()!.endTime : 'Usually the shift end time'
              }}</mat-hint>
              <mat-error
                ><app-field-error [control]="form.controls.startTime" label="Overtime start"
              /></mat-error>
            </mat-form-field>
          </div>
          <div class="field">
            <label class="label" for="ot-end">
              Overtime end <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input matInput id="ot-end" type="time" formControlName="endTime" />
              <mat-error
                ><app-field-error [control]="form.controls.endTime" label="Overtime end"
              /></mat-error>
            </mat-form-field>
          </div>
        </div>

        <div class="total" aria-live="polite" [attr.data-state]="total().state">
          <mat-icon aria-hidden="true">{{
            total().state === 'ok' ? 'more_time' : total().state === 'bad' ? 'error' : 'schedule'
          }}</mat-icon>
          <span>
            @if (total().state === 'ok') {
              <strong>{{ total().text }}</strong> of overtime · {{ values().startTime }} –
              {{ values().endTime }}{{ total().nextDay ? ' (ends next day)' : '' }}
            } @else {
              {{ total().text }}
            }
          </span>
        </div>

        <div class="field">
          <label class="label" for="ot-reason">
            Reason <span class="req" aria-hidden="true">*</span>
          </label>
          <div class="chips" role="group" aria-label="Quick reasons">
            @for (reason of reasons; track reason) {
              <button
                type="button"
                class="chip"
                [class.chip--on]="values().reason === reason"
                [attr.aria-pressed]="values().reason === reason"
                (click)="pickReason(reason)"
              >
                {{ reason }}
              </button>
            }
          </div>
          <mat-form-field subscriptSizing="dynamic">
            <textarea
              matInput
              id="ot-reason"
              rows="2"
              maxlength="120"
              formControlName="reason"
              aria-label="Reason"
            ></textarea>
            <mat-error
              ><app-field-error [control]="form.controls.reason" label="Reason"
            /></mat-error>
          </mat-form-field>
        </div>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        <span class="foot__note">Fields marked * are required</span>
        <span class="spacer"></span>
        <button mat-stroked-button type="button" mat-dialog-close [disabled]="saving()">
          Cancel
        </button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="18" aria-hidden="true" />
          }
          <span>{{ saving() ? 'Saving…' : 'Add overtime entry' }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrl: '../approvals/approval-dialog.scss',
  styles: `
    .field--date {
      max-width: 50%;
    }
    .total {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .total mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .total[data-state='ok'] {
      background: light-dark(#ccfbf1, rgb(20 184 166 / 18%));
      color: light-dark(#115e59, #99f6e4);
    }
    .total[data-state='ok'] strong {
      font-size: 14px;
    }
    .total[data-state='bad'] {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    @media (max-width: 599.98px) {
      .field--date {
        max-width: none;
      }
    }
  `,
})
export class OvertimeFormDialogComponent {
  protected readonly data = inject<OvertimeFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<OvertimeFormDialogComponent, OvertimeRecord>>(MatDialogRef);
  private readonly overtime = inject(OvertimeDataService);

  protected readonly today = todayIso();
  protected readonly reasons = OVERTIME_REASONS;
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly form = new FormGroup({
    employeeId: new FormControl<number | null>(
      this.data.employees.length === 1 ? Number(this.data.employees[0].value) : null,
      { validators: [Validators.required] },
    ),
    date: new FormControl(this.today, {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notInFuture],
    }),
    startTime: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    endTime: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, durationRule],
    }),
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(120)],
    }),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly shift = computed(() => {
    const id = this.values().employeeId;
    return id == null ? null : this.data.shiftOf(id);
  });

  protected readonly total = computed(() => {
    const { startTime, endTime } = this.values();
    if (!startTime || !endTime) {
      return {
        state: 'empty',
        text: 'Choose start and end times to see the total',
        nextDay: false,
      };
    }
    const minutes = overtimeMinutes(startTime, endTime);
    if (minutes < OVERTIME_MIN_MINUTES || minutes > OVERTIME_MAX_MINUTES) {
      return { state: 'bad', text: DURATION_MESSAGE, nextDay: false };
    }
    return { state: 'ok', text: hours(minutes), nextDay: endTime < startTime };
  });

  constructor() {
    const { employeeId, startTime, endTime } = this.form.controls;
    // The end is checked against the start.
    startTime.valueChanges.subscribe(() => endTime.updateValueAndValidity({ emitEvent: false }));
    // Choosing someone fills an empty start with their shift end, the usual case.
    employeeId.valueChanges.subscribe((id) => {
      const shift = id == null ? null : this.data.shiftOf(id);
      if (shift && !startTime.value) startTime.setValue(shift.endTime);
    });
    if (employeeId.value != null) {
      const shift = this.data.shiftOf(employeeId.value);
      if (shift) startTime.setValue(shift.endTime);
    }
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  protected pickReason(reason: string): void {
    const control = this.form.controls.reason;
    control.setValue(reason);
    control.markAsDirty();
    control.markAsTouched();
  }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    this.overtime
      .create({
        employeeId: v.employeeId as number,
        date: v.date,
        startTime: v.startTime,
        endTime: v.endTime,
        reason: v.reason.trim(),
        // Server-filled: the service derives the minutes and starts the workflow.
        minutes: 0,
        status: 'Pending',
        requestedOn: '',
        decidedBy: null,
        decidedOn: null,
        remarks: '',
      })
      .subscribe({
        next: (saved) => this.dialogRef.close(saved),
        error: (error: unknown) => {
          this.saving.set(false);
          if (isAppError(error)) {
            this.formError.set(error.message);
            for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
              const control = this.form.get(key);
              control?.setErrors({ server: message });
              control?.markAsTouched();
            }
          } else {
            this.formError.set('The overtime entry could not be saved. Please try again.');
          }
        },
      });
  }
}
