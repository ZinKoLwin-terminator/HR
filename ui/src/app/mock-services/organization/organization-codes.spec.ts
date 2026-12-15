import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { Department } from '../../core/models/organization.models';
import { DepartmentDataService } from '../../core/services/data/organization-data.services';
import { provideMockDataServices } from '../provide-mock-data-services';
import { DepartmentMockService } from './organization-mock.services';

/** A new department of company 1, branch 1 with the given code (fictional). */
function department(code: string): Omit<Department, 'id'> {
  return {
    companyId: 1,
    branchId: 1,
    code,
    name: `Fictional ${code} team`,
    description: '',
    headEmployeeId: null,
    costCenter: '',
    status: 'Active',
  };
}

describe('organization mock codes', () => {
  let departments: DepartmentDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    departments = TestBed.inject(DepartmentDataService);
  });

  it('stores a code typed in lower case in upper case', async () => {
    const created = await firstValueFrom(departments.create(department(' fin-2 ')));
    expect(created.code).toBe('FIN-2');
    expect((await firstValueFrom(departments.getById(created.id))).code).toBe('FIN-2');
  });

  it('treats a lower-case code as the same code as an existing upper-case one', async () => {
    // The sample data already has the department "FIN".
    const error = await firstValueFrom(departments.create(department('fin'))).then(
      () => null,
      (e: unknown) => e as AppError,
    );
    expect(error?.code).toBe('Validation');
    expect(error?.fieldErrors?.['code']).toBe('Department code must be unique.');
  });

  it('normalizes the code in an import preview too', () => {
    const mock = TestBed.inject(DepartmentMockService);
    expect(mock.dryRun(department('fin'), null)?.fieldErrors?.['code']).toBeTruthy();
    expect(mock.dryRun(department('new-team'), null)).toBeNull();
  });
});
