import { AbstractControl, FormControl, FormGroup, ValidatorFn, Validators } from '@angular/forms';
import { FieldConfig, FormValues } from '../components/crud/crud.models';
import { normalizeCode } from '../utilities/code.util';
import { HrmsValidators } from '../validators/hrms-validators';

/** Validators implied by a field's declarative configuration. */
export function validatorsFor(field: FieldConfig): ValidatorFn[] {
  const list: ValidatorFn[] = [];
  if (field.required) list.push(Validators.required);
  else if (field.requiredWhen) list.push(requiredWhenValidator(field.requiredWhen));
  if (field.type === 'text' || field.type === 'textarea') list.push(HrmsValidators.notBlank);
  if (field.type === 'email') list.push(Validators.email);
  if (field.minLength) list.push(Validators.minLength(field.minLength));
  if (field.maxLength) list.push(Validators.maxLength(field.maxLength));
  if (field.type === 'number') {
    list.push(
      HrmsValidators.numberBetween(
        field.min ?? Number.MIN_SAFE_INTEGER,
        field.max ?? Number.MAX_SAFE_INTEGER,
      ),
    );
  }
  if (field.pattern === 'code') list.push(HrmsValidators.code);
  if (field.pattern === 'phone' || field.type === 'tel') list.push(HrmsValidators.phone);
  if (field.pattern === 'digits') list.push(Validators.pattern(/^\d+$/));
  if (field.notInFuture) list.push(HrmsValidators.notInFuture);
  if (field.minAge) list.push(HrmsValidators.minAge(field.minAge));
  if (field.rule) list.push(ruleValidator(field.rule));
  return list;
}

/**
 * A cross-field rule written as `(values) => message | null`. It reads the whole form, so the
 * dialog re-validates the field whenever another value changes. Skipped until the control sits in a form.
 */
function ruleValidator(rule: (values: FormValues) => string | null): ValidatorFn {
  return (control: AbstractControl) => {
    const message = control.parent ? rule(control.parent.getRawValue() as FormValues) : null;
    return message ? { rule: message } : null;
  };
}

/**
 * `required` while `when(values)` is true. Reads the whole form like a rule, so it is re-checked
 * whenever another value changes (see {@link wireAdaptiveFields}).
 */
function requiredWhenValidator(when: (values: FormValues) => boolean): ValidatorFn {
  return (control: AbstractControl) =>
    control.parent && when(control.parent.getRawValue() as FormValues)
      ? Validators.required(control)
      : null;
}

/** True when the field is required for these form values (`required`, or `requiredWhen`). */
export function isFieldRequired(field: FieldConfig, values: FormValues | null): boolean {
  return !!field.required || (!!field.requiredWhen && !!values && field.requiredWhen(values));
}

export function emptyValue(field: FieldConfig): unknown {
  switch (field.type) {
    case 'select':
    case 'number':
      return null;
    case 'multiselect':
      return [];
    case 'toggle':
      return false;
    default:
      return '';
  }
}

export type FieldFormGroup = FormGroup<Record<string, FormControl<unknown>>>;

/** Builds a flat reactive form from field configs. */
export function buildFormGroup(
  fields: readonly FieldConfig[],
  values: FormValues,
  options: { disabledKeys?: ReadonlySet<string>; validators?: ValidatorFn[] } = {},
): FieldFormGroup {
  const controls: Record<string, FormControl<unknown>> = {};
  for (const field of fields) {
    controls[field.key] = new FormControl<unknown>(
      {
        value: values[field.key] ?? emptyValue(field),
        disabled: options.disabledKeys?.has(field.key) ?? false,
      },
      validatorsFor(field),
    );
  }
  return new FormGroup(controls, { validators: options.validators ?? [] });
}

/** Trims text and upper-cases codes (`pattern: 'code'`); blank optional selects/numbers become null. */
export function normalizeValues(fields: readonly FieldConfig[], raw: FormValues): FormValues {
  const result: FormValues = { ...raw };
  for (const field of fields) {
    const value = raw[field.key];
    if (typeof value === 'string' && field.type !== 'password') {
      result[field.key] = field.pattern === 'code' ? normalizeCode(value) : value.trim();
    }
    if (
      (field.type === 'select' || field.type === 'number') &&
      (value === '' || value === undefined)
    ) {
      result[field.key] = null;
    }
  }
  return result;
}

/**
 * Applies the adaptive rules of the fields (`visibleWhen`, `force`, `rule`, `requiredWhen`) now and
 * again whenever any value changes. Fields in `fixedKeys` (locked, calculated) are left alone.
 */
export function wireAdaptiveFields(
  fields: readonly FieldConfig[],
  form: FieldFormGroup,
  fixedKeys: ReadonlySet<string>,
): void {
  const adaptive = fields.filter((f) => !fixedKeys.has(f.key) && (f.visibleWhen || f.force));
  const ruled = fields.filter((f) => f.rule || f.requiredWhen);
  if (adaptive.length === 0 && ruled.length === 0) {
    return;
  }
  const apply = () => {
    // A forced value can change what is visible, so settle in two passes.
    for (let pass = 0; pass < 2; pass++) {
      const raw = form.getRawValue() as FormValues;
      for (const field of adaptive) {
        const control = form.controls[field.key];
        if (field.visibleWhen && !field.visibleWhen(raw)) {
          if (control.enabled) control.disable({ emitEvent: false });
          const empty = emptyValue(field);
          if (control.value !== empty) control.setValue(empty, { emitEvent: false });
          continue;
        }
        const forced = field.force?.(raw) ?? null;
        if (forced) {
          if (control.enabled) control.disable({ emitEvent: false });
          if (control.value !== forced.value) control.setValue(forced.value, { emitEvent: false });
        } else if (control.disabled) {
          control.enable({ emitEvent: false });
        }
      }
    }
    for (const field of ruled) {
      form.controls[field.key].updateValueAndValidity({ emitEvent: false });
    }
  };
  form.valueChanges.subscribe(apply);
  apply();
}

/**
 * Clears dependent dropdowns when their parent changes and the current value
 * is no longer one of the available options.
 */
export function wireDependentFields(
  fields: readonly FieldConfig[],
  form: FieldFormGroup,
  optionsFor: (field: FieldConfig) => { value: unknown }[],
): void {
  for (const field of fields.filter((f) => f.dependsOn)) {
    form.controls[field.dependsOn!].valueChanges.subscribe(() => {
      const control = form.controls[field.key];
      const current = control.value;
      if (current !== null && current !== undefined && current !== '') {
        if (!optionsFor(field).some((o) => o.value === current)) {
          control.setValue(null);
        }
      }
    });
  }
}
