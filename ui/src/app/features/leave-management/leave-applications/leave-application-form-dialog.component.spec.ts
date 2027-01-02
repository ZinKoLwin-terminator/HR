import { LeaveApplication } from '../../../core/models/leave.models';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { MOCK_EMPLOYEES } from '../../../mock-data/employees/employees.mock';
import { MOCK_LEAVE_TYPES } from '../../../mock-data/leave/leave-types.mock';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { MOCK_HOLIDAYS } from '../../../mock-data/attendance/holidays.mock';
import { addDays, dayOfWeek, todayIso } from '../../../shared/utilities/date.util';
import {
  LeaveApplicationFormData,
  LeaveApplicationFormDialogComponent,
} from './leave-application-form-dialog.component';

const HOLIDAYS = new Set(MOCK_HOLIDAYS.map((h) => h.date));

/** Whether a holiday falls within the five days from `date` (the tests use up to a Monday–Friday range). */
const holidayWeek = (date: string) =>
  [0, 1, 2, 3, 4].some((offset) => HOLIDAYS.has(addDays(date, offset)));

/**
 * The next date on or after `from` that falls on `weekday` (0 = Sunday). A working day is moved past
 * holiday weeks, so the result does not depend on today's date (e.g. a Monday that is a holiday).
 */
function next(weekday: number, from = addDays(todayIso(), 30)): string {
  let date = from;
  while (dayOfWeek(date) !== weekday || (weekday >= 1 && weekday <= 5 && holidayWeek(date))) {
    date = addDays(date, 1);
  }
  return date;
}

describe('apply for leave form', () => {
  const man = MOCK_EMPLOYEES.find((e) => e.gender === 'Male' && e.employmentStatus === 'Active')!;
  let fixture: ComponentFixture<LeaveApplicationFormDialogComponent>;
  let el: HTMLElement;
  const close = vi.fn();

  async function settle() {
    for (let i = 0; i < 6; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 10));
      fixture.detectChanges();
    }
  }

  const set = (id: string, value: string) => {
    const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };
  const typeCard = (name: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('button.type')].find((b) =>
      b.textContent?.includes(name),
    )!;
  const button = (label: string) =>
    [...el.querySelectorAll<HTMLButtonElement>('mat-dialog-actions button')].find((b) =>
      b.textContent?.includes(label),
    )!;
  const errors = () => [...el.querySelectorAll('.error')].map((e) => e.textContent?.trim());

  beforeEach(async () => {
    close.mockReset();
    const data: LeaveApplicationFormData = {
      application: null,
      employees: MOCK_EMPLOYEES,
      types: MOCK_LEAVE_TYPES,
      holidays: [],
      weekendDays: [0, 6],
      ownEmployeeId: man.id,
    };
    TestBed.configureTestingModule({
      imports: [LeaveApplicationFormDialogComponent],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    fixture = TestBed.createComponent(LeaveApplicationFormDialogComponent);
    el = fixture.nativeElement;
    await settle();
  });

  it('offers leave types as cards with days left, and blocks types the employee cannot take', () => {
    expect(typeCard('Annual leave').textContent).toMatch(/\d+(\.5)? days? left/);
    expect(typeCard('Medical leave').textContent).toContain('document');
    expect(typeCard('Maternity leave').disabled).toBe(true);
    expect(typeCard('Maternity leave').textContent).toContain('Not available');
  });

  it('counts working days as the dates change and enables half days for one date only', async () => {
    typeCard('Annual leave').click();
    const monday = next(1);
    set('la-start', monday);
    set('la-end', addDays(monday, 6)); // Monday to Sunday
    await settle();
    expect(el.querySelectorAll('app-leave-day-cells li')).toHaveLength(7);
    expect(el.querySelectorAll('app-leave-day-cells li.cell--off')).toHaveLength(2);
    // Only a holiday has a tooltip (its name), never the text 'null'
    expect(el.querySelector('app-leave-day-cells li[title="null"]')).toBeNull();
    expect(el.querySelector('.summary')?.textContent).toContain('5');
    expect(el.querySelector('.summary')?.textContent).toContain('weekends and holidays excluded');

    const part = (label: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button.segment')].find(
        (b) => b.textContent?.trim() === label,
      )!;
    expect(part('Morning').disabled).toBe(true);
    expect(part('Afternoon').disabled).toBe(true);
    set('la-end', monday);
    expect(part('Afternoon').disabled).toBe(false);
    part('Afternoon').click();
    fixture.detectChanges();
    expect(el.querySelector('.summary strong')?.textContent).toBe('0.5');
    expect(el.querySelector('app-leave-day-cells li')?.textContent).toContain('afternoon');
  });

  it('saves a draft with only the employee and leave type, but submits only with dates and a reason', async () => {
    typeCard('Annual leave').click();
    button('Submit request').click();
    await settle();
    expect(errors().join()).toContain('Choose the dates before submitting.');
    expect(errors().join()).toContain('Give a reason before submitting.');
    expect(close).not.toHaveBeenCalled();

    button('Save as draft').click();
    await settle();
    const result = close.mock.calls[0][0] as { application: LeaveApplication; submitted: boolean };
    expect(result.submitted).toBe(false);
    expect(result.application).toMatchObject({
      status: 'Draft',
      startDate: null,
      endDate: null,
      reason: null,
      days: 0,
    });
  });

  it('keeps the half of a half day', async () => {
    typeCard('Annual leave').click();
    const monday = next(1);
    set('la-start', monday);
    set('la-end', monday);
    set('la-reason', 'Dentist.');
    [...el.querySelectorAll<HTMLButtonElement>('button.segment')]
      .find((b) => b.textContent?.trim() === 'Morning')!
      .click();
    button('Save as draft').click();
    await settle();
    const result = close.mock.calls[0][0] as { application: LeaveApplication };
    expect(result.application).toMatchObject({
      halfDay: true,
      halfDayPeriod: 'Morning',
      days: 0.5,
    });
  });

  it('refuses a weekend-only range, too many days and a missing document', async () => {
    set('la-reason', 'Feeling unwell.');
    typeCard('Casual leave').click();
    const saturday = next(6);
    set('la-start', saturday);
    set('la-end', addDays(saturday, 1));
    await settle();
    expect(errors().join()).toContain('weekend or holiday');

    // Casual leave: at most 3 days at a time
    const monday = next(1);
    set('la-start', monday);
    set('la-end', addDays(monday, 4));
    await settle();
    expect(errors().join()).toContain('limited to 3 days');

    // Medical leave needs a document before it can be submitted, not to save a draft
    typeCard('Medical leave').click();
    set('la-end', monday);
    await settle();
    button('Submit request').click();
    await settle();
    expect(errors().join()).toContain('needs a supporting document');
    expect(close).not.toHaveBeenCalled();

    button('Save as draft').click();
    await settle();
    expect(close).toHaveBeenCalledWith(
      expect.objectContaining({ submitted: false, application: expect.anything() }),
    );
  });
});
