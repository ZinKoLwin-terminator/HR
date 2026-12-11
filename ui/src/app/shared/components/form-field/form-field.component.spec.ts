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
