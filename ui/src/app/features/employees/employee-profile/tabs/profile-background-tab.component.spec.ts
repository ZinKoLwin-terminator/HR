import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { AppError } from '../../../../core/models/common.models';
import { EmployeeBackground } from '../../../../core/models/employee-background.models';
import { CurrentUserService } from '../../../../core/services/current-user.service';
import { EmployeeBackgroundDataService } from '../../../../core/services/data/employee-background-data.service';
import { PermissionService } from '../../../../core/services/permission.service';
import { OrgLookups } from '../../../organization/organization-lookups';
import { ProfileBackgroundTabComponent } from './profile-background-tab.component';

const BACKGROUND: EmployeeBackground = {
  employeeId: 7,
  family: [
    {
      id: 1,
      name: 'Sample Spouse',
      relationship: 'Spouse',
      dateOfBirth: '1990-05-01',
      occupation: '',
      phone: '',
      isDependent: true,
    },
  ],
  workExperience: [
    {
      id: 2,
      companyName: 'Older Example Co.',
      jobTitle: 'Clerk',
      startDate: '2010-01-01',
      endDate: '2012-01-01',
      responsibilities: '',
      reasonForLeaving: '',
    },
    {
      id: 3,
      companyName: 'Newer Example Co.',
      jobTitle: 'Officer',
      startDate: '2013-01-01',
      endDate: null,
      responsibilities: 'Sample duties',
      reasonForLeaving: '',
    },
  ],
  qualifications: [],
  checkInPermissions: [],
  version: 'v1',
};

/** Only the branches are read (to name the place of a check-in permission). */
const ORG = { branches: [{ id: 3, name: 'Mandalay Branch' }] } as unknown as OrgLookups;

async function render(
  result: Observable<EmployeeBackground>,
  granted: string[] = [],
  signedInEmployeeId: number | null = null,
) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: EmployeeBackgroundDataService, useValue: { get: () => result } },
      { provide: PermissionService, useValue: { can: (key: string) => granted.includes(key) } },
      {
        provide: CurrentUserService,
        useValue: { current: signal({ employeeId: signedInEmployeeId }) },
      },
    ],
  });
  const fixture = TestBed.createComponent(ProfileBackgroundTabComponent);
  fixture.componentRef.setInput('employeeId', 7);
  fixture.componentRef.setInput('org', ORG);
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('ProfileBackgroundTabComponent', () => {
  it('lists the check-in permissions with the branch name, any place and the status of each period', async () => {
    const el = await render(
      of({
        ...BACKGROUND,
        checkInPermissions: [
          { id: 1, branchId: 3, dateFrom: '2020-01-01', dateTo: '2020-01-05', reason: 'Cover' },
          { id: 2, branchId: null, dateFrom: '2099-01-01', dateTo: '2099-01-05', reason: '' },
        ],
      }),
    );
    const rows = [...el.querySelectorAll('section[aria-labelledby="bg-checkin"] tbody tr')].map(
      (tr) => [...tr.children].map((cell) => cell.textContent?.trim()),
    );
    expect(rows[0]).toEqual(expect.arrayContaining(['Mandalay Branch', 'Ended', 'Cover']));
    expect(rows[1]).toEqual(expect.arrayContaining(['Any place', 'Upcoming', '—']));
  });

  it('says so when there are no check-in permissions', async () => {
    const el = await render(of(BACKGROUND));
    expect(el.textContent).toContain('No check-in permissions');
  });

  it('shows a table with a caption per list, and an empty state for an empty list', async () => {
    const el = await render(of(BACKGROUND));
    const captions = [...el.querySelectorAll('caption')].map((c) => c.textContent?.trim());
    expect(captions).toEqual(['Family members', 'Work experience']);
    expect(el.textContent).toContain('Sample Spouse');
    expect(el.textContent).toContain('No qualifications recorded.');
    // Most recent job first.
    const companies = [...el.querySelectorAll('tbody th[scope="row"]')].map((th) =>
      th.textContent?.trim(),
    );
    expect(companies).toEqual(['Sample Spouse', 'Newer Example Co.', 'Older Example Co.']);
  });

  it('links to the employee form only for roles that may edit the background', async () => {
    let el = await render(of(BACKGROUND), ['employees:Edit']);
    expect(el.querySelector('a[href="/employees/7/edit"]')).toBeNull();

    TestBed.resetTestingModule();
    el = await render(of(BACKGROUND), ['employees:Edit', 'employees:EditSensitive']);
    expect(el.querySelectorAll('a[href="/employees/7/edit"]')).toHaveLength(4);
    expect(el.querySelector('a[aria-label="Edit family members"]')).not.toBeNull();
  });

  it('has no Edit link on the signed-in user own record, whatever the role', async () => {
    const all = ['employees:Edit', 'employees:EditSensitive'];
    let el = await render(of(BACKGROUND), all, 7);
    expect(el.textContent).toContain('Sample Spouse');
    expect(el.querySelector('a[href="/employees/7/edit"]')).toBeNull();

    TestBed.resetTestingModule();
    el = await render(of(BACKGROUND), all, 8);
    expect(el.querySelectorAll('a[href="/employees/7/edit"]')).toHaveLength(4);
  });

  it('shows the error with a retry when the background cannot be loaded', async () => {
    const error: AppError = { code: 'Forbidden', message: 'Not permitted: sample.' };
    const el = await render(throwError(() => error));
    expect(el.textContent).toContain('Background could not be loaded');
    expect(el.textContent).toContain('Not permitted: sample.');
    expect(el.querySelector('table')).toBeNull();
  });
});
