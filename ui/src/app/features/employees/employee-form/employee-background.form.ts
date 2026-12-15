import { FormArray, FormControl, FormGroup } from '@angular/forms';
import {
  BACKGROUND_LIST_KEYS,
  BackgroundListKey,
  EmployeeBackground,
  EmployeeBackgroundUpdate,
} from '../../../core/models/employee-background.models';
import { FormValues } from '../../../shared/components/crud/crud.models';
import {
  FieldFormGroup,
  buildFormGroup,
  normalizeValues,
} from '../../../shared/forms/form-builder';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { BackgroundSectionConfig } from './employee-background.config';

/*
 * Pure helpers for the background part of the employee form. It is a separate form group (three
 * FormArrays), so the employee's own form, model and save flow stay as they were.
 */

export type BackgroundRows = FormArray<FieldFormGroup>;
export type BackgroundForm = FormGroup<Record<BackgroundListKey, BackgroundRows>>;

/**
 * One row: the section's fields plus a hidden `id` (null for a new row). A date range (work
 * experience) is checked on the row, like the API's "end not before start".
 */
export function buildBackgroundRow(
  section: BackgroundSectionConfig,
  values: FormValues = {},
  disabled = false,
): FieldFormGroup {
  const row = buildFormGroup(section.fields, values, {
    validators: section.dateRange ? [HrmsValidators.dateRange(...section.dateRange)] : [],
  });
  row.addControl('id', new FormControl<unknown>(values['id'] ?? null));
  if (disabled) {
    row.disable();
  }
  return row;
}

/** The three lists of `background` (none when null) as FormArrays; all disabled when read-only. */
export function buildBackgroundForm(
  sections: readonly BackgroundSectionConfig[],
  background: EmployeeBackground | null,
  disabled = false,
): BackgroundForm {
  const arrays = {} as Record<BackgroundListKey, BackgroundRows>;
  for (const key of BACKGROUND_LIST_KEYS) {
    const section = sections.find((s) => s.key === key);
    const rows = (background?.[key] ?? []) as unknown as FormValues[];
    arrays[key] = new FormArray(
      section ? rows.map((row) => buildBackgroundRow(section, row, disabled)) : [],
    );
  }
  return new FormGroup(arrays);
}

/**
 * Replaces the rows of `form` with the lists of `background`, in the server's order, and marks it
 * pristine. Used after a save: the API returns the lists sorted (not in the order sent), so the
 * rows are rebuilt from the response instead of matching ids by position. The FormGroup stays the
 * same instance (subscriptions to its events keep working); each list gets a new FormArray, so a
 * section component bound to it sees a new input and renders the new rows.
 */
export function refillBackgroundForm(
  form: BackgroundForm,
  sections: readonly BackgroundSectionConfig[],
  background: EmployeeBackground,
  disabled = false,
): void {
  const fresh = buildBackgroundForm(sections, background, disabled);
  for (const key of BACKGROUND_LIST_KEYS) {
    form.setControl(key, fresh.controls[key], { emitEvent: false });
  }
  form.markAsPristine();
  form.markAsUntouched();
  form.updateValueAndValidity();
}

/** A form value as the model holds it, by the field's type. */
function toModelValue(type: string, value: unknown): unknown {
  switch (type) {
    case 'date':
      return value ? String(value) : null;
    case 'number':
      return value === null || value === undefined || value === '' ? null : Number(value);
    case 'toggle':
      return value === true;
    case 'select':
      return value ?? null;
    default:
      return String(value ?? '').trim();
  }
}

/** What a save sends: every row of the three lists (trimmed), with the version that was read. */
export function backgroundFromForm(
  form: BackgroundForm,
  sections: readonly BackgroundSectionConfig[],
  version: string | null,
): EmployeeBackgroundUpdate {
  const lists = {} as Record<BackgroundListKey, unknown[]>;
  for (const key of BACKGROUND_LIST_KEYS) {
    const section = sections.find((s) => s.key === key);
    lists[key] = section
      ? form.controls[key].controls.map((row) => {
          const raw = normalizeValues(section.fields, row.getRawValue() as FormValues);
          const result: FormValues = { id: raw['id'] ?? null };
          for (const field of section.fields) {
            result[field.key] = toModelValue(field.type, raw[field.key]);
          }
          return result;
        })
      : [];
  }
  return { ...(lists as unknown as Omit<EmployeeBackgroundUpdate, 'version'>), version };
}

/** True when any list has a row. */
export function backgroundFormHasRows(form: BackgroundForm): boolean {
  return BACKGROUND_LIST_KEYS.some((key) => form.controls[key].length > 0);
}

/**
 * Puts the server's field errors (`family.0.name`) on the matching controls as `server` errors.
 * Returns the messages that match no field (for example `family`: "Add at most 20 ...").
 */
export function applyBackgroundErrors(
  form: BackgroundForm,
  fieldErrors: Record<string, string>,
): string[] {
  const unmatched: string[] = [];
  for (const [key, message] of Object.entries(fieldErrors)) {
    const control = form.get(key);
    if (control instanceof FormControl) {
      control.setErrors({ server: message });
      control.markAsTouched();
    } else {
      unmatched.push(message);
    }
  }
  return unmatched;
}
