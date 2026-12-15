import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MatDialogModule } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { CurrentUser, CurrentUserService } from '../../../core/services/current-user.service';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import {
  CASH_BANK_HINT,
  CASH_KEEPS_ACCOUNT_HINT,
  OWN_BANK_ACCOUNT_MESSAGE,
  OWN_PAYMENT_METHOD_MESSAGE,
  PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT,
} from '../../../core/utilities/payment-method';
import { MOCK_EMPLOYEES } from '../../../mock-data/employees/employees.mock';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { EmployeeFormPageComponent } from './employee-form-page.component';
import { EmployeeFormComponent } from './employee-form.component';

/*
 * The "Salary payment" section of the employee form: the payment method decides which bank fields
 * are required, and bank fields the user cannot see or change never block the save.
 */

const BANK_KEYS = ['bankName', 'bankAccountName', 'bankAccountNumber'] as const;
/** Fictional employees of the mock data: Cash with an account on file, and Cash without one. */
const CASH_WITH_ACCOUNT = MOCK_EMPLOYEES.find((e) => e.firstName === 'Bo Bo')!;
const CASH_NO_ACCOUNT = MOCK_EMPLOYEES.find((e) => e.firstName === 'Ingyin')!;
/** A role holding every employee key, the bank account ones included. */
const ALL_EMPLOYEE_KEYS = [
  'employees:View',
  'employees:Create',
  'employees:Edit',
  'employees:ViewSensitive',
  'employees:EditSensitive',
  'employees:ViewBank',
  'employees:EditBank',
];

interface FormInternals {
  form: FormGroup;
  submit(): void;
}

async function settle(fixture: ComponentFixture<unknown>, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
  await fixture.whenStable();
}

/**
 * `permissions` left out: the mock session (no list, everything allowed). `employeeId`: the
 * signed-in user's own employee record.
 */
function configure(permissions?: string[], employeeId = 9) {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
    ],
  });
  if (permissions || employeeId !== 9) {
    const user: CurrentUser = {
      id: 9,
      employeeId,
      displayName: 'Sample HR user',
      email: 'hr.user@example.test',
      jobTitle: '',
      roles: ['HR Manager'],
      permissions,
    };
    TestBed.overrideProvider(CurrentUserService, { useValue: { current: signal(user) } });
  }
}

async function openForm(id?: number) {
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture = TestBed.createComponent(EmployeeFormPageComponent);
  if (id) fixture.componentRef.setInput('id', String(id));
  await settle(fixture);
  const component = fixture.debugElement.query(By.directive(EmployeeFormComponent))
    .componentInstance as unknown as FormInternals;
  return { fixture, internals: component, el: fixture.nativeElement as HTMLElement };
}

/** Errors of the three required-able bank fields, by key (null when valid). */
function bankErrors(form: FormGroup): Record<string, unknown> {
  return Object.fromEntries(BANK_KEYS.map((k) => [k, form.controls[k].errors]));
}

/** Fills every required non-bank field of the add form with fictional values. */
function fillValidExceptBank(form: FormGroup): void {
  form.patchValue({
    firstName: 'Sample',
    lastName: 'Cashier',
    gender: 'Female',
    dateOfBirth: '1998-02-03',
    maritalStatus: 'Single',
    nationalId: '12/KaMaYa(N)654321',
    workEmail: 'sample.cashier@apexhorizon.example',
    phone: '+95 9 111 222 333',
    addressLine1: 'No. 9, Sample Road',
    city: 'Yangon',
    emergencyName: 'Sample Contact',
    emergencyRelationship: 'Mother',
    emergencyPhone: '+95 9 444 555 666',
    companyId: 1,
  });
  form.patchValue({ branchId: 1 });
  form.patchValue({ departmentId: 2 });
  form.patchValue({ positionId: 6, managerId: 3 });
}

describe('employee form: salary payment', () => {
  describe('with every permission (mock session)', () => {
    beforeEach(() => configure());

    it('defaults a new employee to Bank and then requires the bank account', async () => {
      const { internals, el } = await openForm();
      const form = internals.form;
      expect(form.controls['paymentMethod'].value).toBe('Bank');
      expect(el.querySelector('#sec-bank h2')?.textContent).toContain('Salary payment');
      for (const [key, errors] of Object.entries(bankErrors(form))) {
        expect(errors, key).toHaveProperty('required');
      }
      expect(form.controls['bankBranchName'].errors).toBeNull();
    });

    it('lets Cash leave the bank fields empty, but all or nothing', async () => {
      const { fixture, internals, el } = await openForm();
      const form = internals.form;
      form.patchValue({ paymentMethod: 'Cash' });
      fixture.detectChanges();
      expect(bankErrors(form)).toEqual({
        bankName: null,
        bankAccountName: null,
        bankAccountNumber: null,
      });
      expect(el.querySelector('#sec-bank')?.textContent).toContain(CASH_BANK_HINT);

      // A branch alone is not an account.
      form.patchValue({ bankBranchName: 'Main Branch' });
      expect(form.controls['bankName'].errors).toBeNull();

      // One of the three asks for the other two.
      form.patchValue({ bankName: 'Sample Bank' });
      expect(form.controls['bankName'].errors).toBeNull();
      expect(form.controls['bankAccountName'].errors).toHaveProperty('required');
      expect(form.controls['bankAccountNumber'].errors).toHaveProperty('required');

      form.patchValue({ bankAccountName: 'SAMPLE CASHIER', bankAccountNumber: '123456789012' });
      expect(bankErrors(form)).toEqual({
        bankName: null,
        bankAccountName: null,
        bankAccountNumber: null,
      });

      // Back to Bank with the account cleared: required again.
      form.patchValue({ paymentMethod: 'Bank', bankName: '' });
      expect(form.controls['bankName'].errors).toHaveProperty('required');
    });

    it('creates a Cash employee without bank details', async () => {
      const { fixture, internals } = await openForm();
      fillValidExceptBank(internals.form);
      internals.form.patchValue({ paymentMethod: 'Cash' });
      expect(internals.form.valid).toBe(true);

      internals.submit();
      await settle(fixture);

      const all = await firstValueFrom(TestBed.inject(EmployeeDataService).getAll());
      const created = all.find((e) => e.workEmail === 'sample.cashier@apexhorizon.example')!;
      expect(created.paymentMethod).toBe('Cash');
      expect(created.bank).toEqual({
        bankName: '',
        branchName: '',
        accountName: '',
        accountNumber: '',
      });
    });

    it('loads a Cash employee with an account on file and keeps the account required', async () => {
      const { internals } = await openForm(CASH_WITH_ACCOUNT.id);
      const form = internals.form;
      expect(form.controls['paymentMethod'].value).toBe('Cash');
      expect(form.controls['bankName'].value).toBe(CASH_WITH_ACCOUNT.bank.bankName);
      expect(form.valid).toBe(true);

      // There is no way to remove an account: clearing it is refused, Cash or not.
      form.patchValue({ bankName: '', bankAccountName: '', bankAccountNumber: '' });
      expect(form.controls['bankName'].errors).toHaveProperty('required');
    });

    it('saves a changed method with the employee', async () => {
      const update = vi.spyOn(TestBed.inject(EmployeeDataService), 'update');
      const { fixture, internals } = await openForm(CASH_WITH_ACCOUNT.id);
      internals.form.patchValue({ paymentMethod: 'Bank' });
      internals.submit();
      await settle(fixture);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][1].paymentMethod).toBe('Bank');
      const saved = await firstValueFrom(
        TestBed.inject(EmployeeDataService).getById(CASH_WITH_ACCOUNT.id),
      );
      expect(saved.paymentMethod).toBe('Bank');
    });

    it('puts a refused payment method back on its field', async () => {
      vi.spyOn(TestBed.inject(EmployeeDataService), 'update').mockReturnValue(
        throwError(() => ({
          code: 'Validation',
          message: 'Employment details not saved. Check the highlighted fields.',
          fieldErrors: { paymentMethod: 'Choose Bank or Cash.' },
        })),
      );
      const { fixture, internals } = await openForm(CASH_WITH_ACCOUNT.id);
      internals.form.patchValue({ paymentMethod: 'Bank' });
      internals.submit();
      await settle(fixture);
      expect(internals.form.controls['paymentMethod'].errors).toEqual({
        server: 'Choose Bank or Cash.',
      });
    });
  });

  describe('when the role cannot see the bank account', () => {
    beforeEach(() =>
      configure([
        'employees:View',
        'employees:Create',
        'employees:Edit',
        'employees:ViewSensitive',
        'employees:EditSensitive',
      ]),
    );

    it('shows the method read-only when editing and saves it unchanged', async () => {
      const { fixture, internals, el } = await openForm(CASH_NO_ACCOUNT.id);
      const form = internals.form;
      const section = el.querySelector('#sec-bank');
      expect(section?.textContent).toContain('Payment method');
      expect(section?.textContent).not.toContain('Account number');
      // Changing the method needs employees:EditBank (the API refuses a different one).
      expect(form.controls['paymentMethod'].disabled).toBe(true);
      expect(section?.textContent).toContain(PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT);
      expect(form.controls['bankName'].disabled).toBe(true);
      expect(form.valid).toBe(true);

      const update = vi.spyOn(TestBed.inject(EmployeeDataService), 'update');
      internals.submit();
      await settle(fixture);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][1].paymentMethod).toBe('Cash');
    });

    it('leaves the bank fields out when adding (the account needs employees:EditBank)', async () => {
      const { internals, el } = await openForm();
      const form = internals.form;
      expect(el.querySelector('#sec-bank')?.textContent).not.toContain('Account number');
      expect(form.controls['paymentMethod'].value).toBe('Bank');
      // Creating takes any method, whoever creates.
      expect(form.controls['paymentMethod'].enabled).toBe(true);
      expect(el.querySelector('#sec-bank')?.textContent).not.toContain(
        PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT,
      );
      fillValidExceptBank(form);
      form.patchValue({ paymentMethod: 'Cash' });
      expect(form.valid).toBe(true);
    });
  });

  describe('when the role can see but not change the bank account', () => {
    beforeEach(() =>
      configure([
        'employees:View',
        'employees:Edit',
        'employees:ViewSensitive',
        'employees:EditSensitive',
        'employees:ViewBank',
      ]),
    );

    it('keeps the method and the bank fields read-only and never required', async () => {
      const { internals, el } = await openForm(CASH_NO_ACCOUNT.id);
      const form = internals.form;
      expect(el.querySelector('#sec-bank')?.textContent).toContain('Account number');
      expect(form.controls['paymentMethod'].disabled).toBe(true);
      expect(el.querySelector('#sec-bank')?.textContent).toContain(
        PAYMENT_METHOD_NEEDS_EDIT_BANK_HINT,
      );
      for (const key of BANK_KEYS) {
        expect(form.controls[key].disabled, key).toBe(true);
      }
      expect(form.valid).toBe(true);
    });
  });

  describe('with every key, on another employee', () => {
    beforeEach(() => configure(ALL_EMPLOYEE_KEYS));

    it('lets the method and the bank fields be changed', async () => {
      const { internals, el } = await openForm(CASH_WITH_ACCOUNT.id);
      const form = internals.form;
      expect(form.controls['paymentMethod'].enabled).toBe(true);
      for (const key of BANK_KEYS) {
        expect(form.controls[key].enabled, key).toBe(true);
      }
      const text = el.querySelector('#sec-bank')?.textContent ?? '';
      expect(text).not.toContain(OWN_PAYMENT_METHOD_MESSAGE);
      expect(text).not.toContain(OWN_BANK_ACCOUNT_MESSAGE);
    });
  });

  describe("on the signed-in user's own record, with every key", () => {
    beforeEach(() => configure(ALL_EMPLOYEE_KEYS, CASH_WITH_ACCOUNT.id));

    it('shows the method and the bank account read-only, and saves them unchanged', async () => {
      const { fixture, internals, el } = await openForm(CASH_WITH_ACCOUNT.id);
      const form = internals.form;
      const text = el.querySelector('#sec-bank')?.textContent ?? '';
      expect(form.controls['paymentMethod'].disabled).toBe(true);
      expect(text).toContain(OWN_PAYMENT_METHOD_MESSAGE);
      for (const key of [...BANK_KEYS, 'bankBranchName']) {
        expect(form.controls[key].disabled, key).toBe(true);
      }
      expect(text).toContain(OWN_BANK_ACCOUNT_MESSAGE);
      // The usual Cash hint makes way for the reason.
      expect(text).not.toContain(CASH_KEEPS_ACCOUNT_HINT);
      // The rest of the record can still be changed.
      expect(form.controls['lastName'].enabled).toBe(true);
      expect(form.valid).toBe(true);

      const update = vi.spyOn(TestBed.inject(EmployeeDataService), 'update');
      form.patchValue({ lastName: 'Renamed' });
      internals.submit();
      await settle(fixture);
      expect(update).toHaveBeenCalledTimes(1);
      const sent = update.mock.calls[0][1];
      expect(sent.paymentMethod).toBe(CASH_WITH_ACCOUNT.paymentMethod);
      expect(sent.bank).toEqual(CASH_WITH_ACCOUNT.bank);
      expect(sent.lastName).toBe('Renamed');
    });

    it("keeps the create form editable (a new record is never one's own)", async () => {
      const { internals } = await openForm();
      expect(internals.form.controls['paymentMethod'].enabled).toBe(true);
      expect(internals.form.controls['bankName'].enabled).toBe(true);
    });
  });

  describe("on the signed-in user's own record, in the mock session (no permission list)", () => {
    beforeEach(() => configure(undefined, CASH_WITH_ACCOUNT.id));

    it('applies only the own-record rule', async () => {
      const { internals, el } = await openForm(CASH_WITH_ACCOUNT.id);
      expect(internals.form.controls['paymentMethod'].disabled).toBe(true);
      expect(internals.form.controls['bankName'].disabled).toBe(true);
      expect(el.querySelector('#sec-bank')?.textContent).toContain(OWN_PAYMENT_METHOD_MESSAGE);
    });

    it('leaves another employee editable', async () => {
      const { internals } = await openForm(CASH_NO_ACCOUNT.id);
      expect(internals.form.controls['paymentMethod'].enabled).toBe(true);
      expect(internals.form.controls['bankName'].enabled).toBe(true);
    });
  });
});
