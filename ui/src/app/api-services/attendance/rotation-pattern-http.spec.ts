import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { RotationPattern } from '../../core/models/attendance.models';
import { AppError } from '../../core/models/common.models';
import { RotationPatternDataService } from '../../core/services/data/attendance-data.services';
import { RotationPatternMockService } from '../../mock-services/attendance/rotation-pattern-mock.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { ApiDataOptions, provideApiDataServices } from '../provide-api-data-services';
import { RotationPatternHttpService } from './rotation-pattern-http.service';

const URL = '/api/rotation-patterns';
const dto = {
  id: 4,
  code: '4ON2OFF',
  name: 'Four on, two off',
  color: '#8a4fd1',
  status: 'Active',
  steps: [
    { sequence: 2, shiftId: null, days: 2 },
    { sequence: 1, shiftId: 7, days: 4 },
  ],
  cycleDays: 6,
  inUse: true,
  rowVersion: 'RPV1',
};

function setup(options: ApiDataOptions = { enabled: true }) {
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      provideApiDataServices(options),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      provideHttpClient(),
      provideHttpClientTesting(),
    ],
  });
  if (options.enabled) {
    TestBed.inject(HttpTestingController)
      .match((r) => r.url.endsWith('/auth/me'))
      .forEach((r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }));
  }
  return {
    http: TestBed.inject(HttpTestingController),
    api: TestBed.inject(RotationPatternDataService),
  };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected the call to fail.');
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('rotation pattern HTTP adapter', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('binds the contract to HTTP only when API mode is on', () => {
    setup();
    expect(TestBed.inject(RotationPatternDataService)).toBeInstanceOf(RotationPatternHttpService);
    TestBed.resetTestingModule();
    setup({ enabled: false });
    expect(TestBed.inject(RotationPatternDataService)).toBeInstanceOf(RotationPatternMockService);
  });

  it('lists patterns with the steps in sequence order', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(api.getAll());
    http.expectOne(URL).flush([dto, { ...dto, id: 5, code: 'X', cycleDays: undefined }]);
    const [first, second] = await result;
    expect(first.steps).toEqual([
      { sequence: 1, shiftId: 7, days: 4 },
      { sequence: 2, shiftId: null, days: 2 },
    ]);
    expect(first).toMatchObject({ cycleDays: 6, inUse: true });
    // A sparse body still gets the cycle length.
    expect(second.cycleDays).toBe(6);
  });

  it('queries with the status filter and only the sort keys the API knows', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(
      api.query({
        pageIndex: 0,
        pageSize: 10,
        search: ' four ',
        filters: { status: 'Active' },
        sort: { active: 'cycleDays', direction: 'asc' },
      }),
    );
    const req = http.expectOne((r) => r.url === `${URL}/query`);
    expect(req.request.params.get('status')).toBe('Active');
    expect(req.request.params.get('search')).toBe('four');
    expect(req.request.params.has('sort')).toBe(false);
    req.flush({ items: [dto], total: 1, pageIndex: 0, pageSize: 10 });
    expect((await result).items[0].steps[0].sequence).toBe(1);
  });

  it('POSTs only the create body: steps as { shiftId, days } in order', async () => {
    const { http, api } = setup();
    const model: Omit<RotationPattern, 'id'> = {
      code: '7A7B',
      name: 'Two-week',
      color: '#0f9d76',
      status: 'Active',
      steps: [
        { sequence: 1, shiftId: 2, days: 7 },
        { sequence: 2, shiftId: 3, days: 7 },
      ],
      cycleDays: 14,
      inUse: false,
    };
    const result = firstValueFrom(api.create(model));
    const req = http.expectOne(URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      code: '7A7B',
      name: 'Two-week',
      color: '#0f9d76',
      status: 'Active',
      steps: [
        { shiftId: 2, days: 7 },
        { shiftId: 3, days: 7 },
      ],
    });
    req.flush({ ...model, id: 9, rowVersion: 'RPV1' });
    expect((await result).id).toBe(9);
  });

  it('PUTs the update body with the row version and no read-only fields', async () => {
    const { http, api } = setup();
    const seed = firstValueFrom(api.getById(4));
    http.expectOne(`${URL}/4`).flush(dto);
    const pattern = await seed;

    const result = firstValueFrom(api.update(4, { ...pattern, name: 'Renamed' }));
    await tick();
    const req = http.expectOne(`${URL}/4`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      code: '4ON2OFF',
      name: 'Renamed',
      color: '#8a4fd1',
      steps: [
        { shiftId: 7, days: 4 },
        { shiftId: null, days: 2 },
      ],
      rowVersion: 'RPV1',
    });
    req.flush({ ...dto, name: 'Renamed', rowVersion: 'RPV2' });
    expect((await result).name).toBe('Renamed');
  });

  it('changes status with activate and deactivate, never a partial PUT', async () => {
    const { http, api } = setup();
    const seed = firstValueFrom(api.getAll());
    http.expectOne(URL).flush([dto]);
    await seed;

    const off = firstValueFrom(api.update(4, { status: 'Inactive' }));
    await tick();
    const req = http.expectOne(`${URL}/4/deactivate`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ rowVersion: 'RPV1' });
    req.flush({ ...dto, status: 'Inactive', rowVersion: 'RPV2' });
    expect((await off).status).toBe('Inactive');

    const on = firstValueFrom(api.update(4, { status: 'Active' }));
    await tick();
    const activate = http.expectOne(`${URL}/4/activate`);
    expect(activate.request.body).toEqual({ rowVersion: 'RPV2' });
    activate.flush(dto);
    await on;
  });

  it('maps the in-use 409s to Conflict errors with the server message', async () => {
    const { http, api } = setup();
    const seed = firstValueFrom(api.getAll());
    http.expectOne(URL).flush([dto]);
    await seed;

    const removed = rejection(firstValueFrom(api.delete(4)));
    await tick();
    const del = http.expectOne(`${URL}/4`);
    expect(del.request.method).toBe('DELETE');
    expect(del.request.body).toEqual({ rowVersion: 'RPV1' });
    del.flush(
      {
        title: 'Conflict',
        detail: 'This rotation pattern is in use and cannot be deleted. Deactivate it instead.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    const error = await removed;
    expect(error.code).toBe('Conflict');
    expect(error.message).toBe(
      'This rotation pattern is in use and cannot be deleted. Deactivate it instead.',
    );
  });

  it('maps a 400 to field errors on code and steps', async () => {
    const { http, api } = setup();
    const result = rejection(
      firstValueFrom(
        api.create({
          code: '7A7B',
          name: 'x',
          color: '#000000',
          status: 'Active',
          steps: [],
          cycleDays: 0,
          inUse: false,
        }),
      ),
    );
    http.expectOne(URL).flush(
      {
        title: 'One or more validation errors occurred.',
        errors: {
          Code: ['This code is already used.'],
          Steps: ['Add at least one working step.'],
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    const error = await result;
    expect(error.code).toBe('Validation');
    expect(error.fieldErrors).toEqual({
      code: 'This code is already used.',
      steps: 'Add at least one working step.',
    });
  });
});
