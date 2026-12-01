import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AppError } from '../../core/models/common.models';
import { OvertimePolicy } from '../../core/models/overtime-policy.models';
import { OvertimeDataService } from '../../core/services/data/attendance-data.services';
import { OvertimePolicyDataService } from '../../core/services/data/overtime-policy-data.service';
import {
  MyPayslipDataService,
  PayslipDataService,
} from '../../core/services/data/payroll-data.services';
import { DEFAULT_OVERTIME_POLICY } from '../../mock-data/payroll/overtime-policies.mock';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { OvertimePolicyHttpService } from './overtime-policy-http.service';

const policy: OvertimePolicy = {
  ...DEFAULT_OVERTIME_POLICY,
  id: 7,
  companyId: 3,
  isDefault: false,
  isUsed: false,
  lastUsedOn: null,
  status: 'Current',
  rowVersion: 'V1',
};
const READ_ONLY = ['id', 'isDefault', 'isUsed', 'lastUsedOn', 'status'];

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      provideApiDataServices({ enabled: true }),
      provideHttpClient(),
      provideHttpClientTesting(),
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  http
    .match((r) => r.url.endsWith('/auth/me'))
    .forEach((r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }));
  return { http, api: TestBed.inject(OvertimePolicyDataService) };
}

describe('Overtime policy HTTP adapter', () => {
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('replaces the mock in API mode', () => {
    const { api } = setup();
    expect(api).toBeInstanceOf(OvertimePolicyHttpService);
  });

  it('reads every policy and one policy', async () => {
    const { http, api } = setup();
    const all = firstValueFrom(api.getAll());
    http.expectOne('/api/overtime-policies').flush([{ ...policy, componentIds: null }]);
    expect((await all)[0]).toMatchObject({ id: 7, componentIds: [] });
    const one = firstValueFrom(api.getById(7));
    http.expectOne('/api/overtime-policies/7').flush(policy);
    expect(await one).toEqual(policy);
  });

  it('creates without the read-only fields', async () => {
    const { http, api } = setup();
    const created = firstValueFrom(api.create(policy));
    const request = http.expectOne({ method: 'POST', url: '/api/overtime-policies' });
    expect(request.request.body).toMatchObject({
      name: 'Default',
      companyId: 3,
      effectiveFrom: '2000-01-01',
      effectiveTo: null,
      rates: policy.rates,
    });
    for (const key of [...READ_ONLY, 'rowVersion']) {
      expect(request.request.body).not.toHaveProperty(key);
    }
    request.flush(policy);
    await created;
  });

  it('updates, ends and deletes with the row version the user saw', async () => {
    const { http, api } = setup();
    const updated = firstValueFrom(api.update(7, policy, 'V1'));
    const put = http.expectOne({ method: 'PUT', url: '/api/overtime-policies/7' });
    expect(put.request.body).toMatchObject({ name: 'Default', rowVersion: 'V1' });
    put.flush({ ...policy, rowVersion: 'V2' });
    await updated;

    const ended = firstValueFrom(api.end(7, '2026-12-31'));
    const end = http.expectOne({ method: 'POST', url: '/api/overtime-policies/7/end' });
    expect(end.request.body).toEqual({ effectiveTo: '2026-12-31', rowVersion: 'V2' });
    end.flush({ ...policy, effectiveTo: '2026-12-31', rowVersion: 'V3' });
    await ended;

    const deleted = firstValueFrom(api.delete(7, 'V3'));
    const del = http.expectOne({ method: 'DELETE', url: '/api/overtime-policies/7' });
    expect(del.request.body).toEqual({ rowVersion: 'V3' });
    del.flush(null, { status: 204, statusText: 'No Content' });
    await deleted;
  });

  it('reads the row version first when it was never seen', async () => {
    const { http, api } = setup();
    const ended = firstValueFrom(api.end(7, '2026-12-31'));
    http.expectOne('/api/overtime-policies/7').flush(policy);
    const end = http.expectOne('/api/overtime-policies/7/end');
    expect(end.request.body.rowVersion).toBe('V1');
    end.flush(policy);
    await ended;
  });

  it('revises without the group fields', async () => {
    const { http, api } = setup();
    const revised = firstValueFrom(api.revise(7, { ...policy, effectiveFrom: '2027-01-01' }, 'V1'));
    const request = http.expectOne({ method: 'POST', url: '/api/overtime-policies/7/revise' });
    expect(request.request.body).toMatchObject({
      name: 'Default',
      effectiveFrom: '2027-01-01',
      rowVersion: 'V1',
    });
    for (const key of [...READ_ONLY, 'companyId', 'jobGradeId', 'employmentType', 'effectiveTo']) {
      expect(request.request.body).not.toHaveProperty(key);
    }
    request.flush({ ...policy, id: 8, effectiveFrom: '2027-01-01' });
    expect((await revised).id).toBe(8);
  });

  it('previews and maps a refused save to an AppError with its fields', async () => {
    const { http, api } = setup();
    const preview = firstValueFrom(
      api.preview({
        policy,
        basicSalary: 500000,
        workingDays: 22,
        dayType: 'RestDay',
        startTime: '18:00',
        endTime: '20:00',
      }),
    );
    const request = http.expectOne({ method: 'POST', url: '/api/overtime-policies/preview' });
    expect(request.request.body).toMatchObject({ workingDays: 22, dayType: 'RestDay' });
    expect(request.request.body.policy).not.toHaveProperty('id');
    request.flush({
      isEligible: true,
      approvedMinutes: 120,
      payableMinutes: 120,
      hourlyRate: 2840.9091,
      lines: null,
      total: 0,
      note: null,
    });
    expect((await preview).lines).toEqual([]);

    const refused = firstValueFrom(api.update(7, policy, 'OLD')).catch((e: AppError) => e);
    http
      .expectOne('/api/overtime-policies/7')
      .flush({ title: 'Conflict', status: 409 }, { status: 409, statusText: 'Conflict' });
    expect(await refused).toMatchObject({ code: 'Conflict' });
  });

  it('reads the limits of a request and the overtime of a payslip', async () => {
    const { http } = setup();
    const limits = firstValueFrom(TestBed.inject(OvertimeDataService).limits(5, '2026-11-03'));
    http
      .expectOne('/api/overtime-records/limits?employeeId=5&date=2026-11-03')
      .flush({ minMinutes: 30, maxMinutes: 240, isEligible: false });
    expect(await limits).toEqual({ minMinutes: 30, maxMinutes: 240, isEligible: false });

    const rows = firstValueFrom(TestBed.inject(PayslipDataService).overtime(40));
    http.expectOne('/api/payslips/40/overtime').flush([{ overtimeRecordId: 1 }]);
    expect(await rows).toHaveLength(1);

    const mine = firstValueFrom(TestBed.inject(MyPayslipDataService).overtime(40));
    http.expectOne('/api/me/payslips/40/overtime').flush(null);
    expect(await mine).toEqual([]);
  });
});
