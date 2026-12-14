import { WritableSignal, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MatDialogModule } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AppError } from '../../../core/models/common.models';
import { DOCUMENT_TYPES, DocumentType } from '../../../core/models/employee-extras.models';
import { ADMIN_ROLE_NAME } from '../../../core/models/settings.models';
import { CurrentUser, CurrentUserService } from '../../../core/services/current-user.service';
import { EmployeeBackgroundDataService } from '../../../core/services/data/employee-background-data.service';
import { EmployeeDocumentDataService } from '../../../core/services/data/employee-extras-data.services';
import { UserDataService } from '../../../core/services/data/settings-data.services';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { buildBackgroundSections } from './employee-background.config';
import { BackgroundForm, buildBackgroundRow } from './employee-background.form';
import { BACKGROUND_LOAD_ERROR, EmployeeFormPageComponent } from './employee-form-page.component';
import { EmployeeFormComponent, EmployeeSaveResult } from './employee-form.component';

/*
 * How the employee form behaves when the background (family, work experience, qualifications)
 * cannot be read or saved. The mock services stand in for the API; the background contract is
 * stubbed per test to fail the way the server can.
 */

const SECTIONS = buildBackgroundSections();
const SAVED_BUT_NOT_BACKGROUND = 'The employee details were saved, but the background was not.';

async function settle(fixture: ComponentFixture<unknown>, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
  await fixture.whenStable();
}

function appError(error: AppError) {
  return throwError(() => error);
}

interface FormInternals {
  form: FormGroup;
  backgroundForm: BackgroundForm;
  pendingDocuments: WritableSignal<
    { key: number; type: DocumentType; title: string; fileName: string }[]
  >;
  submit(): void;
}

function configure() {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
    ],
  });
}

async function openForm(id?: string) {
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EmployeeFormPageComponent);
  if (id) fixture.componentRef.setInput('id', id);
  await settle(fixture);
  const debug = fixture.debugElement.query(By.directive(EmployeeFormComponent));
  const component = debug.componentInstance as EmployeeFormComponent;
  const results: EmployeeSaveResult[] = [];
  component.saved.subscribe((result) => results.push(result));
  return {
    fixture,
    internals: component as unknown as FormInternals,
    results,
    el: fixture.nativeElement as HTMLElement,
  };
}

/** The text of every alert banner above the form (the summary and the save error). */
function bannerText(el: HTMLElement): string {
  return [...el.querySelectorAll('.form-banner[role="alert"]')]
    .map((banner) => banner.textContent ?? '')
    .join(' ');
}

/** Changes the first family member, so the background is dirty and will be saved. */
function editFirstFamilyMember(internals: FormInternals): void {
  const rows = internals.backgroundForm.controls.family;
  if (rows.length === 0) {
    rows.push(buildBackgroundRow(SECTIONS[0], { name: 'Sample Relative', relationship: 'Other' }));
  }
  rows.at(0).controls['occupation'].setValue('Sample occupation');
  rows.markAsDirty();
}

describe('employee form background: edit-mode save failures', () => {
  beforeEach(configure);

  it('puts a refused row field back on its control and attaches no documents', async () => {
    const save = vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'save').mockReturnValue(
      appError({
        code: 'Validation',
        message: 'Check the family members.',
        fieldErrors: { 'family.0.name': 'Name is required.' },
      }),
    );
    const createDocument = vi.spyOn(TestBed.inject(EmployeeDocumentDataService), 'create');
    const { fixture, internals, results, el } = await openForm('3');

    editFirstFamilyMember(internals);
    internals.pendingDocuments.set([
      { key: 1, type: DOCUMENT_TYPES[0], title: 'Sample ID', fileName: 'sample-id.pdf' },
    ]);
    internals.submit();
    await settle(fixture);

    expect(save).toHaveBeenCalledTimes(1);
    const banner = bannerText(el);
    expect(banner).toContain(SAVED_BUT_NOT_BACKGROUND);
    expect(banner).toContain('Check the family members.');
    expect(internals.backgroundForm.get('family.0.name')?.errors).toEqual({
      server: 'Name is required.',
    });
    expect(el.querySelector('#sec-family fieldset')?.textContent).toContain('Name is required.');
    // The save stopped at the background: no documents, nothing emitted.
    expect(createDocument).not.toHaveBeenCalled();
    expect(results).toEqual([]);
  });

  it('shows a conflict as a form error', async () => {
    vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'save').mockReturnValue(
      appError({
        code: 'Conflict',
        message: 'Someone else changed this background. Reload the page and try again.',
      }),
    );
    const { fixture, internals, results, el } = await openForm('3');

    editFirstFamilyMember(internals);
    internals.submit();
    await settle(fixture);

    const banner = bannerText(el);
    expect(banner).toContain(SAVED_BUT_NOT_BACKGROUND);
    expect(banner).toContain('Someone else changed this background.');
    expect(results).toEqual([]);
  });
});

describe('employee form background: load failures', () => {
  beforeEach(configure);

  it('shows a notice instead of the sections when the background cannot be read', async () => {
    const api = TestBed.inject(EmployeeBackgroundDataService);
    vi.spyOn(api, 'get').mockReturnValue(
      appError({ code: 'Unknown', message: 'The server could not be reached.' }),
    );
    const save = vi.spyOn(api, 'save');
    const { fixture, internals, el } = await openForm('3');

    const notice = el.querySelector('.form-notice');
    expect(notice?.getAttribute('role')).toBe('status');
    expect(notice?.querySelector('p')?.textContent?.trim()).toBe(BACKGROUND_LOAD_ERROR);
    for (const id of ['family', 'work-experience', 'qualifications']) {
      expect(el.querySelector(`#sec-${id}`), id).toBeNull();
    }
    expect(el.querySelector('.section-nav')?.textContent).not.toContain('Family');

    // A save leaves the unseen background alone.
    internals.form.controls['phone'].setValue('+95 9 555 000 222');
    internals.form.markAsDirty();
    internals.submit();
    await settle(fixture);
    expect(save).not.toHaveBeenCalled();
  });

  it('leaves the sections out without a notice when the read is refused (403)', async () => {
    vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'get').mockReturnValue(
      appError({ code: 'Forbidden', message: 'Not permitted.' }),
    );
    const { el } = await openForm('3');

    expect(el.querySelector('.form-notice')).toBeNull();
    expect(el.textContent).not.toContain(BACKGROUND_LOAD_ERROR);
    expect(el.querySelector('#sec-family')).toBeNull();
    expect(el.querySelector('#sec-personal')).not.toBeNull(); // the rest of the form is there
  });
});

describe('employee form background: create-mode save failures', () => {
  const ADMIN: CurrentUser = {
    id: 1,
    employeeId: 2,
    displayName: 'Demo Admin',
    email: 'admin@example.test',
    jobTitle: '',
    roles: [ADMIN_ROLE_NAME],
  };

  beforeEach(configure);

  async function createWithFamilyMember() {
    const opened = await openForm();
    fillValid(opened.internals.form);
    opened.internals.backgroundForm.controls.family.push(
      buildBackgroundRow(SECTIONS[0], { name: 'Sample Parent', relationship: 'Mother' }),
    );
    return opened;
  }

  it('still saves the employee and reports the refused background in a toast', async () => {
    vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'save').mockReturnValue(
      appError({ code: 'Unknown', message: 'The server could not be reached.' }),
    );
    const toastError = vi.spyOn(TestBed.inject(UiNotificationService), 'error');
    const { fixture, internals, results } = await createWithFamilyMember();

    internals.submit();
    await settle(fixture);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      account: 'none',
      background: 'failed',
      backgroundError: 'The server could not be reached.',
    });
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith([
      '/employees',
      results[0].employee.id,
    ]);
    expect(toastError).toHaveBeenCalledTimes(1);
    const message = String(toastError.mock.calls[0][0]);
    expect(message).toContain('created, but the family, work experience and qualifications');
    expect(message).toContain('The server could not be reached.');
  });

  it('names both reasons when the background and the user account both fail', async () => {
    TestBed.overrideProvider(CurrentUserService, { useValue: { current: signal(ADMIN) } });
    vi.spyOn(TestBed.inject(EmployeeBackgroundDataService), 'save').mockReturnValue(
      appError({ code: 'Unknown', message: 'The server could not be reached.' }),
    );
    vi.spyOn(TestBed.inject(UserDataService), 'create').mockReturnValue(
      appError({ code: 'Conflict', message: 'That email already has an account.' }),
    );
    const toastError = vi.spyOn(TestBed.inject(UiNotificationService), 'error');
    const { fixture, internals, results } = await createWithFamilyMember();
    const account = internals as unknown as {
      accountForm: FormGroup;
      toggleAccount(on: boolean): void;
    };
    account.toggleAccount(true);
    await settle(fixture, 2);
    if (!account.accountForm.controls['roleId'].value) {
      account.accountForm.controls['roleId'].setValue(1);
    }

    internals.submit();
    await settle(fixture);

    expect(results[0]).toMatchObject({
      account: 'failed',
      accountError: 'That email already has an account.',
      background: 'failed',
    });
    expect(toastError).toHaveBeenCalledTimes(1);
    const message = String(toastError.mock.calls[0][0]);
    expect(message).toContain('The server could not be reached.');
    expect(message).toContain(
      'The user account was not created either: That email already has an account.',
    );
  });
});

/** Fills every required field of the add form with fictional values. */
function fillValid(form: FormGroup): void {
  form.patchValue({
    firstName: 'Nilar',
    lastName: 'Htay',
    gender: 'Female',
    dateOfBirth: '1996-04-12',
    maritalStatus: 'Single',
    nationalId: '12/KaMaYa(N)123456',
    workEmail: 'nilar.htay@apexhorizon.example',
    phone: '+95 9 123 456 789',
    addressLine1: 'No. 5, Parami Road',
    city: 'Yangon',
    emergencyName: 'Htay Win',
    emergencyRelationship: 'Father',
    emergencyPhone: '+95 9 987 654 321',
    companyId: 1,
  });
  form.patchValue({ branchId: 1 });
  form.patchValue({ departmentId: 2 });
  form.patchValue({ positionId: 6, managerId: 3 });
  form.patchValue({
    bankName: 'KBZ Bank',
    bankAccountName: 'NILAR HTAY',
    bankAccountNumber: '123456789012',
  });
}
