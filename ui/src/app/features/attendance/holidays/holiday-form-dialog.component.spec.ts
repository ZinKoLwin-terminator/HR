import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { firstValueFrom, of, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { Holiday } from '../../../core/models/attendance.models';
import { AppError } from '../../../core/models/common.models';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { HolidayFormData, HolidayFormDialogComponent } from './holiday-form-dialog.component';
import { groupHolidays } from './holiday-utils';

/** The protected members the tests drive. */
interface FormInternals {
  form: FormGroup;
  submit(): void;
}

function setup(data: HolidayFormData) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      {
        provide: CurrentUserService,
        useValue: {
          current: signal({
            id: 1,
            employeeId: null,
            displayName: 'Test User',
            email: 'test@example.test',
            jobTitle: '',
            roles: ['Tester'],
          }),
        },
      },
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: data },
    ],
  });
  const fixture = TestBed.createComponent(HolidayFormDialogComponent);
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

describe('HolidayFormDialogComponent', () => {
  it('asks for the company only for a Company holiday, defaulting to all companies', async () => {
    const { fixture, dialog, el } = setup({ holiday: null, date: '2027-03-02' });
    await settle(fixture);
    expect(el.querySelector('#holiday-company')).toBeNull();
    expect(el.textContent).toContain('One holiday per company per date');

    dialog.form.get('type')!.setValue('Company');
    await settle(fixture);
    expect(el.querySelector('#holiday-company')).not.toBeNull();
    expect(el.querySelector('#holiday-company')?.textContent).toContain('All companies');
  });

  it('sends companyId null for a Public holiday, even after a company was chosen', async () => {
    const { fixture, dialog, close } = setup({ holiday: null, date: '2027-03-02' });
    const create = vi.spyOn(TestBed.inject(HolidayDataService), 'create');
    await settle(fixture);
    dialog.form.patchValue({ name: 'Fictional Day', type: 'Company', companyId: 2 });
    dialog.form.patchValue({ type: 'Public' });
    dialog.submit();
    await settle(fixture);
    expect(create).toHaveBeenCalledWith({
      date: '2027-03-02',
      name: 'Fictional Day',
      type: 'Public',
      companyId: null,
    });
    expect(close).toHaveBeenCalledWith({ name: 'Fictional Day' });
  });

  it('sends the chosen company for a Company holiday, null for all companies', async () => {
    const { fixture, dialog } = setup({ holiday: null, date: '2027-03-02' });
    const create = vi.spyOn(TestBed.inject(HolidayDataService), 'create');
    await settle(fixture);
    dialog.form.patchValue({ name: 'Logistics Day', type: 'Company', companyId: 2 });
    dialog.submit();
    await settle(fixture);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: 'Company', companyId: 2 }));

    TestBed.resetTestingModule();
    const second = setup({ holiday: null, date: '2027-03-03', type: 'Company' });
    const createAll = vi.spyOn(TestBed.inject(HolidayDataService), 'create');
    await settle(second.fixture);
    second.dialog.form.patchValue({ name: 'Everyone Day' });
    second.dialog.submit();
    await settle(second.fixture);
    expect(createAll).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'Company', companyId: null }),
    );
  });

  it("updates only the group's own days whose company changed", async () => {
    const days: Holiday[] = [
      { id: 50, date: '2027-03-01', name: 'Team Days', type: 'Company', companyId: 1 },
      { id: 51, date: '2027-03-02', name: 'Team Days', type: 'Company', companyId: 1 },
    ];
    const { fixture, dialog } = setup({ holiday: groupHolidays(days)[0] });
    const service = TestBed.inject(HolidayDataService);
    const update = vi.spyOn(service, 'update').mockReturnValue(of(days[0]));
    const create = vi.spyOn(service, 'create');
    const remove = vi.spyOn(service, 'delete');
    await settle(fixture);
    expect(dialog.form.get('companyId')!.value).toBe(1);
    expect(dialog.form.get('multiDay')!.value).toBe(true);
    dialog.form.patchValue({ companyId: 2 });
    dialog.submit();
    await settle(fixture);
    expect(update.mock.calls).toEqual([
      // The date goes along: the API's PUT replaces every field.
      [50, { date: '2027-03-01', name: 'Team Days', type: 'Company', companyId: 2 }],
      [51, { date: '2027-03-02', name: 'Team Days', type: 'Company', companyId: 2 }],
    ]);
    expect(create).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('shows a server companyId error on the company field', async () => {
    const { fixture, dialog, el } = setup({ holiday: null, date: '2027-03-02', type: 'Company' });
    const error: AppError = {
      code: 'Validation',
      message: 'Company #9 was not found.',
      fieldErrors: { companyId: 'Company not found.' },
    };
    vi.spyOn(TestBed.inject(HolidayDataService), 'create').mockReturnValue(throwError(() => error));
    await settle(fixture);
    dialog.form.patchValue({ name: 'Fictional Day', companyId: 2 });
    dialog.submit();
    await settle(fixture);
    expect(dialog.form.get('companyId')!.errors).toEqual({ server: 'Company not found.' });
    expect(el.textContent).toContain('Company #9 was not found.');
  });

  it('rejects clashes through the mock exactly like the server', async () => {
    setup({ holiday: null });
    const service = TestBed.inject(HolidayDataService);
    const add = (date: string, name: string, type: Holiday['type'], companyId: number | null) =>
      firstValueFrom(service.create({ date, name, type, companyId }));
    const fails = (promise: Promise<unknown>) => expect(promise).rejects;

    // A company holiday per company may share a date.
    await add('2027-05-03', 'Tech Day', 'Company', 1);
    await add('2027-05-03', 'Logistics Day', 'Company', 2);
    // The same company twice clashes.
    await fails(add('2027-05-03', 'Second', 'Company', 2)).toMatchObject({
      code: 'Validation',
      message: 'A holiday for this company already exists on 2027-05-03.',
      fieldErrors: { date: 'A holiday for this company already exists on 2027-05-03.' },
    });
    // A holiday for every company clashes with any holiday on the date, and the reverse.
    await fails(add('2027-05-03', 'Everyone', 'Company', null)).toMatchObject({
      code: 'Validation',
      fieldErrors: { date: expect.any(String) },
    });
    await fails(add('2027-05-03', 'Public', 'Public', null)).toMatchObject({ code: 'Validation' });
    await add('2027-05-04', 'Labour Rest', 'Public', null);
    await fails(add('2027-05-04', 'Tech Day', 'Company', 1)).toMatchObject({
      code: 'Validation',
      message: 'Labour Rest on 2027-05-04 already applies to every company.',
    });
    // Public must be for every company, and the company must exist.
    await fails(add('2027-05-05', 'Bad', 'Public', 1)).toMatchObject({
      code: 'Validation',
      fieldErrors: { companyId: expect.any(String) },
    });
    await fails(add('2027-05-05', 'Bad', 'Company', 999)).toMatchObject({
      code: 'Validation',
      fieldErrors: { companyId: expect.any(String) },
    });
    // Updating a record never clashes with itself.
    const own = await add('2027-05-06', 'Own', 'Company', 1);
    await expect(
      firstValueFrom(service.update(own.id, { name: 'Own renamed' })),
    ).resolves.toMatchObject({ name: 'Own renamed', companyId: 1 });
  });
});
