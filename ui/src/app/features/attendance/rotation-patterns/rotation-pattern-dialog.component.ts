import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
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
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { map, startWith } from 'rxjs';
import {
  RotationPattern,
  RotationPatternStep,
  Shift,
} from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { RotationPatternDataService } from '../../../core/services/data/attendance-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { todayIso } from '../../../shared/utilities/date.util';
import {
  ROTATION_PATTERN_LIMITS,
  rotationStepsError,
} from '../../../core/utilities/shift-rotation';
import { UpperCaseInputDirective } from '../../../shared/forms/upper-case-input.directive';
import { normalizeCode } from '../../../shared/utilities/code.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { SHIFT_COLORS, contrastText } from '../shifts/shift-utils';
import {
  PATTERN_CODE_MAX,
  PATTERN_NAME_MAX,
  PreviewCell,
  previewWeeks,
} from './rotation-pattern-utils';

export interface RotationPatternDialogData {
  /** The pattern to edit; null to add one (or a copy, with `draft`). */
  pattern: RotationPattern | null;
  /** Prefilled values of a new pattern (a copy). */
  draft?: Pick<RotationPattern, 'code' | 'name' | 'color' | 'steps'> | null;
  /** Every shift: names, codes, colours; inactive ones can't be chosen for a step. */
  shifts: readonly Shift[];
}

/** Saved, or the user asked to copy the (locked) pattern. */
export type RotationPatternDialogResult = { saved: RotationPattern } | { copy: RotationPattern };

/** The step select's value for days off (null means nothing chosen yet). */
export const OFF = 'off';
type StepShift = number | typeof OFF | null;

type StepGroup = FormGroup<{
  shiftId: FormControl<StepShift>;
  days: FormControl<number | null>;
}>;

const MAX_STEP_DAYS = ROTATION_PATTERN_LIMITS.maxStepDays;
const MAX_STEPS = ROTATION_PATTERN_LIMITS.maxSteps;

/**
 * The API's one `steps` message, in its order (the server decides; this only answers sooner). A
 * step without a shift chosen yet counts as Off here; its own field says it is required.
 */
const cycleRules: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const steps = (control as FormArray<StepGroup>).getRawValue().map((s) => ({
    shiftId: typeof s.shiftId === 'number' ? s.shiftId : null,
    days: s.days === null || String(s.days).trim() === '' ? Number.NaN : Number(s.days),
  }));
  const message = rotationStepsError(steps);
  return message ? { rule: message } : null;
};

function stepGroup(shiftId: StepShift, days: number | null): StepGroup {
  return new FormGroup({
    shiftId: new FormControl<StepShift>(shiftId, { validators: [Validators.required] }),
    days: new FormControl<number | null>(days, {
      validators: [
        Validators.required,
        HrmsValidators.numberBetween(1, MAX_STEP_DAYS),
        Validators.pattern(/^\d+$/),
      ],
    }),
  });
}

function withoutId(pattern: RotationPattern): Omit<RotationPattern, 'id'> {
  const copy: Partial<RotationPattern> = { ...pattern };
  delete copy.id;
  return copy as Omit<RotationPattern, 'id'>;
}

/**
 * Add or edit a rotation pattern: code, name, colour, and a step editor (a shift or Off for a
 * number of days; add, remove, move up and down) with a four-week preview from the resolver. The
 * steps of a pattern in use are read-only: the dialog offers a copy instead.
 */
@Component({
  selector: 'app-rotation-pattern-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    FieldErrorComponent,
    UpperCaseInputDirective,
  ],
  templateUrl: './rotation-pattern-dialog.component.html',
  styleUrl: './rotation-pattern-dialog.component.scss',
})
export class RotationPatternDialogComponent {
  protected readonly data = inject<RotationPatternDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<RotationPatternDialogComponent, RotationPatternDialogResult>>(MatDialogRef);
  private readonly patterns = inject(RotationPatternDataService);

  protected readonly OFF = OFF;
  protected readonly isEdit = this.data.pattern !== null;
  /** In use: the steps cannot change (name, colour and status still can). */
  protected readonly stepsLocked = this.data.pattern?.inUse === true;
  protected readonly colors = SHIFT_COLORS;
  protected readonly codeMax = PATTERN_CODE_MAX;
  protected readonly nameMax = PATTERN_NAME_MAX;
  protected readonly maxSteps = MAX_STEPS;
  protected readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  protected readonly shiftOptions = [...this.data.shifts].sort(
    (a, b) =>
      Number(a.status !== 'Active') - Number(b.status !== 'Active') ||
      a.startTime.localeCompare(b.startTime),
  );
  private readonly shiftById = new Map(this.data.shifts.map((s) => [s.id, s]));

  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  private readonly submitted = signal(false);
  /** The preview's cycle start (only for the preview; the assignment sets the real one). */
  protected readonly previewAnchor = signal(todayIso());

  private readonly source = this.data.pattern ?? this.data.draft ?? null;

  protected readonly form = new FormGroup({
    code: new FormControl(this.source?.code ?? '', {
      nonNullable: true,
      validators: [
        Validators.required,
        HrmsValidators.notBlank,
        Validators.maxLength(PATTERN_CODE_MAX),
        HrmsValidators.code,
      ],
    }),
    name: new FormControl(this.source?.name ?? '', {
      nonNullable: true,
      validators: [
        Validators.required,
        HrmsValidators.notBlank,
        Validators.maxLength(PATTERN_NAME_MAX),
      ],
    }),
    color: new FormControl(this.source?.color ?? SHIFT_COLORS[0], { nonNullable: true }),
    active: new FormControl((this.data.pattern?.status ?? 'Active') === 'Active', {
      nonNullable: true,
    }),
    steps: new FormArray<StepGroup>(
      [...(this.source?.steps ?? [])]
        .sort((a, b) => a.sequence - b.sequence)
        .map((s) => stepGroup(s.shiftId ?? OFF, s.days)),
      { validators: [cycleRules] },
    ),
  });

  /** Current values, updated on every change. */
  private readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly color = computed(() => this.values().color);
  protected readonly tileText = computed(() => contrastText(this.color()));
  protected readonly tileLabel = computed(() => this.values().code.trim() || 'NEW');
  protected readonly cycleDays = computed(() =>
    this.values().steps.reduce((sum, s) => sum + (Number(s.days) || 0), 0),
  );
  /** Steps as the server would store them; empty while a step is incomplete. */
  private readonly cleanSteps = computed<RotationPatternStep[]>(() => {
    const steps = this.values().steps;
    if (steps.some((s) => s.shiftId === null || !(Number(s.days) >= 1))) return [];
    return steps.map((s, i) => ({
      sequence: i + 1,
      shiftId: s.shiftId === OFF ? null : (s.shiftId as number),
      days: Number(s.days),
    }));
  });
  protected readonly preview = computed<PreviewCell[][]>(() =>
    previewWeeks(this.cleanSteps(), this.previewAnchor(), this.data.shifts),
  );
  protected readonly stepsError = computed(() => {
    this.values();
    const steps = this.form.controls.steps;
    if (!(steps.touched || this.submitted())) return '';
    return (steps.errors?.['server'] as string) ?? (steps.errors?.['rule'] as string) ?? '';
  });

  constructor() {
    if (this.stepsLocked) {
      this.form.controls.steps.disable();
    }
    if (this.form.controls.steps.length === 0) {
      this.form.controls.steps.push(stepGroup(null, 7));
    }
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  protected get steps(): FormArray<StepGroup> {
    return this.form.controls.steps;
  }

  protected shiftLabel(id: number): string {
    const s = this.shiftById.get(id);
    return s ? `${s.code} · ${s.startTime}–${s.endTime}` : `Shift #${id}`;
  }

  protected textFor(color: string): string {
    return contrastText(color);
  }

  protected setColor(color: string): void {
    this.form.controls.color.setValue(color);
    this.form.controls.color.markAsDirty();
  }

  protected setPreviewAnchor(value: string): void {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) this.previewAnchor.set(value);
  }

  protected addStep(): void {
    if (this.stepsLocked || this.steps.length >= MAX_STEPS) return;
    this.steps.push(stepGroup(null, 1));
    this.steps.markAsTouched();
  }

  protected removeStep(index: number): void {
    if (this.stepsLocked || this.steps.length <= 1) return;
    this.steps.removeAt(index);
    this.steps.markAsTouched();
  }

  /** Moves a step up (-1) or down (+1); focus stays on the same button of the moved step. */
  protected moveStep(index: number, offset: -1 | 1, event?: Event): void {
    const target = index + offset;
    if (this.stepsLocked || target < 0 || target >= this.steps.length) return;
    const control = this.steps.at(index);
    this.steps.removeAt(index, { emitEvent: false });
    this.steps.insert(target, control);
    this.steps.markAsTouched();
    const button = event?.currentTarget as HTMLElement | undefined;
    const action = button?.dataset['action'];
    if (action) {
      queueMicrotask(() =>
        (
          document.querySelector(
            `[data-step="${target}"][data-action="${action}"]:not([disabled])`,
          ) as HTMLElement | null
        )?.focus(),
      );
    }
  }

  protected copy(): void {
    if (this.data.pattern) this.dialogRef.close({ copy: this.data.pattern });
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const values = {
      code: normalizeCode(v.code),
      name: v.name.trim(),
      color: v.color,
      status: v.active ? ('Active' as const) : ('Inactive' as const),
      steps: v.steps.map((s, i) => ({
        sequence: i + 1,
        shiftId: s.shiftId === OFF ? null : (s.shiftId as number),
        days: Number(s.days),
      })),
    };
    const existing = this.data.pattern;
    // Editing keeps the other fields (e.g. the row version the API issued).
    const request = existing
      ? this.patterns.update(existing.id, { ...withoutId(existing), ...values })
      : this.patterns.create({
          ...values,
          cycleDays: values.steps.reduce((sum, s) => sum + s.days, 0),
          inUse: false,
        });
    request.subscribe({
      next: (saved) => this.dialogRef.close({ saved }),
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
          this.formError.set('The rotation pattern could not be saved. Please try again.');
        }
      },
    });
  }
}
