import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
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
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { OvertimeRecord, ShiftRef } from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { OvertimeLimits } from '../../../core/models/overtime-policy.models';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { FieldOption } from '../../../shared/components/crud/crud.models';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { formatDuration, todayIso } from '../../../shared/utilities/date.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import {
  DEFAULT_OVERTIME_LIMITS,
  OVERTIME_REASONS,
  durationMessage,
  hours,
  overtimeMinutes,
} from './overtime-utils';

/** Overtime an attendance record shows, as the request it would be. */
export interface OvertimeSuggestion {
  employeeId: number;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number;
}

export interface OvertimeFormData {
  employees: readonly FieldOption[];
  /** The employee's shift, when the role can see it. */
  shiftOf: (employeeId: number) => ShiftRef | null;
  /** Fills the form from recorded overtime; everything can still be changed. */
  suggested?: OvertimeSuggestion;
}

const outOfRange = (minutes: number, limits: OvertimeLimits): boolean =>
  minutes < limits.minMinutes || minutes > limits.maxMinutes;

/** Add an overtime entry: employee (with the shift end), date, times with a live total, reason. */
@Component({
  selector: 'app-overtime-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    FieldErrorComponent,
  ],
  template: `
    <header class="head head--ruled">
      <span class="tile" aria-hidden="true"><mat-icon>add</mat-icon></span>
      <div class="head__text">
        @if (data.suggested; as s) {
          <h2 mat-dialog-title>Request overtime?</h2>
          <p>
            {{ duration(s.minutes) }} worked past the shift end. Overtime is paid only when
            approved.
          </p>
        } @else {
          <h2 mat-dialog-title>Add overtime entry</h2>
          <p>Time worked after the scheduled shift</p>
        }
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
            <input
              matInput
              id="ot-date"
              formControlName="date"
              placeholder="dd/mm/yyyy"
              autocomplete="off"
              [matDatepicker]="otDatePicker"
              [max]="today"
            />
            <mat-datepicker-toggle matIconSuffix [for]="otDatePicker" />
            <mat-datepicker #otDatePicker />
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

        @if (!limits().isEligible) {
          <p class="not-paid" role="status">
            <mat-icon aria-hidden="true">info</mat-icon>
            <span
              >The overtime policy does not pay overtime to this employee. The entry can be filed,
              but it will not be paid.</span
            >
          </p>
        }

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
          {{ data.suggested ? 'Not now' : 'Cancel' }}
        </button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="18" aria-hidden="true" />
          }
          <span>{{
            saving() ? 'Saving…' : data.suggested ? 'Request overtime' : 'Add overtime entry'
          }}</span>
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
      color: light-dark(#115e59, var(--app-color-accent-light));
    }
    .total[data-state='ok'] strong {
      font-size: 14px;
    }
    .total[data-state='bad'] {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .not-paid {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: light-dark(#fef3c7, rgb(245 158 11 / 18%));
      color: light-dark(#92400e, #fcd34d);
      font-size: 12.5px;
    }
    .not-paid mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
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
  protected readonly duration = formatDuration;
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  /** Limits of the employee's overtime policy on the date; the widest ones until they are known. */
  protected readonly limits = signal<OvertimeLimits>(DEFAULT_OVERTIME_LIMITS);

  protected readonly form = new FormGroup({
    employeeId: new FormControl<number | null>(
      this.data.employees.length === 1 ? Number(this.data.employees[0].value) : null,
      { validators: [Validators.required] },
    ),
    date: new FormControl(this.data.suggested?.date ?? this.today, {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notInFuture],
    }),
    startTime: new FormControl(this.data.suggested?.startTime ?? '', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    endTime: new FormControl(this.data.suggested?.endTime ?? '', {
      nonNullable: true,
      validators: [Validators.required, (control) => this.durationRule(control)],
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
    const limits = this.limits();
    if (outOfRange(minutes, limits)) {
      return { state: 'bad', text: durationMessage(limits), nextDay: false };
    }
    return { state: 'ok', text: hours(minutes), nextDay: endTime < startTime };
  });

  constructor() {
    const { employeeId, date, startTime, endTime } = this.form.controls;
    // The end is checked against the start.
    startTime.valueChanges.subscribe(() => endTime.updateValueAndValidity({ emitEvent: false }));
    // Choosing someone fills an empty start with their shift end, the usual case.
    employeeId.valueChanges.subscribe((id) => {
      const shift = id == null ? null : this.data.shiftOf(id);
      if (shift && !startTime.value) startTime.setValue(shift.endTime);
    });
    if (employeeId.value != null && !startTime.value) {
      const shift = this.data.shiftOf(employeeId.value);
      if (shift) startTime.setValue(shift.endTime);
    }
    // The overtime policy of the employee on the date decides how long a request may be.
    combineLatest([
      employeeId.valueChanges.pipe(startWith(employeeId.value)),
      date.valueChanges.pipe(startWith(date.value)),
    ])
      .pipe(
        debounceTime(100),
        map(([id, day]) => ({ id, day })),
        distinctUntilChanged((a, b) => a.id === b.id && a.day === b.day),
        switchMap(({ id, day }) =>
          id === null || !day
            ? of(DEFAULT_OVERTIME_LIMITS)
            : this.overtime.limits(id, day).pipe(catchError(() => of(DEFAULT_OVERTIME_LIMITS))),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((limits) => {
        this.limits.set(limits);
        endTime.updateValueAndValidity({ emitEvent: false });
      });
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  /** Overtime end, checked against the start: same limits as the server. */
  private durationRule(control: AbstractControl): ValidationErrors | null {
    const start = control.parent?.get('startTime')?.value as string | undefined;
    if (!start || !control.value) return null;
    const limits = this.limits();
    return outOfRange(overtimeMinutes(start, control.value as string), limits)
      ? { rule: durationMessage(limits) }
      : null;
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
