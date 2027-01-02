import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { LeaveType } from '../../../core/models/leave.models';
import { LeaveTypeDataService } from '../../../core/services/data/leave-data.services';
import { LeaveTypeFormDialogComponent } from './leave-type-form-dialog.component';

const TYPE: LeaveType = {
  id: 1,
  code: 'AL',
  name: 'Annual leave',
  description: '',
  defaultDaysPerYear: 15,
  isPaid: true,
  requiresDocument: false,
  maxConsecutiveDays: 10,
  carryForward: false,
  maxCarryForwardDays: 0,
  color: '#3f6fd8',
  eligibleGender: null,
  status: 'Active',
};

function open(applyCutoffMinutes: number | null) {
  const update = vi.fn((_id: number, value: LeaveType) => of(value));
  TestBed.configureTestingModule({
    imports: [LeaveTypeFormDialogComponent],
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: { type: { ...TYPE, applyCutoffMinutes } } },
      { provide: MatDialogRef, useValue: { close: vi.fn() } },
      { provide: LeaveTypeDataService, useValue: { update } },
    ],
  });
  const fixture = TestBed.createComponent(LeaveTypeFormDialogComponent);
  fixture.detectChanges();
  const component = fixture.componentInstance;
  const saved = () => {
    component['submit']();
    return update.mock.calls[0]?.[1].applyCutoffMinutes;
  };
  return { fixture, form: component['form'], saved };
}

describe('LeaveTypeFormDialogComponent: apply cutoff', () => {
  it.each([null, 0, -60, 120, 50, 10080])('keeps %s when nothing changes', (minutes) => {
    expect(open(minutes).saved()).toBe(minutes);
  });

  it('asks for hours only before or after the shift start, and saves minutes', () => {
    const { fixture, form, saved } = open(null);
    const hours = () => (fixture.nativeElement as HTMLElement).querySelector('#lt-cutoff-hours');
    expect(hours()).toBeNull();
    form.controls.cutoffMode.setValue('before');
    fixture.detectChanges();
    expect(hours()).not.toBeNull();
    form.controls.cutoffHours.setValue(1.5);
    expect(saved()).toBe(-90);
  });

  it('does not save without the hours', () => {
    const { form, saved } = open(120);
    form.controls.cutoffHours.setValue(null);
    expect(saved()).toBeUndefined();
    expect(form.controls.cutoffHours.hasError('required')).toBe(true);
  });
});
