import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import {
  FineDataService,
  FinePolicyDataService,
  FineTypeDataService,
  MyFineDataService,
} from '../../core/services/data/fine-data.services';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { FineHttpService, FinePolicyHttpService, FineTypeHttpService } from './fine-http.services';

const policy = {
  id: 3,
  companyId: null,
  mode: 'Off' as const,
  effectiveFrom: '2026-12-01',
  freeOccurrences: 0,
  capPercent: null,
  tiers: [{ fromMinutes: 1, method: 'Fixed' as const, value: 1000 }],
};
const input = { employeeId: 7, fineTypeId: 2, date: '2026-11-09', amount: 500, reason: 'x' };

describe('fine HTTP services', () => {
  let fines: FineDataService;
  let policies: FinePolicyDataService;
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
    fines = TestBed.inject(FineDataService);
    policies = TestBed.inject(FinePolicyDataService);
    http = TestBed.inject(HttpTestingController);
  });

  it('are what API mode uses', () => {
    expect(fines).toBeInstanceOf(FineHttpService);
    expect(policies).toBeInstanceOf(FinePolicyHttpService);
    expect(TestBed.inject(FineTypeDataService)).toBeInstanceOf(FineTypeHttpService);
  });

  it('sends the row version last seen of a policy', async () => {
    const list = firstValueFrom(policies.getAll());
    http.expectOne('/api/fine-policies').flush([{ ...policy, rowVersion: 'V1' }]);
    expect(await list).toEqual([policy]);
    const saved = firstValueFrom(policies.update(3, policy));
    const put = http.expectOne('/api/fine-policies/3');
    expect(put.request.body).toMatchObject({ mode: 'Off', rowVersion: 'V1' });
    expect(put.request.body).not.toHaveProperty('id');
    put.flush({ ...policy, rowVersion: 'V2' });
    await saved;
    const removed = firstValueFrom(policies.delete(3));
    const del = http.expectOne('/api/fine-policies/3');
    expect(del.request.body).toEqual({ rowVersion: 'V2' });
    del.flush(null);
    await removed;
  });

  it('queries with the filters that are set and keeps the row versions', async () => {
    const page = firstValueFrom(
      fines.query({
        pageIndex: 0,
        pageSize: 20,
        search: ' aye ',
        filters: { state: 'In payroll', employeeId: null, dateFrom: '2026-11-01' },
        sort: { active: 'date', direction: 'desc' },
      }),
    );
    const req = http.expectOne((r) => r.url === '/api/fines/query');
    expect(req.request.params.toString()).toBe(
      'search=aye&state=In%20payroll&dateFrom=2026-11-01&pageIndex=0&pageSize=20&sort=date:desc',
    );
    req.flush({ items: [{ id: 5, rowVersion: 'F1' }], total: 1, pageIndex: 0, pageSize: 20 });
    expect((await page).items).toEqual([{ id: 5 }]);

    const waived = firstValueFrom(fines.waive(5, 'Flood'));
    const waive = http.expectOne('/api/fines/5/waive');
    expect(waive.request.body).toEqual({ rowVersion: 'F1', reason: 'Flood' });
    waive.flush({ id: 5, rowVersion: 'F2' });
    await waived;
    const saved = firstValueFrom(fines.update(5, input));
    const put = http.expectOne('/api/fines/5');
    expect(put.request.body).toEqual({ ...input, rowVersion: 'F2' });
    put.flush({ id: 5 });
    await saved;
  });

  it('reads my fines without sending an employee', async () => {
    const mine = TestBed.inject(MyFineDataService);
    const page = firstValueFrom(mine.query({ pageIndex: 1, pageSize: 12 }));
    const req = http.expectOne((r) => r.url === '/api/me/fines');
    expect(req.request.params.toString()).toBe('pageIndex=1&pageSize=12');
    req.flush({ items: [], total: 0, pageIndex: 0, pageSize: 12 });
    expect((await page).total).toBe(0);
    const totals = firstValueFrom(mine.totals());
    http.expectOne('/api/me/fines/totals').flush({ pending: 0, toDeduct: 0, deducted: 0 });
    expect(await totals).toEqual({ pending: 0, toDeduct: 0, deducted: 0 });
  });

  it('approves by ids, generates by month and keeps field errors', async () => {
    const approved = firstValueFrom(fines.approve([1, 2]));
    const approve = http.expectOne('/api/fines/approve');
    expect(approve.request.body).toEqual({ ids: [1, 2] });
    approve.flush({ approved: 2, skipped: [] });
    expect((await approved).approved).toBe(2);

    const generated = firstValueFrom(fines.generate(2026, 11, false));
    const generate = http.expectOne('/api/fines/generate');
    expect(generate.request.body).toEqual({ year: 2026, month: 11, save: false });
    generate.flush({ saved: false, rows: [], notes: [] });
    await generated;

    const failed = firstValueFrom(fines.create(input)).catch((e: unknown) => e);
    http
      .expectOne('/api/fines')
      .flush(
        { code: 'Validation', errors: { amount: ['Must be greater than 0.'] } },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(await failed).toMatchObject({
      code: 'Validation',
      fieldErrors: { amount: 'Must be greater than 0.' },
    });
  });
});
