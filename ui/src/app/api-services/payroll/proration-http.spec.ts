import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ProrationPolicyDataService } from '../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { ProrationPolicyHttpService } from './proration-http.service';

const fields = {
  companyId: null,
  isActive: true,
  effectiveFrom: '2026-12-01',
  method: 'FixedDays' as const,
  fixedDays: 30,
};
const raw = { id: 3, ...fields, rowVersion: 'V1' };

describe('ProrationPolicyHttpService', () => {
  let policies: ProrationPolicyDataService;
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
    policies = TestBed.inject(ProrationPolicyDataService);
    http = TestBed.inject(HttpTestingController);
  });

  it('is what API mode uses', () => {
    expect(policies).toBeInstanceOf(ProrationPolicyHttpService);
  });

  it('lists the rules without their row versions', async () => {
    const list = firstValueFrom(policies.getAll());
    const req = http.expectOne('/api/proration-policies');
    expect(req.request.method).toBe('GET');
    req.flush([raw, { ...raw, id: 4, companyId: 2, method: 'CalendarDays', fixedDays: undefined }]);
    const [shared, own] = await list;
    expect(shared).toEqual({ id: 3, ...fields });
    expect(own).toMatchObject({ companyId: 2, method: 'CalendarDays', fixedDays: null });
  });

  it('creates, then updates and deletes with the row version last seen', async () => {
    const created = firstValueFrom(policies.create(fields));
    const post = http.expectOne('/api/proration-policies');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(fields);
    post.flush(raw);
    await created;

    const saved = firstValueFrom(
      policies.update(3, { ...fields, method: 'CalendarDays', fixedDays: 30 }),
    );
    const put = http.expectOne('/api/proration-policies/3');
    expect(put.request.method).toBe('PUT');
    // Days go only with a fixed month.
    expect(put.request.body).toEqual({
      ...fields,
      method: 'CalendarDays',
      fixedDays: null,
      rowVersion: 'V1',
    });
    put.flush({ ...raw, method: 'CalendarDays', fixedDays: null, rowVersion: 'V2' });
    expect(await saved).toMatchObject({ method: 'CalendarDays', fixedDays: null });

    const removed = firstValueFrom(policies.delete(3));
    const del = http.expectOne('/api/proration-policies/3');
    expect(del.request.method).toBe('DELETE');
    expect(del.request.body).toEqual({ rowVersion: 'V2' });
    del.flush(null);
    await removed;
  });
});
