import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { ShiftAssignmentDataService } from '../../core/services/data/attendance-data.services';
import { ShiftAssignmentMockService } from '../../mock-services/attendance/shift-assignment-mock.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { ApiDataOptions, provideApiDataServices } from '../provide-api-data-services';
import { ShiftAssignmentHttpService } from './shift-assignment-http.service';

const URL = '/api/employees/shift-assignments';
const request = { employeeIds: [12, 13, 14], shiftId: 4, effectiveFrom: '2026-12-01' };
/** What goes on the wire for `request`: the rotation fields are always sent, null with a shift. */
const body = { ...request, rotationPatternId: null, rotationAnchorDate: null };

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
    api: TestBed.inject(ShiftAssignmentDataService),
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

describe('shift assignment HTTP adapter', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('binds the contract to HTTP only when API mode is on', () => {
    setup();
    expect(TestBed.inject(ShiftAssignmentDataService)).toBeInstanceOf(ShiftAssignmentHttpService);
    TestBed.resetTestingModule();
    setup({ enabled: false });
    expect(TestBed.inject(ShiftAssignmentDataService)).toBeInstanceOf(ShiftAssignmentMockService);
  });

  it('DELETEs one scheduled move by its start date; a move already gone is a not-found error', async () => {
    const { http, api } = setup();
    const url = '/api/employees/12/scheduled-shifts/2027-01-04';
    const done = firstValueFrom(api.cancelScheduled(12, '2027-01-04'));
    const call = http.expectOne((r) => r.url.endsWith(url));
    expect(call.request.method).toBe('DELETE');
    call.flush(null, { status: 204, statusText: 'No Content' });
    await done;

    const failed = rejection(firstValueFrom(api.cancelScheduled(12, '2027-01-04')));
    http
      .expectOne((r) => r.url.endsWith(url))
      .flush(
        { title: 'Not found', status: 404, detail: 'No shift move is scheduled for 2027-01-04.' },
        { status: 404, statusText: 'Not Found' },
      );
    expect((await failed).code).toBe('NotFound');
  });

  it('POSTs the whole selection, shift and start date and returns the server counts', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(api.assign(request));
    const req = http.expectOne(URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(body);
    req.flush({
      shiftId: 4,
      rotationPatternId: null,
      rotationAnchorDate: null,
      effectiveFrom: '2026-12-01',
      assigned: 0,
      scheduled: 1,
      skipped: 2,
      employees: [
        { employeeId: 12, outcome: 'Scheduled' },
        { employeeId: 13, outcome: 'Skipped' },
        { employeeId: 14, outcome: 'Skipped' },
      ],
    });
    expect(await result).toEqual({
      shiftId: 4,
      rotationPatternId: null,
      rotationAnchorDate: null,
      effectiveFrom: '2026-12-01',
      assigned: 0,
      scheduled: 1,
      skipped: 2,
      employees: [
        { employeeId: 12, outcome: 'Scheduled' },
        { employeeId: 13, outcome: 'Skipped' },
        { employeeId: 14, outcome: 'Skipped' },
      ],
    });
  });

  it('sends only the contract fields', async () => {
    const { http, api } = setup();
    const extra = { ...request, note: 'not part of the contract' } as typeof request;
    const result = firstValueFrom(api.assign(extra));
    const req = http.expectOne(URL);
    expect(Object.keys(req.request.body).sort()).toEqual(
      ['effectiveFrom', 'employeeIds', 'rotationAnchorDate', 'rotationPatternId', 'shiftId'].sort(),
    );
    req.flush({ ...request, assigned: 3, scheduled: 0, skipped: 0, employees: [] });
    await result;
  });

  it('trims a date-time to the date, treats an unknown outcome as Skipped and fills missing counts', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(api.assign(request));
    http.expectOne(URL).flush({
      shiftId: 4,
      effectiveFrom: '2026-12-01T00:00:00',
      assigned: 1,
      employees: [
        { employeeId: 12, outcome: 'Assigned' },
        { employeeId: 13, outcome: 'Postponed' },
      ],
    });
    const value = await result;
    expect(value.effectiveFrom).toBe('2026-12-01');
    expect(value).toMatchObject({ assigned: 1, scheduled: 0, skipped: 0 });
    expect(value.employees).toEqual([
      { employeeId: 12, outcome: 'Assigned' },
      { employeeId: 13, outcome: 'Skipped' },
    ]);
  });

  it('falls back to the request when the result has no shift or start date', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(api.assign(request));
    http.expectOne(URL).flush({ assigned: 0, scheduled: 3, skipped: 0 });
    expect(await result).toEqual({
      shiftId: 4,
      rotationPatternId: null,
      rotationAnchorDate: null,
      effectiveFrom: '2026-12-01',
      assigned: 0,
      scheduled: 3,
      skipped: 0,
      employees: [],
    });
  });

  it('tolerates a result without the employees list', async () => {
    const { http, api } = setup();
    const result = firstValueFrom(api.assign(request));
    http.expectOne(URL).flush({
      shiftId: 4,
      effectiveFrom: '2026-12-01',
      assigned: 0,
      scheduled: 0,
      skipped: 3,
    });
    expect((await result).employees).toEqual([]);
  });

  it('POSTs a rotation with a null shift and returns the stored cycle start', async () => {
    const { http, api } = setup();
    const rotation = {
      employeeIds: [12, 13],
      shiftId: null,
      rotationPatternId: 2,
      rotationAnchorDate: '2026-11-28',
      effectiveFrom: '2026-12-01',
    };
    const result = firstValueFrom(api.assign(rotation));
    const req = http.expectOne(URL);
    expect(req.request.body).toEqual(rotation);
    req.flush({
      shiftId: null,
      rotationPatternId: 2,
      rotationAnchorDate: '2026-11-28T00:00:00',
      effectiveFrom: '2026-12-01',
      assigned: 0,
      scheduled: 2,
      skipped: 0,
      employees: [
        { employeeId: 12, outcome: 'Scheduled' },
        { employeeId: 13, outcome: 'Scheduled' },
      ],
    });
    expect(await result).toMatchObject({
      shiftId: null,
      rotationPatternId: 2,
      rotationAnchorDate: '2026-11-28',
      scheduled: 2,
    });
  });

  it('sends a null anchor for the default and falls back to the start date on a sparse result', async () => {
    const { http, api } = setup();
    const rotation = {
      employeeIds: [12],
      shiftId: null,
      rotationPatternId: 2,
      effectiveFrom: '2026-12-01',
    };
    const result = firstValueFrom(api.assign(rotation));
    const req = http.expectOne(URL);
    expect(req.request.body).toEqual({ ...rotation, rotationAnchorDate: null });
    req.flush({ assigned: 1, scheduled: 0, skipped: 0 });
    expect(await result).toMatchObject({
      shiftId: null,
      rotationPatternId: 2,
      rotationAnchorDate: '2026-12-01',
    });
  });

  it('maps the rotation field errors of a 400', async () => {
    const { http, api } = setup();
    const result = rejection(
      firstValueFrom(
        api.assign({
          employeeIds: [12],
          shiftId: null,
          rotationPatternId: 2,
          rotationAnchorDate: '2026-12-05',
          effectiveFrom: '2026-12-01',
        }),
      ),
    );
    http.expectOne(URL).flush(
      {
        title: 'One or more validation errors occurred.',
        errors: {
          RotationPatternId: ['Choose an active rotation.'],
          RotationAnchorDate: ['The cycle start cannot be after the start date.'],
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    expect((await result).fieldErrors).toEqual({
      rotationPatternId: 'Choose an active rotation.',
      rotationAnchorDate: 'The cycle start cannot be after the start date.',
    });
  });

  it('maps a 400 to a Validation error with the field errors of each key', async () => {
    const { http, api } = setup();
    const result = rejection(firstValueFrom(api.assign(request)));
    http.expectOne(URL).flush(
      {
        title: 'One or more validation errors occurred.',
        errors: {
          EmployeeIds: ['2 of the selected employees were not found.'],
          shiftId: ['Choose an active shift.'],
          effectiveFrom: ['The start date cannot be before today.', 'second message ignored'],
        },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    const error = await result;
    expect(error.code).toBe('Validation');
    expect(error.fieldErrors).toEqual({
      employeeIds: '2 of the selected employees were not found.',
      shiftId: 'Choose an active shift.',
      effectiveFrom: 'The start date cannot be before today.',
    });
  });

  it('maps a 403 to Forbidden and a 409 to Conflict', async () => {
    const { http, api } = setup();
    const forbidden = rejection(firstValueFrom(api.assign(request)));
    http.expectOne(URL).flush(null, { status: 403, statusText: 'Forbidden' });
    expect((await forbidden).code).toBe('Forbidden');

    const conflict = rejection(firstValueFrom(api.assign(request)));
    http.expectOne(URL).flush(null, { status: 409, statusText: 'Conflict' });
    const error = await conflict;
    expect(error.code).toBe('Conflict');
    expect(error.message).toBeTruthy();
  });
});
