import { TestBed } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { FieldConfig } from '../crud/crud.models';
import { FormFieldComponent } from './form-field.component';

describe('FormFieldComponent', () => {
  it('shows the hint that hintFor gives for the current form values', async () => {
    const form = new FormGroup({ mode: new FormControl('Off'), note: new FormControl('') });
    const field: FieldConfig = {
      key: 'note',
      label: 'Note',
      type: 'text',
      hint: 'Fixed hint',
      hintFor: (values) => (values['mode'] === 'On' ? 'Mode is on' : undefined),
    };
    const fixture = TestBed.createComponent(FormFieldComponent);
    fixture.componentRef.setInput('field', field);
    fixture.componentRef.setInput('control', form.controls.note);
    const text = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).textContent ?? '';
    };

    expect(await text()).toContain('Fixed hint');
    form.controls.mode.setValue('On');
    expect(await text()).toContain('Mode is on');
    expect(await text()).not.toContain('Fixed hint');
  });
});

describe('FormFieldComponent code fields', () => {
  function render(field: FieldConfig, control: FormControl) {
    const fixture = TestBed.createComponent(FormFieldComponent);
    fixture.componentRef.setInput('field', field);
    fixture.componentRef.setInput('control', control);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input')!;
    const type = (value: string, caret = value.length) => {
      input.value = value;
      input.setSelectionRange(caret, caret);
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { input, type };
  }

  it('shows and keeps a typed code in upper case, with the caret where it was', () => {
    const control = new FormControl('');
    const { input, type } = render(
      { key: 'code', label: 'Code', type: 'text', pattern: 'code' },
      control,
    );

    type('fin');
    expect(input.value).toBe('FIN');
    expect(control.value).toBe('FIN');
    expect(control.valid).toBe(true);

    type('FINance', 3);
    expect(input.value).toBe('FINANCE');
    expect(input.selectionStart).toBe(3);
    expect(control.value).toBe('FINANCE');
  });

  it('leaves other text fields as typed', () => {
    const control = new FormControl('');
    const { input, type } = render({ key: 'name', label: 'Name', type: 'text' }, control);
    type('Finance');
    expect(input.value).toBe('Finance');
    expect(control.value).toBe('Finance');
  });
});
