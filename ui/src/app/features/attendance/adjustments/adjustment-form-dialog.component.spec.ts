import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { Observable, of, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AttendanceAdjustment, AttendanceListItem } from '../../../core/models/attendance.models';
import { PagedResult } from '../../../core/models/common.models';
import {
  AttendanceAdjustmentDataService,
  AttendanceRecordDataService,
} from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { todayIso } from '../../../shared/utilities/date.util';
import {
  AdjustmentFormData,
  AdjustmentFormDialogComponent,
} from './adjustment-form-dialog.component';

const SHIFT = { startTime: '08:30', endTime: '17:30', graceMinutes: 10, isNightShift: false };
const page = (items: AttendanceListItem[]): PagedResult<AttendanceListItem> => ({
  items,
  total: items.length,
  pageIndex: 0,
  pageSize: 1,
});

async function render(lookup: Observable<PagedResult<AttendanceListItem>>, date = '2026-11-04') {
  const close = vi.fn();
  const data: AdjustmentFormData = {
    employees: [{ value: 5, label: 'Fictional Person' }],
    shiftOf: () => SHIFT,
    hasPending: () => false,
    initial: { employeeId: 5, date },
  };
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      { provide: MAT_DIALOG_DATA, useValue: data },
      { provide: MatDialogRef, useValue: { close } },
    ],
  });
  vi.spyOn(TestBed.inject(AttendanceRecordDataService), 'query').mockReturnValue(lookup);
  const create = vi
    .spyOn(TestBed.inject(AttendanceAdjustmentDataService), 'create')
    .mockImplementation((model) => of({ ...model, id: 77 } as AttendanceAdjustment));
  const fixture = TestBed.createComponent(AdjustmentFormDialogComponent);
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 10));
      fixture.detectChanges();
    }
  };
  await settle();
  const { form } = fixture.componentInstance as unknown as { form: FormGroup };
  const el = fixture.nativeElement as HTMLElement;
  return { el, form, create, close, settle };
}

const submit = (el: HTMLElement) =>
  el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
const button = (el: HTMLElement, text: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;
const effects = (el: HTMLElement) =>
  Array.from(el.querySelectorAll('.effect-box .effect')).map((e) => e.textContent?.trim());

describe('AdjustmentFormDialogComponent: a day without a record', () => {
  it('explains that approval creates the record and leaves the times to the user', async () => {
    const { el, form } = await render(of(page([])));
    const recorded = el.querySelector('.recorded')!;
    expect(recorded.getAttribute('data-state')).toBe('none');
    expect(recorded.textContent).toContain('No record: one is created on approval');
    expect(el.querySelector('.hint')?.textContent).toContain('Enter the times worked');
    expect(form.value.requestedCheckIn).toBe('');
    expect(form.value.requestedCheckOut).toBe('');
    expect(el.querySelector('.shift-hint')?.textContent).toContain('Shift 08:30 – 17:30');
    expect(el.querySelector('.banner')).toBeNull();
  });

  it('fills the shift times on request, and then shows only the new-record effect', async () => {
    const { el, form, settle } = await render(of(page([])));
    button(el, 'Use shift times').click();
    await settle();
    expect(form.value.requestedCheckIn).toBe('08:30');
    expect(form.value.requestedCheckOut).toBe('17:30');
    expect(form.get('requestedCheckIn')?.dirty).toBe(true);
    expect(form.get('requestedCheckOut')?.dirty).toBe(true);
    expect(effects(el)).toEqual(['Creates the attendance record']);
    form.patchValue({ day: 'half' });
    await settle();
    expect(effects(el)).toEqual(['Creates the attendance record', 'Half day']);
  });

  it('says both times are needed for a past day before sending anything', async () => {
    const { el, form, create, settle } = await render(of(page([])));
    expect(el.querySelector('label[for="adj-out"] .req')).not.toBeNull();
    form.patchValue({ requestedCheckIn: '09:00', reason: 'Forgot to check in' });
    await settle();
    expect(el.querySelector('#adj-out-hint')).toBeNull();
    submit(el);
    await settle();
    expect(el.querySelector('.banner')?.textContent).toContain(
      'A day without an attendance record needs both a check-in and a check-out time.',
    );
    expect(form.get('requestedCheckOut')?.errors).toEqual({ required: true });
    expect(create).not.toHaveBeenCalled();
  });

  it('lets today leave the check-out to the punch', async () => {
    const { el, form, create, close, settle } = await render(of(page([])), todayIso());
    expect(el.querySelector('label[for="adj-out"] .req')).toBeNull();
    form.patchValue({ requestedCheckIn: '09:00', reason: 'Forgot to check in' });
    await settle();
    expect(el.querySelector('#adj-out-hint')?.textContent).toContain(
      'your check-out punch completes the day once this request is approved',
    );
    expect(effects(el)).toEqual(['Creates the attendance record']);
    submit(el);
    await settle();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ requestedCheckIn: '09:00', requestedCheckOut: null }),
    );
    expect(close).toHaveBeenCalled();
  });

  it('still needs the check-in today', async () => {
    const { el, form, create, settle } = await render(of(page([])), todayIso());
    form.patchValue({ reason: 'Forgot to check in' });
    await settle();
    submit(el);
    await settle();
    expect(el.querySelector('.banner')?.textContent).toContain(
      'Today has no attendance record yet: enter the check-in time.',
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('sends both times', async () => {
    const { el, form, create, close, settle } = await render(of(page([])));
    form.patchValue({
      requestedCheckIn: '08:45',
      requestedCheckOut: '17:40',
      reason: 'Forgot to check in',
    });
    await settle();
    submit(el);
    await settle();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        employeeId: 5,
        date: '2026-11-04',
        requestedCheckIn: '08:45',
        requestedCheckOut: '17:40',
        requestedStatus: null,
      }),
    );
    expect(close).toHaveBeenCalled();
  });

  it('only warns about a check-out before the check-in, and lets the server decide', async () => {
    const { el, form, create, settle } = await render(of(page([])));
    form.patchValue({
      requestedCheckIn: '22:00',
      requestedCheckOut: '06:00',
      reason: 'Night work',
    });
    await settle();
    const box = el.querySelector('.effect-box')!;
    expect(box.getAttribute('data-state')).toBe('order-warn');
    expect(box.textContent).toContain('checked against the shift of this date');
    submit(el);
    await settle();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ requestedCheckIn: '22:00', requestedCheckOut: '06:00' }),
    );
  });

  it('shows the server refusal on the fields', async () => {
    const { el, form, create, settle } = await render(of(page([])));
    create.mockReturnValue(
      throwError(() => ({
        code: 'Validation',
        message: 'The employee is on approved leave on this date.',
        fieldErrors: { date: 'This date is approved leave.' },
      })),
    );
    form.patchValue({
      requestedCheckIn: '08:30',
      requestedCheckOut: '17:30',
      reason: 'Forgot to check in',
    });
    await settle();
    submit(el);
    await settle();
    expect(el.querySelector('.banner')?.textContent).toContain(
      'The employee is on approved leave on this date.',
    );
    expect(form.get('date')?.errors).toEqual({ server: 'This date is approved leave.' });
  });

  it('still waits for the record when the lookup failed', async () => {
    const { el, form, settle } = await render(throwError(() => new Error('offline')));
    expect(el.querySelector('.recorded')?.textContent).toContain('Could not be looked up');
    expect(el.querySelector('.shift-hint')).toBeNull();
    expect(form.value.requestedCheckIn).toBe('');
    form.patchValue({ requestedCheckIn: '09:00', requestedCheckOut: '18:00' });
    await settle();
    expect(el.querySelector('.effect-box')?.textContent).toContain(
      'The effect shows once the attendance record is found',
    );
  });

  it('starts from the recorded times when there is a record, and blocks a wrong order', async () => {
    const record = {
      id: 1,
      checkIn: '09:40',
      checkOut: null,
      status: 'Late',
    } as AttendanceListItem;
    const { el, form, create, settle } = await render(of(page([record])));
    expect(form.value.requestedCheckIn).toBe('09:40');
    expect(form.value.requestedCheckOut).toBe('');
    expect(el.querySelector('.recorded')?.textContent).toContain('09:40');
    expect(el.querySelector('.shift-hint')).toBeNull();
    form.patchValue({ requestedCheckOut: '08:00', reason: 'Wrong' });
    await settle();
    expect(el.querySelector('.effect-box')?.getAttribute('data-state')).toBe('order');
    submit(el);
    await settle();
    expect(create).not.toHaveBeenCalled();
  });

  it('corrects only the check-in of a record that has no check-out', async () => {
    const record = {
      id: 1,
      checkIn: '09:40',
      checkOut: null,
      status: 'Late',
    } as AttendanceListItem;
    const { el, form, create, settle } = await render(of(page([record])));
    expect(el.querySelector('label[for="adj-out"] .req')).toBeNull();
    form.patchValue({ requestedCheckIn: '08:35', reason: 'Forgot to check in' });
    await settle();
    expect(effects(el)).toContain('Removes late mark');
    submit(el);
    await settle();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ requestedCheckIn: '08:35', requestedCheckOut: null }),
    );
  });
});
