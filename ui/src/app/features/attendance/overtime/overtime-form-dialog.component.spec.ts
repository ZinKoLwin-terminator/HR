import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { FormGroup } from '@angular/forms';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { OvertimeFormData, OvertimeFormDialogComponent } from './overtime-form-dialog.component';
import { DEFAULT_OVERTIME_LIMITS } from './overtime-utils';

async function render(
  limits: ReturnType<OvertimeDataService['limits']>,
  extra: Partial<OvertimeFormData> = {},
) {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideMockDataServices(),
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      {
        provide: MAT_DIALOG_DATA,
        useValue: {
          employees: [{ value: 5, label: 'Fictional Person' }],
          shiftOf: () => null,
          ...extra,
        },
      },
      { provide: MatDialogRef, useValue: { close: vi.fn() } },
    ],
  });
  const spy = vi.spyOn(TestBed.inject(OvertimeDataService), 'limits').mockReturnValue(limits);
  const fixture = TestBed.createComponent(OvertimeFormDialogComponent);
  fixture.detectChanges();
  await new Promise((resolve) => setTimeout(resolve, 150));
  fixture.detectChanges();
  const { form } = fixture.componentInstance as unknown as { form: FormGroup };
  const times = async (startTime: string, endTime: string) => {
    form.patchValue({ startTime, endTime });
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { el: fixture.nativeElement as HTMLElement, form, times, spy };
}

describe('OvertimeFormDialogComponent with recorded overtime', () => {
  it('is filled in, and needs only a reason', async () => {
    const { el, form } = await render(
      of({ ...DEFAULT_OVERTIME_LIMITS, minMinutes: 15, maxMinutes: 720, isEligible: true }),
      {
        suggested: {
          employeeId: 5,
          date: '2026-11-24',
          startTime: '17:00',
          endTime: '21:00',
          minutes: 240,
        },
      },
    );
    expect(el.querySelector('h2')?.textContent).toContain('Request overtime?');
    expect(el.textContent).toContain('Not now');
    expect(form.value).toMatchObject({
      employeeId: 5,
      date: '2026-11-24',
      startTime: '17:00',
      endTime: '21:00',
    });
    expect(form.valid).toBe(false);
    form.patchValue({ reason: 'Month-end processing' });
    expect(form.valid).toBe(true);
  });
});

describe('OvertimeFormDialogComponent limits', () => {
  it('asks for the limits of the employee and the date and enforces them', async () => {
    const { el, form, times, spy } = await render(
      of({ ...DEFAULT_OVERTIME_LIMITS, minMinutes: 30, maxMinutes: 240, isEligible: true }),
    );
    expect(spy).toHaveBeenCalledWith(5, form.value.date);
    await times('18:00', '18:20');
    expect(form.get('endTime')?.errors).toEqual({
      rule: 'Duration must be between 30 and 240 minutes.',
    });
    expect(el.querySelector('.total')?.textContent).toContain('between 30 and 240 minutes');
    await times('18:00', '18:30');
    expect(form.get('endTime')?.errors).toBeNull();
    expect(el.querySelector('.not-paid')).toBeNull();
  });

  it('says when the employee is not paid overtime, without blocking', async () => {
    const { el, form, times } = await render(
      of({ ...DEFAULT_OVERTIME_LIMITS, minMinutes: 15, maxMinutes: 720, isEligible: false }),
    );
    expect(el.querySelector('.not-paid')?.textContent).toContain('will not be paid');
    await times('18:00', '18:05');
    expect(form.get('endTime')?.errors).toEqual({
      rule: 'Duration must be between 15 minutes and 12 hours.',
    });
    await times('18:00', '19:00');
    expect(form.get('endTime')?.errors).toBeNull();
  });

  it('falls back to 15 minutes to 12 hours when the limits cannot be read', async () => {
    const { form, times } = await render(throwError(() => ({ code: 'Forbidden', message: 'x' })));
    await times('18:00', '06:30');
    expect(form.get('endTime')?.errors).toEqual({
      rule: 'Duration must be between 15 minutes and 12 hours.',
    });
    await times('18:00', '06:00');
    expect(form.get('endTime')?.errors).toBeNull();
  });
});
