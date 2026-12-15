import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { CurrentUser, CurrentUserService } from '../../core/services/current-user.service';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import {
  OWN_BANK_ACCOUNT_MESSAGE,
  OWN_PAYMENT_METHOD_MESSAGE,
} from '../../core/utilities/payment-method';
import { MOCK_EMPLOYEES } from '../../mock-data/employees/employees.mock';
import { ActivityMockService } from '../activity/activity-mock.service';
import { provideMockDataServices } from '../provide-mock-data-services';

/*
 * The mock mirrors the API's own-record rules for the salary payment: on the signed-in user's own
 * record a different payment method and a changed bank account are refused. A browser simulation:
 * it checks no permission and protects nothing.
 */

/** Fictional sample employees: Bank with an account, and someone else. */
const OWN = MOCK_EMPLOYEES.find((e) => e.paymentMethod === 'Bank' && e.bank.accountNumber)!;
const OTHER = MOCK_EMPLOYEES.find((e) => e.id !== OWN.id && e.paymentMethod === 'Bank')!;

function setup(signedInEmployeeId: number | null = OWN.id) {
  const user: CurrentUser = {
    id: 1,
    employeeId: signedInEmployeeId,
    displayName: 'Sample user',
    email: 'sample.user@example.test',
    jobTitle: '',
    roles: ['HR Manager'],
  };
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: CurrentUserService, useValue: { current: signal(user) } },
    ],
  });
  return {
    employees: TestBed.inject(EmployeeDataService),
    activity: TestBed.inject(ActivityMockService),
  };
}

async function failure(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected the call to fail.');
}

describe("employee mock: salary payment on one's own record", () => {
  it("refuses a different payment method on one's own record", async () => {
    const { employees } = setup();
    const error = await failure(
      firstValueFrom(employees.update(OWN.id, { ...OWN, paymentMethod: 'Cash' })),
    );
    expect(error).toMatchObject({ code: 'Forbidden', message: OWN_PAYMENT_METHOD_MESSAGE });
    expect((await firstValueFrom(employees.getById(OWN.id))).paymentMethod).toBe('Bank');
  });

  it("refuses a changed bank account on one's own record", async () => {
    const { employees } = setup();
    const error = await failure(
      firstValueFrom(
        employees.update(OWN.id, { ...OWN, bank: { ...OWN.bank, bankName: 'Other Sample Bank' } }),
      ),
    );
    expect(error).toMatchObject({ code: 'Forbidden', message: OWN_BANK_ACCOUNT_MESSAGE });
  });

  it("accepts the unchanged method and account with other changes to one's own record", async () => {
    const { employees } = setup();
    const saved = await firstValueFrom(
      employees.update(OWN.id, {
        ...OWN,
        bank: { ...OWN.bank },
        alternatePhone: '+95 9 222 333 444',
      }),
    );
    expect(saved.alternatePhone).toBe('+95 9 222 333 444');
    expect(saved.paymentMethod).toBe(OWN.paymentMethod);
  });

  it("lets anyone else's method and account change, and records the API's activity entries", async () => {
    const { employees, activity } = setup();
    await firstValueFrom(
      employees.update(OTHER.id, {
        ...OTHER,
        paymentMethod: 'Cash',
        bank: { ...OTHER.bank, branchName: 'Sample Branch 2' },
      }),
    );
    const messages = activity.snapshot(5).map((a) => a.message);
    expect(messages).toContain(`Payment method of "${OTHER.employeeCode}" changed to Cash`);
    expect(messages).toContain(`Bank account of "${OTHER.employeeCode}" updated`);
  });

  it('owns no record for an account without a linked employee', async () => {
    const { employees } = setup(null);
    const saved = await firstValueFrom(employees.update(OWN.id, { ...OWN, paymentMethod: 'Cash' }));
    expect(saved.paymentMethod).toBe('Cash');
  });
});
