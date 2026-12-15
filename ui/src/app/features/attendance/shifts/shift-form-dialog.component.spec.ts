import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { ShiftDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { ShiftFormDialogComponent } from './shift-form-dialog.component';

/** The protected members the tests drive. */
interface FormInternals {
  form: FormGroup;
  submit(): void;
}

function setup() {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: { shift: null } },
    ],
  });
  const fixture = TestBed.createComponent(ShiftFormDialogComponent);
  const dialog = fixture.componentInstance as unknown as FormInternals;
  return { fixture, dialog, close, el: fixture.nativeElement as HTMLElement };
}

async function settle(fixture: ComponentFixture<unknown>) {
  for (let i = 0; i < 3; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
  }
}

describe('ShiftFormDialogComponent code', () => {
  it('shows a code typed in lower case in upper case and saves it that way', async () => {
    const { fixture, dialog, close, el } = setup();
    const create = vi.spyOn(TestBed.inject(ShiftDataService), 'create');
    await settle(fixture);

    const input = el.querySelector<HTMLInputElement>('#shift-code')!;
    input.value = 'eve-2';
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(input.value).toBe('EVE-2');
    expect(dialog.form.controls['code'].value).toBe('EVE-2');
    expect(dialog.form.controls['code'].errors).toBeNull();

    dialog.form.patchValue({ name: 'Fictional Evening' });
    dialog.submit();
    await settle(fixture);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ code: 'EVE-2' }));
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ code: 'EVE-2' }));
  });

  it('upper-cases a code set without typing before it is sent', async () => {
    const { fixture, dialog } = setup();
    const create = vi.spyOn(TestBed.inject(ShiftDataService), 'create');
    await settle(fixture);
    dialog.form.patchValue({ code: ' late ', name: 'Fictional Late' });
    expect(dialog.form.controls['code'].errors).toBeNull();
    dialog.submit();
    await settle(fixture);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ code: 'LATE' }));
  });

  it('refuses a code with a space', async () => {
    const { fixture, dialog } = setup();
    await settle(fixture);
    dialog.form.patchValue({ code: 'ev e' });
    expect(dialog.form.controls['code'].hasError('code')).toBe(true);
  });
});
