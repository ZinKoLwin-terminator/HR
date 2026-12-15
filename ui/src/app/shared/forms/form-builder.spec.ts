import { FieldConfig } from '../components/crud/crud.models';
import { buildFormGroup, normalizeValues } from './form-builder';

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
