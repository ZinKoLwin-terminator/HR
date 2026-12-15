import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { map, pairwise, startWith } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import {
  CalculationMethod,
  ComponentType,
  SalaryComponent,
} from '../../../core/models/payroll.models';
import { SalaryComponentDataService } from '../../../core/services/data/payroll-data.services';
import { componentAmount, sampleGross } from '../../../core/utilities/payroll-calc';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { UpperCaseInputDirective } from '../../../shared/forms/upper-case-input.directive';
import { normalizeCode } from '../../../shared/utilities/code.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import {
  CALCULATION_CHOICES,
  TYPE_CHOICES,
  amountText,
  moneyText,
  signedText,
  usesGross,
} from './salary-component-utils';

export interface SalaryComponentFormData {
  /** The component to edit, or null to add one. */
  component: SalaryComponent | null;
  /** Every component: for the duplicate code check and the gross the preview needs. */
  components: SalaryComponent[];
  /** The basic salary the preview is worked out on. */
  basic: number;
  currency: string;
}

/** Largest fixed amount accepted (the API's limit too). */
const MAX_AMOUNT = 1_000_000_000;

/** Sets (message) or clears (null) the `rule` error of a control, keeping its other errors. */
function setRule(control: AbstractControl | null, message: string | null): void {
  if (!control) return;
  const errors = { ...(control.errors ?? {}) };
  if (message) {
    errors['rule'] = message;
  } else {
    delete errors['rule'];
  }
  control.setErrors(Object.keys(errors).length ? errors : null, { emitEvent: false });
}

/** The amount must be above 0; a percentage cannot be more than 100. */
const valueRules: ValidatorFn = (group) => {
  const control = group.get('value');
  const raw = control?.value as number | string | null;
  if (raw === null || raw === '') {
    setRule(control, null);
    return null;
  }
  const n = Number(raw);
  const percent = group.get('calculation')?.value !== 'Fixed';
  const message = !(n > 0)
    ? 'Must be more than 0.'
    : percent && n > 100
      ? 'A percentage can’t be more than 100.'
      : !percent && n > MAX_AMOUNT
        ? `Can’t be more than ${amountText(MAX_AMOUNT)}.`
        : null;
  setRule(control, message);
  return message ? { value: true } : null;
};

/** Rejects a code another component already has (case-insensitive). */
function uniqueCode(taken: ReadonlySet<string>): ValidatorFn {
  return (control) =>
    taken.has(
      String(control.value ?? '')
        .trim()
        .toUpperCase(),
    )
      ? { rule: 'Another component already uses this code.' }
      : null;
}

const isPercent = (method: CalculationMethod) => method !== 'Fixed';

function withoutId(component: SalaryComponent): Omit<SalaryComponent, 'id'> {
  const copy: Partial<SalaryComponent> = { ...component };
  delete copy.id;
  return copy as Omit<SalaryComponent, 'id'>;
}

/** Add or edit a salary component: type and calculation cards, with a live preview of the amount. */
@Component({
  selector: 'app-salary-component-form-dialog',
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
    UpperCaseInputDirective,
  ],
  template: `
    @let earning = values().type === 'Earning';
    <header class="head">
      <span class="tile" [class.tile--deduction]="!earning" aria-hidden="true">
        <mat-icon>{{ earning ? 'add' : 'remove' }}</mat-icon>
      </span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit salary component' : 'Add salary component' }}</h2>
        <p>
          @if (data.component; as c) {
            {{ c.code }} · {{ c.type }}
          } @else {
            An earning or deduction for salary structures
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

        <div class="row row--name">
          <div class="field">
            <label class="label" for="sc-code">
              Code <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="sc-code"
                formControlName="code"
                appUpperCase
                maxlength="14"
                autocomplete="off"
                placeholder="e.g. BONUS"
                [errorStateMatcher]="afterSave"
                [attr.cdkFocusInitial]="isEdit ? null : ''"
              />
              <mat-hint>{{ isEdit ? 'Can’t be changed' : 'Shown on payslips' }}</mat-hint>
              <mat-error><app-field-error [control]="form.controls.code" label="Code" /></mat-error>
            </mat-form-field>
          </div>
          <div class="field">
            <label class="label" for="sc-name">
              Component name <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="sc-name"
                formControlName="name"
                maxlength="60"
                autocomplete="off"
                placeholder="e.g. Attendance bonus"
                [errorStateMatcher]="afterSave"
                [attr.cdkFocusInitial]="isEdit ? '' : null"
              />
              <mat-error
                ><app-field-error [control]="form.controls.name" label="Component name"
              /></mat-error>
            </mat-form-field>
          </div>
        </div>

        <fieldset class="group">
          <legend class="label">Type <span class="req" aria-hidden="true">*</span></legend>
          <div class="choices choices--2">
            @for (o of typeChoices; track o.value) {
              <label class="choice" [class.choice--on]="values().type === o.value">
                <input type="radio" name="type" formControlName="type" [value]="o.value" />
                <span class="choice__text">
                  <span class="choice__title">{{ o.label }}</span>
                  <span class="choice__hint">{{ o.hint }}</span>
                </span>
              </label>
            }
          </div>
        </fieldset>

        <fieldset class="group">
          <legend class="label">
            How it’s calculated <span class="req" aria-hidden="true">*</span>
          </legend>
          <div class="choices choices--3">
            @for (o of calculationChoices; track o.value) {
              @let off = o.value === 'PercentOfGross' && grossOff();
              <label
                class="choice"
                [class.choice--on]="values().calculation === o.value"
                [class.choice--off]="off"
              >
                <input
                  type="radio"
                  name="calculation"
                  formControlName="calculation"
                  [value]="o.value"
                  [attr.disabled]="off ? '' : null"
                />
                <span class="choice__text">
                  <span class="choice__title">{{ o.label }}</span>
                  <span class="choice__hint">{{ off ? 'Deductions only' : o.hint }}</span>
                </span>
              </label>
            }
          </div>
        </fieldset>

        <div class="row">
          <div class="field">
            <label class="label" for="sc-value">
              {{ percent() ? 'Percentage' : 'Monthly amount' }}
              <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="sc-value"
                type="number"
                min="0"
                [attr.max]="percent() ? 100 : null"
                [attr.step]="percent() ? '0.01' : '1'"
                formControlName="value"
                [errorStateMatcher]="afterSave"
              />
              <span matTextSuffix class="unit">{{ percent() ? '%' : data.currency }}</span>
              <mat-hint>{{ percent() ? 'Up to 100%' : 'Same amount every month' }}</mat-hint>
              <mat-error
                ><app-field-error
                  [control]="form.controls.value"
                  [label]="percent() ? 'Percentage' : 'Monthly amount'"
              /></mat-error>
            </mat-form-field>
          </div>
          <div
            class="preview"
            [class.preview--plus]="preview().amount !== null && earning"
            [class.preview--minus]="preview().amount !== null && !earning"
            aria-live="polite"
          >
            <span class="preview__basis">{{ preview().basis }}</span>
            <strong class="preview__amount">{{ preview().text }}</strong>
          </div>
        </div>

        <div class="field">
          <label class="label" for="sc-description">
            Description <span class="optional">(optional)</span>
          </label>
          <mat-form-field subscriptSizing="dynamic">
            <textarea
              matInput
              id="sc-description"
              formControlName="description"
              rows="2"
              maxlength="250"
              placeholder="What this is for, shown on payslips"
              [errorStateMatcher]="afterSave"
            ></textarea>
            <mat-error
              ><app-field-error [control]="form.controls.description" label="Description"
            /></mat-error>
          </mat-form-field>
        </div>

        <div class="card">
          <div class="card__text">
            <span class="card__title" id="sc-active">Active</span>
            <span class="card__hint">Inactive components are skipped in payroll runs</span>
          </div>
          <mat-slide-toggle formControlName="active" aria-labelledby="sc-active" />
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
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create component' }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    :host {
      display: block;
      --plus: light-dark(#0f766e, #5eead4);
      --minus: light-dark(#c62828, #fca5a5);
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
      width: 46px;
      height: 46px;
      border-radius: 12px;
      background: var(--plus);
      color: light-dark(#fff, #042f2e);
      transition: background-color 0.15s;
    }
    .tile--deduction {
      background: var(--minus);
      color: light-dark(#fff, #450a0a);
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
      overflow-x: hidden;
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
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      align-items: start;
    }
    .row--name {
      grid-template-columns: minmax(0, 1fr) minmax(0, 2.6fr);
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
      padding: 0;
      font-size: 12.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .optional {
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .req {
      color: var(--mat-sys-error);
    }
    .unit {
      padding-left: 4px;
      font-size: 12px;
      font-weight: 700;
      color: var(--mat-sys-on-surface-variant);
    }
    .group {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .choices {
      display: grid;
      gap: 8px;
    }
    .choices--2 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .choices--3 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .choice {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface);
      cursor: pointer;
      transition:
        border-color 0.12s,
        background-color 0.12s;
    }
    .choice:hover:not(.choice--on, .choice--off) {
      background: var(--mat-sys-surface-container-low);
    }
    .choice--on {
      border-color: var(--app-color-primary);
      box-shadow: inset 0 0 0 1px var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 5%, var(--mat-sys-surface));
    }
    .choice--off {
      cursor: not-allowed;
      opacity: 0.55;
    }
    .choice:has(input:focus-visible) {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .choice input {
      flex: none;
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--app-color-primary);
      cursor: inherit;
    }
    .choice__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .choice__title {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .choice__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      min-height: 68px;
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      box-sizing: border-box;
      background: var(--mat-sys-surface-container-lowest);
      transition: background-color 0.15s;
    }
    .preview__basis {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview__amount {
      font-size: 20px;
      font-weight: 800;
      line-height: 28px;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview--plus {
      border-color: color-mix(in srgb, var(--plus) 25%, transparent);
      background: color-mix(in srgb, var(--plus) 7%, var(--mat-sys-surface));
    }
    .preview--plus .preview__amount {
      color: var(--plus);
    }
    .preview--minus {
      border-color: color-mix(in srgb, var(--minus) 25%, transparent);
      background: color-mix(in srgb, var(--minus) 7%, var(--mat-sys-surface));
    }
    .preview--minus .preview__amount {
      color: var(--minus);
    }
    .card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface);
    }
    .card__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .card__title {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .card__hint {
      font-size: 11.5px;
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
      .row--name,
      .choices--2,
      .choices--3 {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class SalaryComponentFormDialogComponent {
  protected readonly data = inject<SalaryComponentFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<SalaryComponentFormDialogComponent, SalaryComponent>>(MatDialogRef);
  private readonly api = inject(SalaryComponentDataService);

  protected readonly isEdit = this.data.component !== null;
  protected readonly typeChoices = TYPE_CHOICES;
  protected readonly calculationChoices = CALCULATION_CHOICES;

  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  /** Errors show once Save has been pressed, not while the user is still filling the form in. */
  protected readonly afterSave: ErrorStateMatcher = {
    isErrorState: (control, form) => !!(control?.invalid && form?.submitted),
  };

  /** The other components: their codes are taken, and their earnings make up gross. */
  private readonly others = this.data.components.filter((c) => c.id !== this.data.component?.id);

  protected readonly form = new FormGroup(
    {
      code: new FormControl(
        { value: this.data.component?.code ?? '', disabled: this.isEdit },
        {
          nonNullable: true,
          validators: [
            Validators.required,
            HrmsValidators.notBlank,
            Validators.maxLength(14),
            HrmsValidators.code,
            uniqueCode(new Set(this.others.map((c) => c.code.trim().toUpperCase()))),
          ],
        },
      ),
      name: new FormControl(this.data.component?.name ?? '', {
        nonNullable: true,
        validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(60)],
      }),
      type: new FormControl<ComponentType>(this.data.component?.type ?? 'Earning', {
        nonNullable: true,
      }),
      calculation: new FormControl<CalculationMethod>(this.data.component?.calculation ?? 'Fixed', {
        nonNullable: true,
      }),
      value: new FormControl<number | null>(this.data.component?.value ?? null, {
        validators: [Validators.required],
      }),
      description: new FormControl(this.data.component?.description ?? '', {
        nonNullable: true,
        validators: [Validators.maxLength(250)],
      }),
      active: new FormControl((this.data.component?.status ?? 'Active') === 'Active', {
        nonNullable: true,
      }),
    },
    { validators: [valueRules] },
  );

  /** Current values (raw: includes the locked code), updated on every change. */
  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly percent = computed(() => isPercent(this.values().calculation));

  /**
   * "% of gross" is for deductions: payroll pays an earning set to it on basic. It stays selectable
   * for an earning that already has it, so editing that earning does not change it silently.
   */
  protected readonly grossOff = computed(
    () => this.values().type === 'Earning' && this.values().calculation !== 'PercentOfGross',
  );

  /** The amount on the chosen sample basic salary, from the current values. */
  protected readonly preview = computed(() => {
    const v = this.values();
    const basic = this.data.basic;
    const gross = sampleGross(basic, this.others);
    const draft = { type: v.type, calculation: v.calculation };
    const basis =
      `On a basic salary of ${amountText(basic)}` +
      (usesGross(draft) ? ` (gross ${amountText(gross)})` : '');
    const raw = v.value as number | string | null;
    const n = Number(raw);
    const valid =
      raw !== null &&
      raw !== '' &&
      n > 0 &&
      (isPercent(v.calculation) ? n <= 100 : n <= MAX_AMOUNT);
    if (!valid) {
      return { basis, amount: null, text: '—' };
    }
    const amount = componentAmount({ ...draft, value: n }, basic, gross);
    return {
      basis,
      amount,
      text: signedText(v.type, moneyText(amount, this.data.currency)),
    };
  });

  constructor() {
    const controls = this.form.controls;
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) {
        this.formError.set('');
      }
    });

    // An earning cannot be a percentage of gross (see grossOff): fall back to % of basic.
    controls.type.valueChanges.subscribe((type) => {
      if (type === 'Earning' && controls.calculation.value === 'PercentOfGross') {
        controls.calculation.setValue('PercentOfBasic');
      }
    });

    // Amounts and percentages are different numbers: switching between a fixed amount and a
    // percentage brings back what was last entered for that kind, instead of carrying 50000 into %.
    const original = this.data.component;
    const remembered = {
      fixed: original && !isPercent(original.calculation) ? original.value : null,
      percent: original && isPercent(original.calculation) ? original.value : null,
    };
    controls.calculation.valueChanges
      .pipe(startWith(controls.calculation.value), pairwise())
      .subscribe(([before, after]) => {
        if (isPercent(before) === isPercent(after)) return;
        remembered[isPercent(before) ? 'percent' : 'fixed'] = controls.value.value;
        controls.value.setValue(remembered[isPercent(after) ? 'percent' : 'fixed']);
      });
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.form.markAllAsTouched();
    this.form.updateValueAndValidity();
    if (this.form.invalid) {
      return;
    }
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const values = {
      code: normalizeCode(v.code),
      name: v.name.trim(),
      type: v.type,
      calculation: v.calculation,
      value: Number(v.value),
      description: v.description.trim(),
      status: v.active ? ('Active' as const) : ('Inactive' as const),
    };
    const existing = this.data.component;
    // Editing keeps any other fields of the component (e.g. the row version the API issued).
    const request = existing
      ? this.api.update(existing.id, { ...withoutId(existing), ...values })
      : this.api.create(values);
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
          this.formError.set('The salary component could not be saved. Please try again.');
        }
      },
    });
  }
}
