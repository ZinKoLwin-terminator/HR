import { FieldConfig } from '../components/crud/crud.models';
import {
  buildFormGroup,
  isFieldRequired,
  normalizeValues,
  wireAdaptiveFields,
} from './form-builder';

const FIELDS: FieldConfig[] = [
  { key: 'code', label: 'Code', type: 'text', required: true, pattern: 'code' },
  { key: 'name', label: 'Name', type: 'text', required: true },
];

describe('form-builder code fields', () => {
  it('accepts a lower-case code and saves it in upper case', () => {
    const form = buildFormGroup(FIELDS, { code: 'fin', name: ' Finance ' });
    expect(form.controls['code'].valid).toBe(true);
    expect(normalizeValues(FIELDS, form.getRawValue())).toEqual({
      code: 'FIN',
      name: 'Finance',
    });
  });

  it('still refuses a code with a space or a leading dash', () => {
    for (const code of ['fi n', '-fin', 'fin_']) {
      const form = buildFormGroup(FIELDS, { code, name: 'X' });
      expect(form.controls['code'].hasError('code')).toBe(true);
    }
  });
});

describe('form-builder requiredWhen', () => {
  const fields: FieldConfig[] = [
    { key: 'method', label: 'Method', type: 'select', required: true },
    {
      key: 'account',
      label: 'Account',
      type: 'text',
      requiredWhen: (v) => v['method'] === 'Bank',
    },
  ];

  it('requires the field only while the condition holds, re-checked on every change', () => {
    const form = buildFormGroup(fields, { method: 'Bank' });
    wireAdaptiveFields(fields, form, new Set());
    expect(form.controls['account'].errors).toEqual({ required: true });
    form.patchValue({ method: 'Cash' });
    expect(form.controls['account'].errors).toBeNull();
    expect(form.valid).toBe(true);
    form.patchValue({ method: 'Bank' });
    expect(form.valid).toBe(false);
    form.patchValue({ account: '123' });
    expect(form.valid).toBe(true);
  });

  it('never blocks the form through a disabled control', () => {
    const form = buildFormGroup(fields, { method: 'Bank' }, { disabledKeys: new Set(['account']) });
    wireAdaptiveFields(fields, form, new Set(['account']));
    expect(form.valid).toBe(true);
  });

  it('tells the label whether to show * or (optional)', () => {
    expect(isFieldRequired(fields[0], null)).toBe(true);
    expect(isFieldRequired(fields[1], { method: 'Bank' })).toBe(true);
    expect(isFieldRequired(fields[1], { method: 'Cash' })).toBe(false);
    expect(isFieldRequired(fields[1], null)).toBe(false);
  });
});
