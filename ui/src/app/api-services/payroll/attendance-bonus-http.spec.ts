import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AppError } from '../../core/models/common.models';
import {
  AttendanceBonusPolicyDataService,
  PayItemDataService,
} from '../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { AttendanceBonusPolicyHttpService } from './attendance-bonus-http.service';

const fields = {
  companyId: null,
  isActive: true,
  effectiveFrom: '2026-06-01',
  salaryComponentId: 12,
  tiers: [
    { fromDays: 0, amount: 60000 },
    { fromDays: 0.5, amount: 30000 },
  ],
  excludedJobGradeIds: [9],
};
const raw = { id: 3, ...fields, rowVersion: 'V1' };

describe('AttendanceBonusPolicyHttpService', () => {
  let policies: AttendanceBonusPolicyDataService;
  let items: PayItemDataService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        provideApiDataServices({ enabled: true, baseUrl: '/api' }),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    policies = TestBed.inject(AttendanceBonusPolicyDataService);
    items = TestBed.inject(PayItemDataService);
    http = TestBed.inject(HttpTestingController);
  });

  it('is what API mode uses', () => {
    expect(policies).toBeInstanceOf(AttendanceBonusPolicyHttpService);
  });

  it('lists the rules without their row versions, with empty lists for missing ones', async () => {
    const list = firstValueFrom(policies.getAll());
    const req = http.expectOne('/api/bonus-policies');
    expect(req.request.method).toBe('GET');
    req.flush([raw, { ...raw, id: 4, companyId: 2, tiers: null, excludedJobGradeIds: null }]);
    const [shared, own] = await list;
    expect(shared).toEqual({ id: 3, ...fields });
    expect(own).toMatchObject({ companyId: 2, tiers: [], excludedJobGradeIds: [] });
  });

  it('creates, then updates and deletes with the row version last seen', async () => {
    const created = firstValueFrom(policies.create(fields));
    const post = http.expectOne('/api/bonus-policies');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(fields);
    post.flush(raw);
    await created;

    const saved = firstValueFrom(policies.update(3, { ...fields, isActive: false }));
    const put = http.expectOne('/api/bonus-policies/3');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ ...fields, isActive: false, rowVersion: 'V1' });
    put.flush({ ...raw, isActive: false, rowVersion: 'V2' });
    expect(await saved).toMatchObject({ isActive: false });

    const removed = firstValueFrom(policies.delete(3));
    const del = http.expectOne('/api/bonus-policies/3');
    expect(del.request.method).toBe('DELETE');
    expect(del.request.body).toEqual({ rowVersion: 'V2' });
    del.flush(null);
    await removed;
  });

  it('passes field errors of the server on', async () => {
    const failed = firstValueFrom(policies.create(fields)).catch((e: AppError) => e);
    http.expectOne('/api/bonus-policies').flush(
      {
        title: 'One or more validation errors occurred.',
        status: 400,
        errors: { salaryComponentId: ['Choose an active earning component.'] },
      },
      { status: 400, statusText: 'Bad Request' },
    );
    const error = (await failed) as AppError;
    expect(error.code).toBe('Validation');
  });

  it('generates the attendance bonus of a month and fills missing members', async () => {
    const result = firstValueFrom(items.generateAttendanceBonus(2026, 6, false));
    const req = http.expectOne('/api/pay-items/generate-attendance-bonus');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ year: 2026, month: 6, save: false });
    req.flush({
      saved: false,
      provisional: true,
      rows: [
        {
          employeeId: 7,
          code: 'E7',
          name: 'Sample Person',
          leave: 0.5,
          absent: 0.5,
          notEmployed: 0,
          count: 1,
          amount: 30000,
          action: 'New',
          disputed: true,
        },
        { employeeId: 8, code: 'E8', name: null, action: null },
      ],
      notes: null,
    });
    const generation = await result;
    expect(generation).toMatchObject({ saved: false, provisional: true, notes: [] });
    expect(generation.rows[0]).toMatchObject({ count: 1, action: 'New', disputed: true });
    expect(generation.rows[1]).toEqual({
      employeeId: 8,
      code: 'E8',
      name: '',
      leave: 0,
      absent: 0,
      notEmployed: 0,
      count: 0,
      amount: 0,
      action: 'Unchanged',
      disputed: false,
    });
  });

  it('reads the source of a pay item, Manual when missing', async () => {
    const page = firstValueFrom(items.query({ pageIndex: 0, pageSize: 20, filters: {} }));
    http
      .expectOne((r) => r.url === '/api/pay-items/query')
      .flush({
        items: [
          { id: 1, employeeId: 7, amount: 1, source: 'AttendanceBonus', countedDays: 0.5 },
          { id: 2, employeeId: 7, amount: 1 },
        ],
        total: 2,
        pageIndex: 0,
        pageSize: 20,
      });
    const [generated, manual] = (await page).items;
    expect(generated).toMatchObject({ source: 'AttendanceBonus', countedDays: 0.5 });
    expect(manual).toMatchObject({ source: 'Manual', countedDays: null });
  });

  it('passes the locked-month conflict of a save on', async () => {
    const failed = firstValueFrom(items.generateAttendanceBonus(2026, 5, true)).catch(
      (e: AppError) => e,
    );
    http
      .expectOne('/api/pay-items/generate-attendance-bonus')
      .flush(
        { title: 'Pay items of May 2026 are locked (Paid).', status: 409 },
        { status: 409, statusText: 'Conflict' },
      );
    const error = (await failed) as AppError;
    expect(error).toMatchObject({ code: 'Conflict' });
  });
});
