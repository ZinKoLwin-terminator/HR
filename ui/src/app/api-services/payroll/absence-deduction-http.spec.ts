import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AbsenceDeductionPolicyDataService } from '../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { AbsenceDeductionPolicyHttpService } from './absence-deduction-http.service';

const fields = {
  companyId: null,
  isActive: true,
  effectiveFrom: '2026-12-01',
  divisorMethod: 'FixedDays' as const,
  divisorDays: 30,
};
const raw = { id: 3, ...fields, rowVersion: 'V1' };

describe('AbsenceDeductionPolicyHttpService', () => {
  let policies: AbsenceDeductionPolicyDataService;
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
    policies = TestBed.inject(AbsenceDeductionPolicyDataService);
    http = TestBed.inject(HttpTestingController);
  });

  it('is what API mode uses', () => {
    expect(policies).toBeInstanceOf(AbsenceDeductionPolicyHttpService);
  });

  it('lists the rules without their row versions', async () => {
    const list = firstValueFrom(policies.getAll());
    const req = http.expectOne('/api/absence-policies');
    expect(req.request.method).toBe('GET');
    req.flush([
      raw,
      { ...raw, id: 4, companyId: 2, divisorMethod: 'WorkingDays', divisorDays: undefined },
    ]);
    const [shared, own] = await list;
    expect(shared).toEqual({ id: 3, ...fields });
    expect(own).toMatchObject({ companyId: 2, divisorMethod: 'WorkingDays', divisorDays: null });
  });

  it('creates, then updates and deletes with the row version last seen', async () => {
    const created = firstValueFrom(policies.create(fields));
    const post = http.expectOne('/api/absence-policies');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual(fields);
    post.flush(raw);
    await created;

    const saved = firstValueFrom(
      policies.update(3, { ...fields, divisorMethod: 'CalendarDays', divisorDays: 30 }),
    );
    const put = http.expectOne('/api/absence-policies/3');
    expect(put.request.method).toBe('PUT');
    // Days go only with a fixed divisor.
    expect(put.request.body).toEqual({
      ...fields,
      divisorMethod: 'CalendarDays',
      divisorDays: null,
      rowVersion: 'V1',
    });
    put.flush({ ...raw, divisorMethod: 'CalendarDays', divisorDays: null, rowVersion: 'V2' });
    expect(await saved).toMatchObject({ divisorMethod: 'CalendarDays', divisorDays: null });

    const removed = firstValueFrom(policies.delete(3));
    const del = http.expectOne('/api/absence-policies/3');
    expect(del.request.method).toBe('DELETE');
    expect(del.request.body).toEqual({ rowVersion: 'V2' });
    del.flush(null);
    await removed;
  });
});
