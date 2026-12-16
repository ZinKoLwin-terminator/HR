import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AdjustmentBulkResult } from '../../../core/models/attendance.models';
import { AttendanceAdjustmentDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import {
  AdjustmentBulkData,
  AdjustmentBulkDialogComponent,
  BulkEmployee,
} from './adjustment-bulk-dialog.component';

const EMPLOYEES: BulkEmployee[] = [
  { id: 11, employeeCode: 'T011', name: 'Aye Fictional', departmentId: 1, branchId: 1 },
  { id: 12, employeeCode: 'T012', name: 'Bo Sample', departmentId: 2, branchId: 1 },
  { id: 13, employeeCode: 'T013', name: 'Chit Demo', departmentId: 2, branchId: 2 },
];

const RESULT: AdjustmentBulkResult = {
  date: '2026-11-04',
  created: 1,
  skipped: 1,
  employees: [
    { employeeId: 12, outcome: 'Created', adjustmentId: 90, message: null },
    {
      employeeId: 13,
      outcome: 'Skipped',
      adjustmentId: null,
      message: 'Already has a check-in and a check-out on this date.',
    },
  ],
};

async function render() {
  const close = vi.fn();
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      { provide: MAT_DIALOG_DATA, useValue: { employees: EMPLOYEES } satisfies AdjustmentBulkData },
      { provide: MatDialogRef, useValue: { close } },
    ],
  });
  const createMany = vi
    .spyOn(TestBed.inject(AttendanceAdjustmentDataService), 'createMany')
    .mockReturnValue(of(RESULT));
  const fixture = TestBed.createComponent(AdjustmentBulkDialogComponent);
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 10));
      fixture.detectChanges();
    }
  };
  await settle();
  const el = fixture.nativeElement as HTMLElement;
  const { form } = fixture.componentInstance as unknown as { form: FormGroup };
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;
  const names = () =>
    Array.from(el.querySelectorAll('.pick-list .pick__name')).map((n) => n.textContent?.trim());
  const search = async (term: string) => {
    const input = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = term;
    input.dispatchEvent(new Event('input'));
    await settle();
  };
  return { el, form, close, createMany, settle, button, names, search };
}

describe('AdjustmentBulkDialogComponent', () => {
  it('picks employees by search, with select all shown and clear', async () => {
    const { el, button, names, search, settle } = await render();
    expect(names()).toEqual(['Aye Fictional', 'Bo Sample', 'Chit Demo']);
    expect(el.textContent).toContain(
      'Employees who already have both times on this date are skipped; only missing times are filled (without a check-out, employees who already checked in are skipped too). Requests are created as Pending.',
    );
    await search('t01');
    expect(names()).toHaveLength(3);
    await search('chit');
    expect(names()).toEqual(['Chit Demo']);
    button('Select all shown').click();
    await settle();
    expect(el.querySelector('.count')?.textContent).toContain('1 selected');
    await search('');
    button('Select all shown').click();
    await settle();
    expect(el.querySelector('.count')?.textContent).toContain('3 selected');
    button('Clear').click();
    await settle();
    expect(el.querySelector('.count')?.textContent).toContain('0 selected');
  });

  it('asks for employees and the required fields', async () => {
    const { el, button, createMany, settle } = await render();
    button('Create requests').click();
    await settle();
    expect(el.textContent).toContain('Choose at least one employee.');
    expect(el.textContent).toContain('Check-in is required.');
    expect(el.textContent).toContain('Reason is required.');
    expect(createMany).not.toHaveBeenCalled();
  });

  it('submits the request and shows the outcome, then closes with it', async () => {
    const { el, form, close, createMany, button, settle } = await render();
    const boxes = el.querySelectorAll<HTMLInputElement>('.pick-list input[type="checkbox"]');
    boxes[1].click();
    boxes[2].click();
    form.patchValue({
      date: '2026-11-04',
      requestedCheckIn: '09:00',
      requestedCheckOut: '13:00',
      day: 'half',
    });
    button('Device was offline').click();
    await settle();
    button('Create for 2 employees').click();
    await settle();
    expect(createMany).toHaveBeenCalledWith({
      employeeIds: [12, 13],
      date: '2026-11-04',
      requestedCheckIn: '09:00',
      requestedCheckOut: '13:00',
      requestedStatus: 'Half Day',
      reason: 'Device was offline',
    });
    expect(el.querySelector('.outcome')?.textContent).toContain('1 request created');
    expect(el.querySelector('.outcome')?.textContent).toContain('1 skipped');
    const skipped = el.querySelector('.skipped')!;
    expect(skipped.textContent).toContain('Chit Demo');
    expect(skipped.textContent).toContain('Already has a check-in and a check-out on this date.');
    expect(el.querySelector('form')).toBeNull();
    button('Done').click();
    expect(close).toHaveBeenCalledWith(RESULT);
  });

  it('needs the check-out for a past date only', async () => {
    const { el, form, createMany, button, settle } = await render();
    button('Select all shown').click();
    form.patchValue({ date: '2026-11-04', requestedCheckIn: '09:00', reason: 'Offline' });
    await settle();
    expect(el.querySelector('#bulk-out-hint')).toBeNull();
    button('Create for 3 employees').click();
    await settle();
    expect(el.textContent).toContain('Check-out is required.');
    expect(createMany).not.toHaveBeenCalled();
  });

  it('leaves the check-out out for today, with a hint', async () => {
    const { el, form, createMany, button, settle } = await render();
    button('Select all shown').click();
    form.patchValue({ requestedCheckIn: '09:00', reason: 'Offline' });
    await settle();
    expect(el.querySelector('#bulk-out-hint')?.textContent).toContain('Still at work?');
    button('Create for 3 employees').click();
    await settle();
    expect(createMany).toHaveBeenCalledWith(
      expect.objectContaining({ requestedCheckIn: '09:00', requestedCheckOut: null }),
    );
  });

  it('maps server field errors onto the form', async () => {
    const { el, form, createMany, button, settle } = await render();
    createMany.mockReturnValue(
      throwError(() => ({
        code: 'Validation',
        message: 'One or more validation errors occurred.',
        fieldErrors: {
          employeeIds: '1 of the selected employees was not found.',
          requestedCheckOut: 'Must be different from the check-in time.',
        },
      })),
    );
    button('Select all shown').click();
    form.patchValue({ requestedCheckIn: '09:00', requestedCheckOut: '09:00', reason: 'Offline' });
    await settle();
    button('Create for 3 employees').click();
    await settle();
    expect(el.querySelector('.banner')?.textContent).toContain(
      'One or more validation errors occurred.',
    );
    expect(el.textContent).toContain('1 of the selected employees was not found.');
    expect(form.get('requestedCheckOut')?.errors).toEqual({
      server: 'Must be different from the check-in time.',
    });
    expect(el.querySelector('.outcome')).toBeNull();
  });

  it('closes with nothing when cancelled before saving', async () => {
    const { close, button } = await render();
    button('Cancel').click();
    expect(close).toHaveBeenCalledWith(undefined);
  });
});
