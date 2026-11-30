import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { map, startWith } from 'rxjs';
import { Shift } from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { SERVER_SESSION } from '../../../core/services/auth.service';
import { ShiftDataService } from '../../../core/services/data/attendance-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { ShiftDayBarComponent } from './shift-day-bar.component';
import {
  DAY_LETTERS,
  SHIFT_COLORS,
  contrastText,
  formatDuration,
  isOvernight,
  scheduledMinutes,
  toMinutes,
  workDaysSentence,
  workMinutes,
} from './shift-utils';

export interface ShiftFormData {
  /** The shift to edit, or null to add one. */
  shift: Shift | null;
}

const PRESETS: readonly { label: string; days: readonly number[] }[] = [
  { label: 'Mon – Fri', days: [1, 2, 3, 4, 5] },
  { label: 'Mon – Sat', days: [1, 2, 3, 4, 5, 6] },
  { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
];

/** End time must differ from the start time (an earlier end time is an overnight shift). */
const differentTimes: ValidatorFn = (group) => {
  const start = group.get('startTime');
  const end = group.get('endTime');
  if (!start || !end) {
    return null;
  }
  const same =
    !Number.isNaN(toMinutes(start.value as string)) &&
    toMinutes(start.value as string) === toMinutes(end.value as string);
  const errors = { ...(end.errors ?? {}) };
  if (same) {
    errors['rule'] = 'End time must be different from the start time.';
  } else if (errors['rule']) {
    delete errors['rule'];
  }
  end.setErrors(Object.keys(errors).length ? errors : null, { emitEvent: false });
  return same ? { sameTimes: true } : null;
};

function withoutId(shift: Shift): Omit<Shift, 'id'> {
  const copy: Partial<Shift> = { ...shift };
  delete copy.id;
  return copy as Omit<Shift, 'id'>;
}

const atLeastOneDay: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
  Array.isArray(control.value) && control.value.length > 0
    ? null
    : { rule: 'Choose at least one working day.' };

/** Add or edit a shift: hours with a live 24 h preview, break, grace, working days, colour. */
@Component({
  selector: 'app-shift-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    FieldErrorComponent,
    ShiftDayBarComponent,
  ],
  template: `
    <header class="head">
      <span class="tile" [style.background]="color()" [style.color]="tileText()" aria-hidden="true">
        {{ tileLabel() }}
      </span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit shift' : 'Add shift' }}</h2>
        <p>
          @if (isEdit) {
            {{ data.shift?.code }} · {{ data.shift?.name }}
          } @else {
            Set the hours, breaks and working days
          }
        </p>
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

        <div class="row">
          <div class="field">
            <label class="label" for="shift-code">
              Shift code <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="shift-code"
                formControlName="code"
                maxlength="10"
                autocomplete="off"
                placeholder="e.g. GEN"
                [attr.cdkFocusInitial]="isEdit ? null : ''"
              />
              <mat-hint>{{ isEdit ? "Can't be changed" : 'e.g. GEN' }}</mat-hint>
              <mat-error
                ><app-field-error [control]="form.controls.code" label="Shift code"
              /></mat-error>
            </mat-form-field>
          </div>
          <div class="field">
            <label class="label" for="shift-name">
              Shift name <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="shift-name"
                formControlName="name"
                maxlength="60"
                autocomplete="off"
                placeholder="e.g. Warehouse morning"
                [attr.cdkFocusInitial]="isEdit ? '' : null"
              />
              <mat-error
                ><app-field-error [control]="form.controls.name" label="Shift name"
              /></mat-error>
            </mat-form-field>
          </div>
        </div>

        <section class="panel" aria-label="Hours">
          <div class="times">
            <div class="field">
              <label class="label" for="shift-start">
                Start time <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input matInput id="shift-start" type="time" formControlName="startTime" />
                <mat-error
                  ><app-field-error [control]="form.controls.startTime" label="Start time"
                /></mat-error>
              </mat-form-field>
            </div>
            <mat-icon class="times__arrow" aria-hidden="true">arrow_forward</mat-icon>
            <div class="field">
              <label class="label" for="shift-end">
                End time <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input matInput id="shift-end" type="time" formControlName="endTime" />
                <mat-error
                  ><app-field-error [control]="form.controls.endTime" label="End time"
                /></mat-error>
              </mat-form-field>
            </div>
          </div>
          @if (canSetSecondHalf) {
            <div class="field">
              <label class="label" for="shift-second-half">Second half starts</label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="shift-second-half"
                  type="time"
                  formControlName="secondHalfStart"
                />
                <mat-hint>After morning leave. Empty: the middle of the shift</mat-hint>
                <mat-error
                  ><app-field-error
                    [control]="form.controls.secondHalfStart"
                    label="Second half starts"
                /></mat-error>
              </mat-form-field>
            </div>
          }
          <app-shift-day-bar
            [start]="values().startTime"
            [end]="values().endTime"
            [color]="color()"
            [height]="8"
            [ticks]="true"
            [grid]="true"
          />
          <div class="pills" aria-live="polite">
            <span class="pill">
              <mat-icon aria-hidden="true">schedule</mat-icon>
              {{ scheduled() }} scheduled · {{ work() }} work time
            </span>
            @if (overnight()) {
              <span class="pill pill--night">
                <mat-icon aria-hidden="true">dark_mode</mat-icon>
                Overnight · ends next day
              </span>
            }
          </div>
        </section>

        <div class="row">
          <div class="field">
            <label class="label" for="shift-break">
              Unpaid break <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="shift-break"
                type="number"
                min="0"
                max="240"
                formControlName="breakMinutes"
              />
              <span matTextSuffix class="unit">min</span>
              <mat-hint>Not counted as work time</mat-hint>
              <mat-error
                ><app-field-error [control]="form.controls.breakMinutes" label="Unpaid break"
              /></mat-error>
            </mat-form-field>
          </div>
          <div class="field">
            <label class="label" for="shift-grace">
              Late grace period <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="shift-grace"
                type="number"
                min="0"
                max="120"
                formControlName="graceMinutes"
              />
              <span matTextSuffix class="unit">min</span>
              <mat-hint>Arrivals within this time aren't late</mat-hint>
              <mat-error
                ><app-field-error [control]="form.controls.graceMinutes" label="Late grace period"
              /></mat-error>
            </mat-form-field>
          </div>
        </div>

        <div class="days-field">
          <div class="days-head">
            <span class="label" id="shift-days-label">
              Working days <span class="req" aria-hidden="true">*</span>
            </span>
            <div class="presets">
              @for (p of presets; track p.label) {
                <button type="button" class="preset" (click)="setDays(p.days)">
                  {{ p.label }}
                </button>
              }
            </div>
          </div>
          <div
            class="days"
            role="group"
            aria-labelledby="shift-days-label"
            [class.days--invalid]="daysError()"
          >
            @for (d of dayOptions; track d.value) {
              @let on = values().workDays.includes(d.value);
              <button
                type="button"
                class="day"
                [class.day--on]="on"
                [attr.aria-pressed]="on"
                [attr.aria-label]="d.label"
                (click)="toggleDay(d.value)"
              >
                {{ d.short }}
              </button>
            }
          </div>
          @if (daysError()) {
            <p class="error" role="alert">Choose at least one working day.</p>
          } @else {
            <p class="hint">{{ daysSentence() }}</p>
          }
        </div>

        <div class="row row--bottom">
          <div class="field">
            <span class="label" id="shift-colour-label">Calendar colour</span>
            <div class="swatches" role="radiogroup" aria-labelledby="shift-colour-label">
              @for (c of colors; track c) {
                <button
                  type="button"
                  role="radio"
                  class="swatch"
                  [class.swatch--on]="color() === c"
                  [style.background]="c"
                  [style.color]="textFor(c)"
                  [attr.aria-checked]="color() === c"
                  [attr.aria-label]="c"
                  (click)="setColor(c)"
                >
                  @if (color() === c) {
                    <mat-icon aria-hidden="true">check</mat-icon>
                  }
                </button>
              }
            </div>
          </div>
          <div class="active">
            <div>
              <span class="active__title">Active</span>
              <span class="active__hint">Can be assigned to employees</span>
            </div>
            <mat-slide-toggle formControlName="active" aria-label="Active" />
          </div>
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
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create shift' }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 18px 16px 14px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .tile {
      display: grid;
      place-items: center;
      flex: none;
      width: 42px;
      height: 42px;
      padding: 2px;
      border-radius: 11px;
      box-sizing: border-box;
      font-size: 10.5px;
      font-weight: 800;
      line-height: 1.1;
      text-align: center;
      overflow-wrap: anywhere;
      transition: background-color 0.15s;
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 17px;
      font-weight: 700;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 18px 22px !important;
      max-height: 70vh;
    }
    .banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font-size: 13px;
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.6fr);
      gap: 14px;
      align-items: start;
    }
    .row:has(#shift-break) {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .row--bottom {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      align-items: end;
    }
    .field {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .field mat-form-field {
      width: 100%;
    }
    .label {
      display: block;
      margin: 0 0 5px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .req {
      color: var(--mat-sys-error);
    }
    .unit {
      padding-left: 4px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 14px 16px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .times {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      gap: 10px;
      align-items: start;
    }
    .times__arrow {
      margin-top: 32px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--mat-sys-surface);
      font-size: 11.5px;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .pill mat-icon {
      font-size: 14px;
      width: 14px;
      height: 14px;
    }
    .pill--night {
      border-color: transparent;
      background: light-dark(#ede9fe, #2e1065);
      color: light-dark(#6d28d9, #ddd6fe);
    }
    .days-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 5px;
    }
    .days-head .label {
      margin: 0;
    }
    .presets {
      display: flex;
      gap: 10px;
    }
    .preset {
      padding: 0;
      border: 0;
      background: none;
      color: var(--app-color-primary);
      font: inherit;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .preset:hover {
      text-decoration: underline;
    }
    .days {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 6px;
    }
    .day {
      height: 38px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface-variant);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition:
        background-color 0.15s,
        color 0.15s;
    }
    .day:hover:not(.day--on) {
      background: var(--mat-sys-surface-container-low);
    }
    .day--on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
      font-weight: 700;
    }
    .days--invalid .day:not(.day--on) {
      border-color: var(--mat-sys-error);
    }
    .preset:focus-visible,
    .day:focus-visible,
    .swatch:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .hint,
    .error {
      margin: 5px 0 0;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .swatch {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 8px;
      cursor: pointer;
    }
    .swatch--on {
      box-shadow:
        0 0 0 2px var(--mat-sys-surface),
        0 0 0 4px var(--mat-sys-outline);
    }
    .swatch mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .active {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .active > div {
      display: flex;
      flex-direction: column;
    }
    .active__title {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .active__hint {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .spacer {
      flex: 1;
    }
    button mat-spinner {
      display: inline-block;
      margin-right: 8px;
    }
    @media (max-width: 599.98px) {
      .row,
      .row:has(#shift-break),
      .row--bottom {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class ShiftFormDialogComponent {
  protected readonly data = inject<ShiftFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<ShiftFormDialogComponent, Shift>>(MatDialogRef);
  private readonly shifts = inject(ShiftDataService);

  protected readonly isEdit = this.data.shift !== null;
  /** The API has no such field yet. */
  protected readonly canSetSecondHalf = !inject(SERVER_SESSION);
  protected readonly presets = PRESETS;
  protected readonly dayOptions = DAY_LETTERS;
  protected readonly colors = SHIFT_COLORS;

  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  private readonly submitted = signal(false);

  protected readonly form = new FormGroup(
    {
      code: new FormControl(
        { value: this.data.shift?.code ?? '', disabled: this.isEdit },
        {
          nonNullable: true,
          validators: [
            Validators.required,
            HrmsValidators.notBlank,
            Validators.maxLength(10),
            HrmsValidators.code,
          ],
        },
      ),
      name: new FormControl(this.data.shift?.name ?? '', {
        nonNullable: true,
        validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(60)],
      }),
      startTime: new FormControl(this.data.shift?.startTime ?? '09:00', {
        nonNullable: true,
        validators: [Validators.required],
      }),
      endTime: new FormControl(this.data.shift?.endTime ?? '18:00', {
        nonNullable: true,
        validators: [Validators.required],
      }),
      secondHalfStart: new FormControl(this.data.shift?.secondHalfStart ?? '', {
        nonNullable: true,
      }),
      breakMinutes: new FormControl<number | null>(this.data.shift?.breakMinutes ?? 60, {
        validators: [Validators.required, HrmsValidators.numberBetween(0, 240)],
      }),
      graceMinutes: new FormControl<number | null>(this.data.shift?.graceMinutes ?? 10, {
        validators: [Validators.required, HrmsValidators.numberBetween(0, 120)],
      }),
      workDays: new FormControl<number[]>([...(this.data.shift?.workDays ?? [1, 2, 3, 4, 5])], {
        nonNullable: true,
        validators: [atLeastOneDay],
      }),
      color: new FormControl(this.data.shift?.color ?? SHIFT_COLORS[0], { nonNullable: true }),
      active: new FormControl((this.data.shift?.status ?? 'Active') === 'Active', {
        nonNullable: true,
      }),
    },
    { validators: [differentTimes] },
  );

  /** Current values (raw: includes the locked code), updated on every change. */
  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly color = computed(() => this.values().color);
  protected readonly tileText = computed(() => contrastText(this.color()));
  protected readonly tileLabel = computed(() => this.values().code.trim() || 'NEW');
  protected readonly overnight = computed(() =>
    isOvernight(this.values().startTime, this.values().endTime),
  );
  protected readonly scheduled = computed(() =>
    formatDuration(scheduledMinutes(this.values().startTime, this.values().endTime)),
  );
  protected readonly work = computed(() => {
    const v = this.values();
    return formatDuration(workMinutes(v.startTime, v.endTime, Number(v.breakMinutes) || 0));
  });
  protected readonly daysSentence = computed(() => workDaysSentence(this.values().workDays));
  protected readonly daysError = computed(() => {
    this.values();
    const control = this.form.controls.workDays;
    return control.invalid && (control.touched || this.submitted());
  });

  constructor() {
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) {
        this.formError.set('');
      }
    });
  }

  protected textFor(color: string): string {
    return contrastText(color);
  }

  protected toggleDay(day: number): void {
    const control = this.form.controls.workDays;
    const days = control.value.includes(day)
      ? control.value.filter((d) => d !== day)
      : [...control.value, day];
    control.setValue(days);
    control.markAsTouched();
    control.markAsDirty();
  }

  protected setDays(days: readonly number[]): void {
    const control = this.form.controls.workDays;
    control.setValue([...days]);
    control.markAsTouched();
    control.markAsDirty();
  }

  protected setColor(color: string): void {
    this.form.controls.color.setValue(color);
    this.form.controls.color.markAsDirty();
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.submitted.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      return;
    }
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const values = {
      code: v.code.trim(),
      name: v.name.trim(),
      startTime: v.startTime,
      endTime: v.endTime,
      ...(this.canSetSecondHalf ? { secondHalfStart: v.secondHalfStart || null } : {}),
      breakMinutes: Number(v.breakMinutes),
      graceMinutes: Number(v.graceMinutes),
      workDays: [...v.workDays].sort((a, b) => a - b),
      isNightShift: isOvernight(v.startTime, v.endTime),
      color: v.color,
      status: v.active ? ('Active' as const) : ('Inactive' as const),
    };
    const existing = this.data.shift;
    // Editing keeps any other fields of the shift (e.g. the row version the API issued).
    const request = existing
      ? this.shifts.update(existing.id, { ...withoutId(existing), ...values })
      : this.shifts.create(values);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            const control = this.form.get(key === 'status' ? 'active' : key);
            control?.setErrors({ server: message });
            control?.markAsTouched();
          }
        } else {
          this.formError.set('The shift could not be saved. Please try again.');
        }
      },
    });
  }
}
