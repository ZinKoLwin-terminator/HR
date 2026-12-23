import { Component, ElementRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { catchError, debounceTime, map, merge, of, startWith, switchMap } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { EMPLOYMENT_TYPES } from '../../../core/models/employee.models';
import { CompanyRef, JobGradeRef } from '../../../core/models/organization.models';
import {
  OVERTIME_DAY_TYPES,
  OvertimeDayType,
  OvertimeDivisorMethod,
  OvertimePolicy,
  OvertimePolicyInput,
  OvertimePreview,
  OvertimePreviewRequest,
  OvertimeRateType,
} from '../../../core/models/overtime-policy.models';
import { SalaryComponent } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { OvertimePolicyDataService } from '../../../core/services/data/overtime-policy-data.service';
import {
  DAY_TYPE_LABELS,
  OvertimePolicyErrors,
  overtimePolicyErrors,
  overtimeRuleErrors,
  tierError,
  tierProblem,
} from '../../../core/utilities/overtime-policy-rules';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { addDays, startOfMonth, todayIso } from '../../../shared/utilities/date.util';
import {
  PolicyForm,
  TierForm,
  addTier,
  copyNormalDay,
  createPolicyForm,
  editedDayTypes,
  formNeedsHourlyRate,
  policyFromForm,
  removeTier,
  usesHoursPerDay,
} from './overtime-policy-form';
import {
  groupParts,
  minutesText,
  newPolicyInput,
  numberText,
  previewFormula,
  ratesSummary,
  suggestedName,
} from './overtime-policy-utils';

export type OvertimePolicyFormMode = 'create' | 'edit' | 'revise';

export interface OvertimePolicyFormData {
  mode: OvertimePolicyFormMode;
  /** The policy to edit or revise; null to add one. */
  policy: OvertimePolicy | null;
  companies: CompanyRef[];
  /** Most junior first. */
  grades: JobGradeRef[];
  /** Earnings that can count in the base. */
  earnings: SalaryComponent[];
}

type NumberField =
  | 'minMinutes'
  | 'maxMinutes'
  | 'thresholdMinutes'
  | 'dailyCapMinutes'
  | 'weeklyCapMinutes'
  | 'monthlyCapMinutes';

interface MinuteField {
  key: NumberField;
  label: string;
  hint: string;
}

/** Start dates offered to a revision: the day after everything that is already fixed. */
function firstRevisionDay(policy: OvertimePolicy): string {
  const fixed = [policy.effectiveFrom, policy.lastUsedOn ?? ''].sort().at(-1)!;
  const earliest = addDays(fixed, 1);
  const today = todayIso();
  const suggested = earliest > today ? earliest : today;
  return policy.effectiveTo !== null && suggested > policy.effectiveTo
    ? policy.effectiveTo
    : suggested;
}

/** Add, edit or revise an overtime policy, with a live example of what it pays. */
@Component({
  selector: 'app-overtime-policy-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    FieldErrorComponent,
  ],
  templateUrl: './overtime-policy-form-dialog.component.html',
  styleUrl: './overtime-policy-form-dialog.component.scss',
})
export class OvertimePolicyFormDialogComponent {
  protected readonly data = inject<OvertimePolicyFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<OvertimePolicyFormDialogComponent, OvertimePolicy>>(MatDialogRef);
  private readonly api = inject(OvertimePolicyDataService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly mode = this.data.mode;
  protected readonly title = {
    create: 'Add overtime policy',
    edit: 'Edit overtime policy',
    revise: 'Revise overtime policy',
  }[this.mode];
  protected readonly saveLabel = {
    create: 'Create policy',
    edit: 'Save changes',
    revise: 'Create new version',
  }[this.mode];
  /** The policy for everyone keeps its group and has no end date. */
  protected readonly fixedGroup = this.mode === 'revise' || (this.data.policy?.isDefault ?? false);
  protected readonly group = this.data.policy
    ? groupParts(this.data.policy, this.data).join(' · ')
    : '';

  protected readonly currency = inject(AppSettingsService).currencyCode;
  protected readonly employmentTypes = EMPLOYMENT_TYPES;
  protected readonly dayLabels = DAY_TYPE_LABELS;
  protected readonly dayTypes = OVERTIME_DAY_TYPES;
  protected readonly divisors: { value: OvertimeDivisorMethod; label: string }[] = [
    { value: 'ActualWorkingDays', label: 'Working days of the month' },
    { value: 'FixedDays', label: 'A fixed number of days' },
    { value: 'FixedMonthlyHours', label: 'A fixed number of hours a month' },
    { value: 'AnnualWeekly', label: 'A year of fixed weekly hours (× 12 ÷ 52)' },
  ];
  protected readonly rateTypes: { value: OvertimeRateType; label: string }[] = [
    { value: 'Multiplier', label: 'Times the hourly rate' },
    { value: 'FixedPerHour', label: 'Amount per hour' },
    { value: 'FixedPerDay', label: 'Amount per day' },
  ];
  protected readonly limitFields: MinuteField[] = [
    { key: 'minMinutes', label: 'Shortest request', hint: 'Shorter time is not paid' },
    { key: 'maxMinutes', label: 'Longest request', hint: '720 = 12 hours' },
    { key: 'thresholdMinutes', label: 'Threshold', hint: '0 = none' },
  ];
  protected readonly capFields: MinuteField[] = [
    { key: 'dailyCapMinutes', label: 'Paid at most per entry', hint: 'Empty = no cap' },
    { key: 'weeklyCapMinutes', label: 'Paid at most a week', hint: 'Monday to Sunday' },
    { key: 'monthlyCapMinutes', label: 'Paid at most a month', hint: 'Calendar month' },
  ];

  protected readonly form: PolicyForm = createPolicyForm(this.startValue());
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** What the server said about the rates as a whole. */
  protected readonly serverRatesError = signal('');
  /** Messages are shown once Save was pressed. */
  protected readonly submitted = signal(false);

  /** What would be saved, after every change. */
  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => ({
        input: policyFromForm(this.form),
        raw: this.form.getRawValue(),
        hourly: formNeedsHourlyRate(this.form),
      })),
    ),
    { requireSync: true },
  );

  protected readonly editedDays = computed(() => editedDayTypes(this.values().raw.sameEveryDay));
  protected readonly divisorUnit = computed(() => {
    switch (this.values().raw.divisorMethod) {
      case 'FixedDays':
        return { label: 'Days', unit: 'days', hint: 'For example 26 or 30' };
      case 'FixedMonthlyHours':
        return { label: 'Hours a month', unit: 'hours', hint: 'For example 176 or 208' };
      case 'AnnualWeekly':
        return { label: 'Hours a week', unit: 'hours', hint: 'For example 44 or 48' };
      default:
        return null;
    }
  });
  protected readonly usesHoursPerDay = computed(() =>
    usesHoursPerDay(this.values().raw.divisorMethod),
  );
  protected readonly summary = computed(() => {
    const { input } = this.values();
    return this.ruleErrors()['rates'] ? '' : ratesSummary(input);
  });
  private readonly ruleErrors = computed<OvertimePolicyErrors>(() =>
    overtimeRuleErrors({ ...this.values().input, name: 'x' }),
  );

  // ---- Live example -------------------------------------------------------------------------------

  protected readonly example = new FormGroup({
    basicSalary: new FormControl(500_000, { nonNullable: true }),
    workingDays: new FormControl(22, { nonNullable: true }),
    dayType: new FormControl<OvertimeDayType>('Normal', { nonNullable: true }),
    startTime: new FormControl('18:00', { nonNullable: true }),
    endTime: new FormControl('20:30', { nonNullable: true }),
    shiftHours: new FormControl(8, { nonNullable: true }),
  });
  private readonly exampleValues = toSignal(
    this.example.valueChanges.pipe(
      startWith(null),
      map(() => this.example.getRawValue()),
    ),
    { requireSync: true },
  );
  /** Null while the rules or the example are not complete. */
  private readonly previewRequest = computed<OvertimePreviewRequest | null>(() => {
    const e = this.exampleValues();
    const { input } = this.values();
    const usable =
      Object.keys(this.ruleErrors()).length === 0 &&
      e.startTime !== '' &&
      e.endTime !== '' &&
      e.startTime !== e.endTime &&
      Number(e.basicSalary) >= 0 &&
      Number(e.workingDays) >= 0;
    if (!usable) return null;
    return {
      // The example does not depend on the name or the dates, which may still be empty.
      policy: {
        ...input,
        name: input.name || 'Preview',
        effectiveFrom: input.effectiveFrom || todayIso(),
        effectiveTo: null,
      },
      basicSalary: Number(e.basicSalary),
      workingDays: Number(e.workingDays),
      dayType: e.dayType,
      startTime: e.startTime,
      endTime: e.endTime,
      shiftHours: input.hoursMethod === 'FromShift' ? Number(e.shiftHours) : null,
    };
  });
  protected readonly preview = toSignal(
    toObservable(this.previewRequest).pipe(
      debounceTime(250),
      switchMap((request) =>
        request
          ? this.api.preview(request).pipe(
              map((result) => ({ result, request, error: '' })),
              catchError((e: unknown) =>
                of({
                  result: null,
                  request,
                  error: isAppError(e) ? e.message : 'The example could not be worked out.',
                }),
              ),
            )
          : of({
              result: null as OvertimePreview | null,
              request: null as OvertimePreviewRequest | null,
              error: 'Complete the rates to see what they pay.',
            }),
      ),
    ),
    {
      initialValue: {
        result: null as OvertimePreview | null,
        request: null as OvertimePreviewRequest | null,
        error: '',
      },
    },
  );
  /** How the example is worked out, from the very request the result answers. */
  protected readonly formula = computed(() => {
    const { result, request } = this.preview();
    return result && request ? previewFormula(request, result, this.data.earnings) : [];
  });

  constructor() {
    const { controls } = this.form;
    if (this.mode === 'create') {
      const suggest = () => {
        if (controls.name.pristine) {
          controls.name.setValue(suggestedName(this.form.getRawValue(), this.data));
        }
      };
      suggest();
      const { companyId, jobGradeId, employmentType } = controls;
      merge(companyId.valueChanges, jobGradeId.valueChanges, employmentType.valueChanges)
        .pipe(takeUntilDestroyed())
        .subscribe(() => suggest());
    }
    // The first time the days may differ they start as the normal day; after that (or when the policy
    // already had different days) the other days keep their own rates while the switch is on.
    let ownRates = !controls.sameEveryDay.value;
    controls.sameEveryDay.valueChanges.pipe(takeUntilDestroyed()).subscribe((same) => {
      if (same || ownRates) return;
      ownRates = true;
      copyNormalDay(this.form);
    });
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      if (this.saving()) return;
      if (this.formError()) this.formError.set('');
      if (this.serverRatesError()) this.serverRatesError.set('');
    });
  }

  private startValue(): OvertimePolicyInput {
    const { policy } = this.data;
    if (!policy) return newPolicyInput(startOfMonth(todayIso()));
    return this.mode === 'revise' ? { ...policy, effectiveFrom: firstRevisionDay(policy) } : policy;
  }

  // ---- Template helpers ---------------------------------------------------------------------------

  protected number(value: number): string {
    return numberText(value);
  }

  protected minutes(value: number): string {
    return minutesText(value);
  }

  protected tiers(day: OvertimeDayType) {
    return this.form.controls.rates.controls[day];
  }

  /** Where a range starts: the end of the one before it. */
  protected tierStart(day: OvertimeDayType, index: number): number {
    return index === 0 ? 0 : Number(this.tiers(day).at(index - 1).value.toMinutes) || 0;
  }

  protected tierUnit(type: OvertimeRateType): string {
    return type === 'Multiplier' ? '×' : this.currency();
  }

  protected ratesError(day: OvertimeDayType): string {
    return this.submitted() ? tierError(this.values().input.rates, day) : '';
  }

  protected add(day: OvertimeDayType): void {
    addTier(this.tiers(day));
  }

  protected remove(day: OvertimeDayType, index: number): void {
    removeTier(this.tiers(day), index);
  }

  protected tierTitle(day: OvertimeDayType, index: number, tier: TierForm): string {
    const to = tier.value.toMinutes;
    const from = this.tierStart(day, index);
    if (index === this.tiers(day).length - 1) {
      return index === 0 ? 'All overtime' : `After ${minutesText(from)}`;
    }
    return index === 0
      ? `First ${minutesText(Number(to) || 0)}`
      : `${minutesText(from)} to ${minutesText(Number(to) || 0)}`;
  }

  // ---- Saving -------------------------------------------------------------------------------------

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.form.markAllAsTouched();
    const input = policyFromForm(this.form);
    const errors = overtimePolicyErrors(this.mode === 'revise' ? revision(input) : input);
    if (Object.keys(errors).length) {
      this.formError.set('The policy was not saved. Please check the marked fields.');
      this.showErrors(errors, input);
      return;
    }
    this.showErrors({}, input);
    this.saving.set(true);
    this.formError.set('');
    const { policy } = this.data;
    const request =
      policy === null
        ? this.api.create(input)
        : this.mode === 'revise'
          ? this.api.revise(policy.id, revision(input), policy.rowVersion)
          : this.api.update(policy.id, input, policy.rowVersion);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          this.showErrors(error.fieldErrors ?? {}, input);
        } else {
          this.formError.set('The overtime policy could not be saved. Please try again.');
        }
      },
    });
  }

  /**
   * Puts each message on its field (clearing the ones before) and moves to the first one. A message
   * without a field on the screen is added to the banner, so a refused save always says why.
   */
  private showErrors(errors: OvertimePolicyErrors, input: OvertimePolicyInput): void {
    revalidate(this.form);
    this.serverRatesError.set('');
    const unplaced: string[] = [];
    for (const [field, message] of Object.entries(errors)) {
      if (field === 'rates' || field.startsWith('rates[') || field.startsWith('rates.')) {
        this.showRatesError(message, input);
        continue;
      }
      const control = this.form.get(field);
      if (!control || (this.fixedGroup && HIDDEN_FIXED.includes(field))) unplaced.push(message);
      else control.setErrors({ server: message });
    }
    const extra = unplaced.filter((message) => !this.formError().includes(message));
    if (extra.length) this.formError.update((text) => [text, ...extra].join(' '));
    if (Object.keys(errors).length) this.focusFirstError();
  }

  /** Marks the range that is wrong; a message of the server about something else stands on its own. */
  private showRatesError(message: string, input: OvertimePolicyInput): void {
    let marked = false;
    for (const day of this.editedDays()) {
      const problem = tierProblem(input.rates, day);
      if (!problem) continue;
      marked = true;
      const control = this.tiers(day).at(problem.index)?.controls[problem.field];
      control?.setErrors({ server: problem.message });
      control?.markAsTouched();
    }
    if (!marked) this.serverRatesError.update((text) => (text ? `${text} ${message}` : message));
  }

  /** Once the messages are on the page. */
  private focusFirstError(): void {
    setTimeout(() => {
      const host = this.host.nativeElement;
      const first = host.querySelector<HTMLElement>(
        '.main input.ng-invalid, .main mat-select.ng-invalid, .main .rates-error',
      );
      if (first?.classList.contains('rates-error')) {
        host.querySelector<HTMLElement>('fieldset.day input')?.focus();
      } else {
        (first ?? host.querySelector<HTMLElement>('.banner'))?.focus();
      }
    });
  }
}

/** Not on the screen when the group is fixed (a revision, or the policy for everyone). */
const HIDDEN_FIXED = ['companyId', 'jobGradeId', 'employmentType', 'effectiveTo'];

/** Clears messages set by hand on every control below `control`. */
function revalidate(control: AbstractControl): void {
  if (control instanceof FormGroup || control instanceof FormArray) {
    for (const child of Object.values(control.controls) as AbstractControl[]) revalidate(child);
  }
  control.updateValueAndValidity({ onlySelf: true, emitEvent: false });
}

/** The revise body: everything but the group and the end date, which the new version takes over. */
function revision(input: OvertimePolicyInput) {
  const copy: Partial<OvertimePolicyInput> = { ...input };
  delete copy.companyId;
  delete copy.jobGradeId;
  delete copy.employmentType;
  delete copy.effectiveTo;
  return copy as Omit<
    OvertimePolicyInput,
    'companyId' | 'jobGradeId' | 'employmentType' | 'effectiveTo'
  >;
}
