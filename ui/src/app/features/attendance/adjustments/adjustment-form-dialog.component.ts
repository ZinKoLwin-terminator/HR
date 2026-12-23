import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { catchError, map, of, startWith } from 'rxjs';
import {
  AttendanceAdjustment,
  AttendanceListItem,
  Shift,
} from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import {
  AttendanceAdjustmentDataService,
  AttendanceRecordDataService,
} from '../../../core/services/data/attendance-data.services';
import { FieldOption } from '../../../shared/components/crud/crud.models';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { ADJUSTMENT_REASONS, adjustmentEffects } from './adjustment-utils';

export interface AdjustmentFormData {
  employees: readonly FieldOption[];
  /**
   * The employee's shift, for the late-mark effect and the times of a day without a record; null
   * when unknown.
   */
  shiftOf: (
    employeeId: number,
  ) => Pick<Shift, 'startTime' | 'endTime' | 'graceMinutes' | 'isNightShift'> | null;
  /** A pending request exists for this employee and date (an early warning; the server refuses it). */
  hasPending: (employeeId: number, date: string) => boolean;
  /** Prefilled employee and date (e.g. "Request an adjustment" from an attendance record). */
  initial?: { employeeId: number; date: string };
}

type Day = 'full' | 'half';

// The server's messages for a day without a record: a past day needs both times; today only the
// check-in (the day is still going on, and the check-out punch completes it after approval).
const MISSING_DAY_TIMES =
  'A day without an attendance record needs both a check-in and a check-out time.';
const MISSING_CHECK_IN_TODAY = 'Today has no attendance record yet: enter the check-in time.';

/**
 * Add an adjustment request: the recorded day next to the date, the corrected times (filled with
 * the recorded ones), full or half day, the effect of the change, and quick reasons.
 */
@Component({
  selector: 'app-adjustment-form-dialog',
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
        <h2 mat-dialog-title>Add adjustment request</h2>
        <p>Correct a missed or wrong check-in or check-out, or add a day with no record</p>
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
          <span class="label" id="adj-employee-label">
            Employee <span class="req" aria-hidden="true">*</span>
          </span>
          <mat-form-field subscriptSizing="dynamic">
            <mat-select
              formControlName="employeeId"
              placeholder="Choose an employee…"
              aria-labelledby="adj-employee-label"
            >
              @for (option of data.employees; track option.value) {
                <mat-option [value]="option.value">{{ option.label }}</mat-option>
              }
            </mat-select>
            <mat-error
              ><app-field-error [control]="form.controls.employeeId" label="Employee"
            /></mat-error>
          </mat-form-field>
        </div>

        <div class="row">
          <div class="field">
            <label class="label" for="adj-date">
              Date <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="adj-date"
                formControlName="date"
                placeholder="dd/mm/yyyy"
                autocomplete="off"
                [matDatepicker]="adjDatePicker"
                [max]="today"
              />
              <mat-datepicker-toggle matIconSuffix [for]="adjDatePicker" />
              <mat-datepicker #adjDatePicker />
              <mat-error><app-field-error [control]="form.controls.date" label="Date" /></mat-error>
            </mat-form-field>
          </div>
          <div class="field">
            <span class="label" id="adj-recorded-label">Recorded</span>
            <div
              class="recorded"
              role="status"
              aria-labelledby="adj-recorded-label"
              [attr.data-state]="recordState()"
            >
              @switch (recordState()) {
                @case ('idle') {
                  Choose an employee
                }
                @case ('loading') {
                  Looking up…
                }
                @case ('none') {
                  <mat-icon aria-hidden="true">info</mat-icon>
                  <span>No record: one is created on approval</span>
                }
                @case ('found') {
                  @let rec = record()!;
                  <strong>{{ rec.checkIn ?? '—' }} – {{ rec.checkOut ?? '—' }}</strong>
                  <span class="recorded__status">{{ rec.status }}</span>
                }
                @default {
                  Could not be looked up
                }
              }
            </div>
            <span class="hint">
              @if (recordState() === 'none') {
                Enter the times worked
              } @else {
                From the attendance record
              }
            </span>
          </div>
        </div>
        @if (duplicate()) {
          <p class="warn" role="alert">
            <mat-icon aria-hidden="true">warning</mat-icon>
            A pending request already exists for this employee and date.
          </p>
        }

        <div class="row">
          <div class="field">
            <label class="label" for="adj-in">
              Correct check-in <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input matInput id="adj-in" type="time" formControlName="requestedCheckIn" />
              <mat-error
                ><app-field-error
                  [control]="form.controls.requestedCheckIn"
                  label="Correct check-in"
              /></mat-error>
            </mat-form-field>
          </div>
          <div class="field">
            <label class="label" for="adj-out">
              Correct check-out
              @if (checkOutRequired()) {
                <span class="req" aria-hidden="true">*</span>
              }
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="adj-out"
                type="time"
                formControlName="requestedCheckOut"
                [attr.aria-describedby]="openCheckOutHint() ? 'adj-out-hint' : null"
              />
              <mat-error
                ><app-field-error
                  [control]="form.controls.requestedCheckOut"
                  label="Correct check-out"
              /></mat-error>
            </mat-form-field>
            @if (openCheckOutHint(); as hint) {
              <span class="hint" id="adj-out-hint">{{ hint }}</span>
            }
          </div>
        </div>
        @if (recordState() === 'none' && shift(); as s) {
          <p class="shift-hint">
            <mat-icon aria-hidden="true">schedule</mat-icon>
            <span>Shift {{ s.startTime }} – {{ s.endTime }}</span>
            <button mat-button type="button" class="shift-hint__use" (click)="useShiftTimes()">
              Use shift times
            </button>
          </p>
        }

        <div class="day" role="group" aria-label="Day">
          @for (d of days; track d.value) {
            <button
              type="button"
              class="day__option"
              [class.is-on]="values().day === d.value"
              [attr.aria-pressed]="values().day === d.value"
              (click)="form.controls.day.setValue(d.value)"
            >
              {{ d.label }}
            </button>
          }
        </div>

        <!-- What approving would do -->
        <div class="effect-box" aria-live="polite" [attr.data-state]="effectState()">
          @switch (effectState()) {
            @case ('ok') {
              <span class="effect-box__label">After approval</span>
              <div class="effects">
                @for (e of effects(); track e.kind) {
                  <span class="effect" [attr.data-kind]="e.kind">{{ e.label }}</span>
                }
              </div>
            }
            @case ('same') {
              <mat-icon aria-hidden="true">info</mat-icon>
              <span>Nothing changes yet: edit a time or choose Half day.</span>
            }
            @case ('order') {
              <mat-icon aria-hidden="true">error</mat-icon>
              <span>Check-out must be after check-in.</span>
            }
            @case ('order-warn') {
              <mat-icon aria-hidden="true">warning</mat-icon>
              <span>
                Check-out is not after check-in. That is right only for a night shift: it is checked
                against the shift of this date when you submit.
              </span>
            }
            @case ('no-record') {
              <mat-icon aria-hidden="true">schedule</mat-icon>
              <span>The effect shows once the attendance record is found</span>
            }
            @default {
              <mat-icon aria-hidden="true">schedule</mat-icon>
              <span>
                {{
                  checkOutRequired()
                    ? 'Enter both times to see the effect'
                    : 'Enter the check-in time to see the effect'
                }}
              </span>
            }
          }
        </div>

        <div class="field">
          <label class="label" for="adj-reason">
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
              id="adj-reason"
              rows="2"
              maxlength="250"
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
          <span>{{ saving() ? 'Saving…' : 'Submit adjustment' }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styleUrls: ['../approvals/approval-dialog.scss', './adjustment-effects.scss'],
  styles: `
    .recorded {
      display: flex;
      align-items: center;
      gap: 8px;
      box-sizing: border-box;
      height: 40px;
      padding: 0 12px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container);
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      overflow: hidden;
    }
    .recorded strong {
      color: var(--mat-sys-on-surface);
    }
    .recorded__status {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 11px;
      font-weight: 600;
    }
    .recorded[data-state='none'] {
      height: auto;
      min-height: 40px;
      padding: 6px 12px;
      background: light-dark(#dbeafe, rgb(59 130 246 / 18%));
      color: light-dark(#1e40af, #bfdbfe);
      font-size: 12px;
      line-height: 16px;
      white-space: normal;
    }
    .recorded mat-icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .hint {
      margin-top: 4px;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .warn {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: -8px 0 0;
      font-size: 12px;
      color: light-dark(#b45309, #fbbf24);
    }
    .warn mat-icon,
    .effect-box mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .day {
      display: flex;
      gap: 6px;
    }
    .day__option {
      height: 30px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .day__option.is-on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
    }
    .day__option:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .effect-box {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      min-height: 38px;
      box-sizing: border-box;
      padding: 8px 12px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      font-size: 12px;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .effect-box[data-state='order'] {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }
    .shift-hint {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: -8px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .shift-hint mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    /* The tint of the "No record" note, so the action reads as its companion. */
    .shift-hint .shift-hint__use {
      background-color: light-dark(#dbeafe, rgb(59 130 246 / 18%));
      color: light-dark(#1e40af, #bfdbfe);
    }
    .shift-hint .shift-hint__use:hover {
      background-color: light-dark(#bfdbfe, rgb(59 130 246 / 28%));
    }
    .effect-box[data-state='same'],
    .effect-box[data-state='order-warn'] {
      background: light-dark(#fef3c7, rgb(245 158 11 / 18%));
      color: light-dark(#92400e, #fcd34d);
    }
    .effect-box__label {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
  `,
})
export class AdjustmentFormDialogComponent {
  protected readonly data = inject<AdjustmentFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<AdjustmentFormDialogComponent, AttendanceAdjustment>>(MatDialogRef);
  private readonly adjustments = inject(AttendanceAdjustmentDataService);
  private readonly records = inject(AttendanceRecordDataService);

  protected readonly today = todayIso();
  protected readonly reasons = ADJUSTMENT_REASONS;
  protected readonly days: { value: Day; label: string }[] = [
    { value: 'full', label: 'Full day' },
    { value: 'half', label: 'Half day' },
  ];
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly form = new FormGroup({
    employeeId: new FormControl<number | null>(
      this.data.initial?.employeeId ??
        (this.data.employees.length === 1 ? Number(this.data.employees[0].value) : null),
      { validators: [Validators.required] },
    ),
    date: new FormControl(this.data.initial?.date ?? this.today, {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notInFuture],
    }),
    requestedCheckIn: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    // Required only for a past day without a record (see checkOutRequired); checked on submit.
    requestedCheckOut: new FormControl('', { nonNullable: true }),
    day: new FormControl<Day>('full', { nonNullable: true }),
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(250)],
    }),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  /** Employee and date; changes only when one of them does (not when a time is typed). */
  private readonly day = computed(
    () => {
      const { employeeId, date } = this.values();
      return employeeId != null && date ? { employeeId, date } : undefined;
    },
    { equal: (a, b) => a?.employeeId === b?.employeeId && a?.date === b?.date },
  );

  /** The attendance record of the chosen employee and date: null = none; undefined = unknown. */
  private readonly lookup = rxResource({
    params: () => this.day(),
    stream: ({ params }) =>
      this.records
        .query({
          pageIndex: 0,
          pageSize: 1,
          filters: { employeeId: params.employeeId, dateFrom: params.date, dateTo: params.date },
        })
        .pipe(
          map((page): AttendanceListItem | null => page.items[0] ?? null),
          catchError(() => of(undefined)),
        ),
  });

  protected readonly record = computed(() =>
    this.lookup.hasValue() ? (this.lookup.value() ?? null) : null,
  );

  protected readonly recordState = computed(() => {
    const { employeeId, date } = this.values();
    if (employeeId == null || !date) return 'idle';
    if (this.lookup.isLoading()) return 'loading';
    if (!this.lookup.hasValue() || this.lookup.value() === undefined) return 'unknown';
    return this.lookup.value() ? 'found' : 'none';
  });

  protected readonly duplicate = computed(() => {
    const { employeeId, date } = this.values();
    return employeeId != null && !!date && this.data.hasPending(employeeId, date);
  });

  private readonly shift = computed(() => {
    const id = this.values().employeeId;
    return id == null ? null : this.data.shiftOf(id);
  });

  /** Today is still going on: its check-out may be left to the check-out punch. */
  private readonly openDay = computed(() => this.values().date === this.today);

  /**
   * A day without a record needs a check-out, except today. A day with a record keeps its own
   * check-out when none is entered.
   */
  protected readonly checkOutRequired = computed(
    () => this.recordState() === 'none' && !this.openDay(),
  );

  /** Why the check-out may stay empty today, while it is empty and the day has none. */
  protected readonly openCheckOutHint = computed(() => {
    if (!this.openDay() || this.values().requestedCheckOut) return null;
    const state = this.recordState();
    if (state === 'none') {
      return 'Still at work? Leave it empty: your check-out punch completes the day once this request is approved.';
    }
    if (state === 'found' && !this.record()?.checkOut) {
      return 'Still at work? Leave it empty: your check-out punch completes the day.';
    }
    return null;
  });

  /** The request as it would be sent: a time equal to the recorded one is not a change. */
  private readonly request = computed(() => {
    const v = this.values();
    const rec = this.record();
    const changedTo = (wanted: string, current: string | null | undefined) =>
      wanted && wanted !== current ? wanted : null;
    return {
      currentCheckIn: rec?.checkIn ?? null,
      currentCheckOut: rec?.checkOut ?? null,
      requestedCheckIn: changedTo(v.requestedCheckIn, rec?.checkIn),
      requestedCheckOut: changedTo(v.requestedCheckOut, rec?.checkOut),
      requestedStatus: v.day === 'half' ? ('Half Day' as const) : null,
    };
  });

  /** Without a record the effects are against an empty day, and approval creates the record. */
  protected readonly effects = computed(() =>
    adjustmentEffects(this.request(), this.shift(), this.recordState() === 'none'),
  );

  protected readonly effectState = computed(() => {
    const v = this.values();
    if (!v.requestedCheckIn || (!v.requestedCheckOut && this.checkOutRequired())) return 'waiting';
    const state = this.recordState();
    if (
      v.requestedCheckOut &&
      v.requestedCheckOut <= v.requestedCheckIn &&
      !this.shift()?.isNightShift
    ) {
      // `shiftOf` is the current shift; the server judges a day without a record by the shift in
      // force on that date (maybe a night shift), so then it only warns and the server decides.
      return state === 'none' ? 'order-warn' : 'order';
    }
    if (state !== 'found' && state !== 'none') return 'no-record';
    const r = this.request();
    if (!r.requestedCheckIn && !r.requestedCheckOut && !r.requestedStatus) return 'same';
    return 'ok';
  });

  /**
   * The times the form starts from: the recorded ones; empty for a day without a record (the user
   * enters the times worked, or takes the shift's with "Use shift times"). Null while the record is
   * being looked up.
   */
  private readonly startTimes = computed(
    () => {
      if (this.lookup.isLoading()) return null;
      const rec = this.record();
      return { checkIn: rec?.checkIn ?? '', checkOut: rec?.checkOut ?? '' };
    },
    { equal: (a, b) => a?.checkIn === b?.checkIn && a?.checkOut === b?.checkOut },
  );

  constructor() {
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
    // Start the corrected times from the recorded ones, unless the user has typed their own.
    effect(() => {
      const start = this.startTimes();
      if (!start) return;
      untracked(() => {
        const { requestedCheckIn: inCtrl, requestedCheckOut: outCtrl } = this.form.controls;
        if (inCtrl.pristine) inCtrl.setValue(start.checkIn);
        if (outCtrl.pristine) outCtrl.setValue(start.checkOut);
      });
    });
  }

  /** Fills both times with the employee's shift (a day without a record). */
  protected useShiftTimes(): void {
    const shift = this.shift();
    if (!shift) return;
    const { requestedCheckIn: inCtrl, requestedCheckOut: outCtrl } = this.form.controls;
    for (const [control, value] of [
      [inCtrl, shift.startTime],
      [outCtrl, shift.endTime],
    ] as const) {
      control.setValue(value);
      control.markAsDirty();
      control.markAsTouched();
    }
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
    const typed = this.values();
    if (this.recordState() === 'none') {
      const noCheckOut = !typed.requestedCheckOut && this.checkOutRequired();
      if (!typed.requestedCheckIn || noCheckOut) {
        if (noCheckOut) this.form.controls.requestedCheckOut.setErrors({ required: true });
        // The server's message for the same case.
        this.formError.set(this.openDay() ? MISSING_CHECK_IN_TODAY : MISSING_DAY_TIMES);
        return;
      }
    }
    const state = this.effectState();
    if (this.form.invalid || state === 'order' || state === 'same') return;
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const r = this.request();
    this.adjustments
      .create({
        employeeId: v.employeeId as number,
        date: v.date,
        // Without a looked-up record, send both times and let the server compare.
        requestedCheckIn: state === 'ok' ? r.requestedCheckIn : v.requestedCheckIn || null,
        requestedCheckOut: state === 'ok' ? r.requestedCheckOut : v.requestedCheckOut || null,
        requestedStatus: r.requestedStatus,
        reason: v.reason.trim(),
        // Server-filled: the record and its current times, and the workflow state.
        recordId: null,
        currentCheckIn: null,
        currentCheckOut: null,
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
            this.formError.set('The request could not be saved. Please try again.');
          }
        },
      });
  }
}
