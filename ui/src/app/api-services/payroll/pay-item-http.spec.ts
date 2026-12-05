import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AppError } from '../../core/models/common.models';
import { PayItemDataService } from '../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { PayItemHttpService } from './pay-item-http.service';

const raw = {
  id: 4,
  employeeId: 7,
  year: 2026,
  month: 3,
  componentId: 9,
  componentType: 'Deduction',
  amount: 1500.5,
  note: null,
  locked: false,
  rowVersion: 'V1',
};
const input = { employeeId: 7, year: 2026, month: 3, componentId: 9, amount: 1500.5, note: '  ' };

describe('PayItemHttpService', () => {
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
    items = TestBed.inject(PayItemDataService);
    http = TestBed.inject(HttpTestingController);
  });

  it('is what API mode uses', () => {
    expect(items).toBeInstanceOf(PayItemHttpService);
  });

  it('queries a page with the filters that are set and maps a null note to ""', async () => {
    const page = firstValueFrom(
      items.query({
        pageIndex: 1,
        pageSize: 20,
        filters: { year: 2026, month: 3, employeeId: null, componentId: 9, departmentId: null },
        sort: { active: 'amount', direction: 'desc' },
      }),
    );
    const req = http.expectOne((r) => r.url === '/api/pay-items/query');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.toString()).toBe(
      'pageIndex=1&pageSize=20&sort=amount:desc&year=2026&month=3&componentId=9',
    );
    req.flush({ items: [raw], total: 21, pageIndex: 1, pageSize: 20 });
    const result = await page;
    expect(result.total).toBe(21);
    expect(result.items[0]).toMatchObject({ id: 4, note: '', locked: false, amount: 1500.5 });
  });

  it('creates with a null note, and updates and deletes with the row version last seen', async () => {
    const created = firstValueFrom(items.create(input));
    const post = http.expectOne('/api/pay-items');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ ...input, note: null });
    post.flush(raw);
    await created;

    const saved = firstValueFrom(items.update(4, { ...input, amount: 2000, note: 'Fixed' }));
    const put = http.expectOne('/api/pay-items/4');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ ...input, amount: 2000, note: 'Fixed', rowVersion: 'V1' });
    put.flush({ ...raw, amount: 2000, note: 'Fixed', rowVersion: 'V2' });
    expect(await saved).toMatchObject({ amount: 2000, note: 'Fixed' });

    const removed = firstValueFrom(items.delete(4));
    const del = http.expectOne('/api/pay-items/4');
    expect(del.request.method).toBe('DELETE');
    expect(del.request.body).toEqual({ rowVersion: 'V2' });
    del.flush(null);
    await removed;
  });

  it('reads an unseen item before changing it, to learn its row version', async () => {
    const saved = firstValueFrom(items.update(4, input));
    http.expectOne({ method: 'GET', url: '/api/pay-items/4' }).flush({ ...raw, rowVersion: 'V7' });
    const put = http.expectOne({ method: 'PUT', url: '/api/pay-items/4' });
    expect(put.request.body.rowVersion).toBe('V7');
    put.flush(raw);
    await saved;
  });

  it('reads the summary of a month', async () => {
    const summary = firstValueFrom(items.summary(2026, 3));
    const req = http.expectOne((r) => r.url === '/api/pay-items/summary');
    expect(req.request.params.toString()).toBe('year=2026&month=3');
    req.flush({
      year: 2026,
      month: 3,
      runStatus: 'Pending Approval',
      locked: true,
      components: [{ componentId: 9, componentType: 'Deduction', count: 2, amount: 3000 }],
    });
    expect(await summary).toMatchObject({ runStatus: 'Pending Approval', locked: true });
  });

  it('passes the server message of a locked month on', async () => {
    const failed = firstValueFrom(items.create(input)).catch((e: AppError) => e);
    http.expectOne('/api/pay-items').flush(
      {
        title:
          'Pay items of March 2026 are locked (Pending Approval). Return the period to draft first.',
        status: 409,
      },
      { status: 409, statusText: 'Conflict' },
    );
    const error = (await failed) as AppError;
    expect(error.code).toBe('Conflict');
  });
});
