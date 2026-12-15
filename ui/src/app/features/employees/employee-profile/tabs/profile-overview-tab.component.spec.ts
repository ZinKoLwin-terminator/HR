import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../../core/configuration/app-config';
import { Employee } from '../../../../core/models/employee.models';
import { CurrentUser, CurrentUserService } from '../../../../core/services/current-user.service';
import { MOCK_EMPLOYEES } from '../../../../mock-data/employees/employees.mock';
import { provideMockDataServices } from '../../../../mock-services/provide-mock-data-services';
import { ProfileOverviewTabComponent } from './profile-overview-tab.component';

/*
 * The "Salary payment" card. Without employees:ViewBank the API sends no masked number
 * (`bankAccountMasked: null`) and the HTTP adapter gives placeholder text: the card shows the method
 * only, and says nothing about whether an account exists. UX only; the server enforces.
 */

/** A fictional Bank employee as the API build loads them for a user without ViewBank. */
const BANK_NOT_PERMITTED: Employee = {
  ...MOCK_EMPLOYEES.find((e) => e.paymentMethod === 'Bank')!,
  bank: {
    bankName: 'Not permitted',
    branchName: '',
    accountName: 'Not permitted',
    accountNumber: '',
  },
};
const CASH_WITH_ACCOUNT = MOCK_EMPLOYEES.find(
  (e) => e.paymentMethod === 'Cash' && e.bank.accountNumber,
)!;
const BANK_NO_ACCOUNT: Employee = {
  ...MOCK_EMPLOYEES.find((e) => e.paymentMethod === 'Bank')!,
  bank: { bankName: '', branchName: '', accountName: '', accountNumber: '' },
};

async function render(permissions: string[], employee: Employee): Promise<string> {
  const user: CurrentUser = {
    id: 1,
    employeeId: null,
    displayName: 'Test User',
    email: 'test@example.test',
    jobTitle: '',
    roles: ['Tester'],
    permissions,
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: CurrentUserService, useValue: { current: signal(user) } },
    ],
  });
  const fixture = TestBed.createComponent(ProfileOverviewTabComponent);
  fixture.componentRef.setInput('employee', employee);
  fixture.detectChanges();
  await fixture.whenStable();
  const card = (fixture.nativeElement as HTMLElement).querySelector('[aria-labelledby="ov-pay"]');
  expect(card).not.toBeNull();
  return card?.textContent ?? '';
}

describe('ProfileOverviewTabComponent: salary payment', () => {
  it('without ViewBank shows the method and nothing about the account', async () => {
    const text = await render(['employees:View'], BANK_NOT_PERMITTED);
    expect(text).toContain('Bank transfer');
    expect(text).not.toContain('Not permitted');
    expect(text).not.toContain('No bank account');
    expect(text).not.toContain('Account number');
    expect(text).not.toContain('••••');
  });

  it('without ViewBank does not say that a Cash employee keeps an account on file', async () => {
    const text = await render(['employees:View'], CASH_WITH_ACCOUNT);
    expect(text).toContain('Cash');
    expect(text).not.toContain('kept on file');
    expect(text).not.toContain(CASH_WITH_ACCOUNT.bank.accountNumber.slice(-4));
  });

  it('with ViewBank says when a Bank employee has no account yet', async () => {
    const text = await render(['employees:View', 'employees:ViewBank'], BANK_NO_ACCOUNT);
    expect(text).toContain('No bank account yet');
  });
});
