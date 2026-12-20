import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AppError } from '../../core/models/common.models';
import { OWN_BACKGROUND_MESSAGE } from '../../core/models/employee-background.models';
import { EmployeeBackgroundDataService } from '../../core/services/data/employee-background-data.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { EmployeeBackgroundHttpService, toBackgroundKey } from './employee-background-http.service';

const API_BODY = {
  employeeId: 12,
  family: [
    {
      id: 1,
      name: 'Sample Spouse',
      relationship: 'Spouse',
      dateOfBirth: '1990-05-01',
      occupation: null,
      phone: null,
      isDependent: true,
    },
  ],
  workExperience: [
    {
      id: 3,
      companyName: 'Example Trading Co.',
      jobTitle: 'Clerk',
      startDate: '2015-01-01',
      endDate: null,
      responsibilities: 'Filing',
      reasonForLeaving: null,
    },
  ],
  qualifications: [
    {
      id: 5,
      type: 'Degree',
      name: 'B.Sc. (sample)',
      institution: 'Sample State University',
      fieldOfStudy: null,
      yearCompleted: 2012,
      grade: null,
    },
  ],
  checkInPermissions: [],
  version: 'AAAAAAAAB9EAAAAD',
};

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      provideApiDataServices({ enabled: true }),
      // After the adapter: the testing backend must replace the real one it registers.
      provideHttpClient(),
      provideHttpClientTesting(),
    ],
  });
  TestBed.inject(HttpTestingController)
    .match((r) => r.url.endsWith('/auth/me'))
    .forEach((r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }));
  return {
    http: TestBed.inject(HttpTestingController),
    api: TestBed.inject(EmployeeBackgroundDataService),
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

describe('EmployeeBackgroundHttpService', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('binds the contract to HTTP', () => {
    expect(setup().api).toBeInstanceOf(EmployeeBackgroundHttpService);
  });

  it('reads GET /employees/{id}/background and turns null texts into empty ones', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(api.get(12));
    const req = http.expectOne('/api/employees/12/background');
    expect(req.request.method).toBe('GET');
    req.flush(API_BODY);
    const bg = await result;
    expect(bg.family[0]).toEqual({ ...API_BODY.family[0], occupation: '', phone: '' });
    expect(bg.workExperience[0]).toMatchObject({ endDate: null, reasonForLeaving: '' });
    expect(bg.qualifications[0]).toMatchObject({
      fieldOfStudy: '',
      grade: '',
      yearCompleted: 2012,
    });
    expect(bg.version).toBe('AAAAAAAAB9EAAAAD');
  });

  it('saves with PUT: blank texts and dates as null, new rows with id null, and the version', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(
      api.save(12, {
        family: [
          {
            id: null,
            name: 'Sample Child',
            relationship: 'Child',
            dateOfBirth: '',
            occupation: '',
            phone: '  ',
            isDependent: false,
          },
        ],
        workExperience: [
          {
            id: 3,
            companyName: 'Example Trading Co.',
            jobTitle: 'Clerk',
            startDate: '2015-01-01',
            endDate: '',
            responsibilities: 'Filing',
            reasonForLeaving: '',
          },
        ],
        qualifications: [],
        checkInPermissions: [],
        version: 'AAAAAAAAB9EAAAAD',
      }),
    );
    const req = http.expectOne('/api/employees/12/background');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      family: [
        {
          id: null,
          name: 'Sample Child',
          relationship: 'Child',
          dateOfBirth: null,
          occupation: null,
          phone: null,
          isDependent: false,
        },
      ],
      workExperience: [
        {
          id: 3,
          companyName: 'Example Trading Co.',
          jobTitle: 'Clerk',
          startDate: '2015-01-01',
          endDate: null,
          responsibilities: 'Filing',
          reasonForLeaving: null,
        },
      ],
      qualifications: [],
      checkInPermissions: [],
      version: 'AAAAAAAAB9EAAAAD',
    });
    req.flush({ ...API_BODY, version: 'AAAAAAAAB9IAAAAC' });
    expect((await result).version).toBe('AAAAAAAAB9IAAAAC');
  });

  it('passes row field errors through with the form paths', async () => {
    const { http, api } = setup();
    const result = failure(
      firstValueFrom(
        api.save(12, {
          family: [],
          workExperience: [],
          qualifications: [],
          checkInPermissions: [],
          version: null,
        }),
      ),
    );
    http.expectOne('/api/employees/12/background').flush(
      {
        title: 'One or more validation errors occurred.',
        errors: {
          'family.0.name': ['Name is required.'],
          'WorkExperience[1].EndDate': ['End date cannot be before the start date.'],
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    const error = await result;
    expect(error.code).toBe('Validation');
    expect(error.fieldErrors).toEqual({
      'family.0.name': 'Name is required.',
      'workExperience.1.endDate': 'End date cannot be before the start date.',
    });
  });

  it('maps a stale version to Conflict and a missing employee to NotFound', async () => {
    const { http, api } = setup();
    const stale = failure(
      firstValueFrom(
        api.save(12, {
          family: [],
          workExperience: [],
          qualifications: [],
          checkInPermissions: [],
          version: 'old',
        }),
      ),
    );
    http
      .expectOne('/api/employees/12/background')
      .flush({}, { status: 409, statusText: 'Conflict' });
    expect((await stale).code).toBe('Conflict');

    const missing = failure(firstValueFrom(api.get(99)));
    http
      .expectOne('/api/employees/99/background')
      .flush({}, { status: 404, statusText: 'Not Found' });
    expect((await missing).code).toBe('NotFound');
  });

  it('says "Not permitted" on 403', async () => {
    const { http, api } = setup();
    const read = failure(firstValueFrom(api.get(12)));
    http
      .expectOne('/api/employees/12/background')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    const error = await read;
    expect(error.code).toBe('Forbidden');
    expect(error.message).toContain('Not permitted');
  });

  it('keeps the server message when it refuses a save of the caller own record', async () => {
    const { http, api } = setup();
    const save = failure(
      firstValueFrom(
        api.save(12, {
          family: [],
          workExperience: [],
          qualifications: [],
          checkInPermissions: [],
          version: null,
        }),
      ),
    );
    http
      .expectOne('/api/employees/12/background')
      .flush(
        { title: 'Forbidden', detail: OWN_BACKGROUND_MESSAGE, code: 'Forbidden' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(await save).toMatchObject({ code: 'Forbidden', message: OWN_BACKGROUND_MESSAGE });
  });
});

describe('toBackgroundKey', () => {
  it('turns API paths into form paths', () => {
    expect(toBackgroundKey('Family[0].Name')).toBe('family.0.name');
    expect(toBackgroundKey('qualifications.2.yearCompleted')).toBe(
      'qualifications.2.yearCompleted',
    );
    expect(toBackgroundKey('Version')).toBe('version');
  });
});
