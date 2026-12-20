import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import {
  EmployeeBackground,
  EmployeeBackgroundUpdate,
  FamilyMember,
  OWN_BACKGROUND_MESSAGE,
} from '../../core/models/employee-background.models';
import { ADMIN_ROLE_NAME } from '../../core/models/settings.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import { EmployeeBackgroundDataService } from '../../core/services/data/employee-background-data.service';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { ActivityMockService } from '../activity/activity-mock.service';
import { provideMockDataServices } from '../provide-mock-data-services';
import { EmployeeBackgroundMockService } from './employee-background-mock.service';
import { EmployeeMockService } from './employee-mock.service';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
    ],
  });
  return TestBed.inject(EmployeeBackgroundDataService);
}

async function failure(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected the call to fail.');
}

const member = (changes: Partial<FamilyMember> = {}): FamilyMember => ({
  id: null,
  name: 'Sample Relative',
  relationship: 'Sibling',
  dateOfBirth: null,
  occupation: '',
  phone: '',
  isDependent: false,
  ...changes,
});

const update = (from: EmployeeBackground): EmployeeBackgroundUpdate => ({
  family: from.family,
  workExperience: from.workExperience,
  qualifications: from.qualifications,
  checkInPermissions: [],
  version: from.version,
});

/** Employee 40 has no sample background. */
const EMPTY_EMPLOYEE = 40;

describe('EmployeeBackgroundMockService', () => {
  it('is bound to the contract', () => {
    expect(setup()).toBeInstanceOf(EmployeeBackgroundMockService);
  });

  it('reads the sample background with a version', async () => {
    const api = setup();
    const bg = await firstValueFrom(api.get(1));
    expect(bg.employeeId).toBe(1);
    expect(bg.family.length).toBeGreaterThan(0);
    expect(bg.workExperience.length).toBeGreaterThan(0);
    expect(bg.qualifications.length).toBeGreaterThan(0);
    expect(bg.version).toEqual(expect.any(String));
  });

  it('reads an employee without rows as empty lists and a null version', async () => {
    const bg = await firstValueFrom(setup().get(EMPTY_EMPLOYEE));
    expect(bg).toEqual({
      employeeId: EMPTY_EMPLOYEE,
      family: [],
      workExperience: [],
      qualifications: [],
      checkInPermissions: [],
      version: null,
    });
  });

  it('reports an unknown employee as NotFound', async () => {
    const api = setup();
    expect((await failure(firstValueFrom(api.get(999)))).code).toBe('NotFound');
    const save = api.save(999, {
      family: [],
      workExperience: [],
      qualifications: [],
      checkInPermissions: [],
      version: null,
    });
    expect((await failure(firstValueFrom(save))).code).toBe('NotFound');
  });

  it('adds, updates and deletes rows in one save and changes the version', async () => {
    const api = setup();
    const record = vi.spyOn(TestBed.inject(ActivityMockService), 'record');
    const before = await firstValueFrom(api.get(1));
    const [kept, removed] = before.family;
    const saved = await firstValueFrom(
      api.save(1, {
        ...update(before),
        family: [{ ...kept, occupation: '  Retired  ' }, member({ name: 'Sample New Relative' })],
      }),
    );
    expect(saved.family).toHaveLength(2);
    expect(saved.family[0]).toMatchObject({ id: kept.id, occupation: 'Retired' });
    expect(saved.family[1].id).toEqual(expect.any(Number));
    expect(saved.family.map((f) => f.id)).not.toContain(removed.id);
    expect(saved.version).not.toBe(before.version);
    expect(await firstValueFrom(api.get(1))).toEqual(saved);
    // The employee code only: no names from the background.
    expect(record).toHaveBeenCalledWith('employee', 'Employee background "EMP001" updated');
  });

  it('accepts a null version only while the employee has no rows', async () => {
    const api = setup();
    const first = await firstValueFrom(
      api.save(EMPTY_EMPLOYEE, {
        family: [member()],
        workExperience: [],
        qualifications: [],
        checkInPermissions: [],
        version: null,
      }),
    );
    expect(first.version).not.toBeNull();
    const again = api.save(EMPTY_EMPLOYEE, { ...update(first), version: null });
    expect((await failure(firstValueFrom(again))).code).toBe('Conflict');
  });

  it('refuses a stale version', async () => {
    const api = setup();
    // Not employee 2: that is the signed-in user of the unit tests, whose own background is refused.
    const opened = await firstValueFrom(api.get(1));
    await firstValueFrom(api.save(1, update(opened)));
    const stale = await failure(firstValueFrom(api.save(1, update(opened))));
    expect(stale.code).toBe('Conflict');
  });

  it('never accepts an old version again after the lists were emptied and refilled', async () => {
    const api = setup();
    const opened = await firstValueFrom(api.get(7));
    const emptied = await firstValueFrom(
      api.save(7, {
        family: [],
        workExperience: [],
        qualifications: [],
        checkInPermissions: [],
        version: opened.version,
      }),
    );
    expect(emptied.version).toBeNull();
    const refilled = await firstValueFrom(
      api.save(7, {
        ...update(opened),
        family: opened.family.map((f) => ({ ...f, id: null })),
        qualifications: opened.qualifications.map((q) => ({ ...q, id: null })),
        checkInPermissions: [],
        version: null,
      }),
    );
    expect(refilled.version).not.toBe(opened.version);
  });

  it('refuses a row id that is not one of the employee rows', async () => {
    const api = setup();
    const own = await firstValueFrom(api.get(1));
    const other = await firstValueFrom(api.get(2));
    const foreign = api.save(1, { ...update(own), family: [...own.family, other.family[0]] });
    expect((await failure(firstValueFrom(foreign))).code).toBe('Conflict');
    const twice = api.save(1, { ...update(own), family: [own.family[0], own.family[0]] });
    expect((await failure(firstValueFrom(twice))).code).toBe('Conflict');
  });

  it('returns validation errors keyed by list, row and field', async () => {
    const api = setup();
    const own = await firstValueFrom(api.get(1));
    const error = await failure(
      firstValueFrom(
        api.save(1, {
          ...update(own),
          workExperience: [
            ...own.workExperience,
            {
              id: null,
              companyName: '',
              jobTitle: 'Clerk',
              startDate: '2015-01-01',
              endDate: '2014-01-01',
              responsibilities: '',
              reasonForLeaving: '',
            },
          ],
          qualifications: [{ ...own.qualifications[0], yearCompleted: 1800 }],
        }),
      ),
    );
    const row = own.workExperience.length;
    expect(error.code).toBe('Validation');
    expect(error.fieldErrors).toMatchObject({
      [`workExperience.${row}.companyName`]: 'Company is required.',
      [`workExperience.${row}.endDate`]: 'End date cannot be before the start date.',
      'qualifications.0.yearCompleted': expect.stringContaining('between 1900 and'),
    });
    // Nothing was saved.
    expect(await firstValueFrom(api.get(1))).toEqual(own);
  });

  it('refuses more than 20 rows in a list', async () => {
    const api = setup();
    const error = await failure(
      firstValueFrom(
        api.save(EMPTY_EMPLOYEE, {
          family: Array.from({ length: 21 }, () => member()),
          workExperience: [],
          qualifications: [],
          checkInPermissions: [],
          version: null,
        }),
      ),
    );
    expect(error.code).toBe('Validation');
    expect(error.fieldErrors?.['family']).toBe('Add at most 20 family members.');
  });

  it('refuses to save the signed-in user own background, but reads it', async () => {
    const api = setup();
    const session = TestBed.inject(CurrentUserService).current;
    vi.spyOn(TestBed.inject(CurrentUserService), 'current').mockReturnValue({
      ...session(),
      employeeId: 1,
      roles: [ADMIN_ROLE_NAME],
    });
    const own = await firstValueFrom(api.get(1));
    const error = await failure(firstValueFrom(api.save(1, update(own))));
    expect(error).toEqual({ code: 'Forbidden', message: OWN_BACKGROUND_MESSAGE });
    expect(await firstValueFrom(api.get(1))).toEqual(own);
    // Somebody else's background is still saved.
    const other = await firstValueFrom(api.get(2));
    await expect(firstValueFrom(api.save(2, update(other)))).resolves.toMatchObject({
      employeeId: 2,
    });
  });

  it('deletes the background with the employee', async () => {
    setup();
    const employees = TestBed.inject(EmployeeDataService);
    const created = await firstValueFrom(
      employees.create({
        ...TestBed.inject(EmployeeMockService).findById(EMPTY_EMPLOYEE)!,
        employeeCode: 'EMP900',
        workEmail: 'background.test@example.com',
      }),
    );
    const mock = TestBed.inject(EmployeeBackgroundMockService);
    await firstValueFrom(
      mock.save(created.id, {
        family: [member()],
        workExperience: [],
        qualifications: [],
        checkInPermissions: [],
        version: null,
      }),
    );
    expect(mock.find(created.id)).toBeDefined();
    await firstValueFrom(employees.delete(created.id));
    expect(mock.find(created.id)).toBeUndefined();
  });

  it('saves check-in permissions like the other lists and counts them in the version', async () => {
    const api = setup();
    const opened = await firstValueFrom(api.get(EMPTY_EMPLOYEE));
    const saved = await firstValueFrom(
      api.save(EMPTY_EMPLOYEE, {
        ...update(opened),
        checkInPermissions: [
          {
            id: null,
            branchId: null,
            dateFrom: '2026-11-10',
            dateTo: '2026-11-14',
            reason: ' Cover ',
          },
        ],
      }),
    );

    expect(saved.checkInPermissions).toEqual([
      {
        id: expect.any(Number),
        branchId: null,
        dateFrom: '2026-11-10',
        dateTo: '2026-11-14',
        reason: 'Cover',
      },
    ]);
    expect(saved.version).toEqual(expect.any(String));

    const bad = await failure(
      firstValueFrom(
        api.save(EMPTY_EMPLOYEE, {
          ...update(saved),
          checkInPermissions: [
            { id: null, branchId: 1, dateFrom: '2026-11-14', dateTo: '2026-11-10', reason: '' },
          ],
        }),
      ),
    );
    expect(bad.code).toBe('Validation');
    expect(bad.fieldErrors?.['checkInPermissions.0.dateTo']).toBe(
      'To date cannot be before the from date.',
    );
  });
});
