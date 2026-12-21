import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { AppError, CreateModel } from '../../core/models/common.models';
import { Employee } from '../../core/models/employee.models';
import { CurrentUser, CurrentUserService } from '../../core/services/current-user.service';
import {
  OWN_BANK_ACCOUNT_MESSAGE,
  OWN_PAYMENT_METHOD_MESSAGE,
  PAYMENT_METHOD_NEEDS_EDIT_BANK_MESSAGE,
} from '../../core/utilities/payment-method';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { EmploymentHistoryDataService } from '../../core/services/data/employee-extras-data.services';
import { MOCK_EMPLOYEES } from '../../mock-data/employees/employees.mock';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { provideApiDataServices } from '../provide-api-data-services';
import { EmployeeHttpService } from './employee-http.service';
import { EmploymentHistoryHttpService } from './employment-history-http.service';

const BASE = '/api/employees';

const listItem = {
  id: 5,
  employeeCode: 'EMP005',
  fullName: 'Aye Chan',
  firstName: 'Aye',
  lastName: 'Chan',
  workEmail: 'aye.chan@example.test',
  photoUrl: '',
  gender: 'Female',
  companyId: 1,
  branchId: 2,
  departmentId: 3,
  positionId: 4,
  employmentType: 'Full-time',
  employmentStatus: 'Active',
  joiningDate: '2024-01-15',
  shiftId: 9,
  rowVersion: 'AAAAV1',
};

const record = {
  ...listItem,
  sectionId: null,
  jobGradeId: 6,
  managerId: null,
  probationEndDate: null,
  exitDate: null,
  bankAccountMasked: '******7890',
};

const personal = {
  dateOfBirth: '1992-03-04',
  maritalStatus: 'Single',
  nationality: 'Myanmar',
  nationalId: '12/AAA(N)000000',
  personalEmail: '',
  phone: '+95 9 000 000 000',
  alternatePhone: '',
  address: {
    line1: '1 Test Road',
    line2: '',
    city: 'Yangon',
    state: '',
    postalCode: '',
    country: 'Myanmar',
  },
  emergencyContact: { name: 'Sample Person', relationship: 'Sibling', phone: '+95 9 111 111 111' },
  // The employee's own RowVersion: hr.Employee has one, shared by the employment, personal, status
  // and photo writes.
  rowVersion: 'AAAAV1',
};

const bank = {
  employeeId: 5,
  bankName: 'Sample Bank',
  branchName: '',
  accountName: 'Aye Chan',
  accountNumber: '12345677890',
  rowVersion: 'AAAAB1',
};

/** `permissions`: the signed-in user's keys (left out: no list, everything is shown). */
function setup(permissions?: string[]) {
  TestBed.configureTestingModule({
    providers: [
      provideMockDataServices(),
      provideApiDataServices({ enabled: true }),
      provideHttpClient(),
      provideHttpClientTesting(),
      ...(permissions
        ? [
            {
              provide: CurrentUserService,
              useValue: {
                current: signal<CurrentUser>({
                  id: 3,
                  employeeId: 3,
                  displayName: 'Sample HR user',
                  email: 'hr.user@example.test',
                  jobTitle: '',
                  roles: ['HR Officer'],
                  permissions,
                }),
              },
            },
          ]
        : []),
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  http
    .match((r) => r.url.endsWith('/auth/me'))
    .forEach((r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }));
  return { http, service: TestBed.inject(EmployeeDataService) };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    return error as AppError;
  }
  throw new Error('Expected the call to fail.');
}

/** Lets pending subscriptions issue their next request. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve));

function answerLookups(http: HttpTestingController): void {
  http.expectOne('/api/branches').flush([{ id: 2, name: 'Head Office' }]);
  http.expectOne('/api/departments').flush([{ id: 3, name: 'Finance' }]);
  http.expectOne('/api/positions').flush([{ id: 4, title: 'Accountant' }]);
}

/** Loads employee 5 completely: GET record, personal, bank. */
async function loadEmployee(
  http: HttpTestingController,
  service: EmployeeDataService,
  dto: typeof record & { paymentMethod?: string } = record,
) {
  const promise = firstValueFrom(service.getById(5));
  http.expectOne(`${BASE}/5`).flush(dto);
  await tick();
  http.expectOne(`${BASE}/5/personal`).flush(personal);
  http.expectOne(`${BASE}/5/bank-account`).flush(bank);
  return promise;
}

describe('EmployeeHttpService', () => {
  it('replaces the mock employee service only when API mode is on', () => {
    const { service } = setup();
    expect(service).toBeInstanceOf(EmployeeHttpService);
    expect(TestBed.inject(EmploymentHistoryDataService)).toBeInstanceOf(
      EmploymentHistoryHttpService,
    );
  });

  describe('list', () => {
    it('builds the query string from paging, sort, search and filters', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(
        service.query({
          pageIndex: 2,
          pageSize: 25,
          sort: { active: 'departmentName', direction: 'desc' },
          search: '  aye ',
          filters: {
            departmentId: 3,
            branchId: null,
            employmentStatus: 'Active',
            employmentType: null,
            joiningFrom: '2024-01-01',
          },
        }),
      );
      const req = http.expectOne((r) => r.url === `${BASE}/query`);
      expect(req.request.method).toBe('GET');
      expect(req.request.params.get('pageIndex')).toBe('2');
      expect(req.request.params.get('pageSize')).toBe('25');
      expect(req.request.params.get('sort')).toBe('departmentId:desc');
      expect(req.request.params.get('search')).toBe('aye');
      expect(req.request.params.get('departmentId')).toBe('3');
      expect(req.request.params.get('employmentStatus')).toBe('Active');
      expect(req.request.params.has('branchId')).toBe(false);
      expect(req.request.params.has('employmentType')).toBe(false);
      expect(req.request.params.get('joiningFrom')).toBe('2024-01-01');
      req.flush({ items: [], total: 0, pageIndex: 2, pageSize: 25 });
      answerLookups(http);
      expect((await promise).total).toBe(0);
      http.verify();
    });

    it('never calls the sensitive endpoints, resolves names and carries no personal fields', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.query({ pageIndex: 0, pageSize: 10 }));
      // A server that wrongly sent personal data must not reach a table row.
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [{ ...listItem, nationalId: 'LEAK', dateOfBirth: '1990-01-01', bankName: 'LEAK' }],
          total: 1,
          pageIndex: 0,
          pageSize: 10,
        });
      answerLookups(http);
      const page = await promise;
      const row = page.items[0] as unknown as Record<string, unknown>;
      expect(row['branchName']).toBe('Head Office');
      expect(row['departmentName']).toBe('Finance');
      expect(row['positionTitle']).toBe('Accountant');
      expect(row['shiftName']).toBe('Shift #9');
      for (const key of ['nationalId', 'dateOfBirth', 'phone', 'address', 'bank', 'bankName']) {
        expect(key in row).toBe(false);
      }
      http.verify(); // no /personal or /bank-account request
    });

    it('getAll pages through the query until every row is read', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getAll());
      const first = http.expectOne((r) => r.url === `${BASE}/query`);
      expect(first.request.params.get('pageIndex')).toBe('0');
      first.flush({ items: [listItem], total: 2, pageIndex: 0, pageSize: 200 });
      await tick();
      const second = http.expectOne((r) => r.url === `${BASE}/query`);
      expect(second.request.params.get('pageIndex')).toBe('1');
      second.flush({ items: [{ ...listItem, id: 6 }], total: 2, pageIndex: 1, pageSize: 200 });
      const all = await promise;
      expect(all.map((e) => e.id)).toEqual([5, 6]);
      expect(all[0].nationalId).toBe('');
      http.verify();
    });

    it('getAll keeps the exit date of a list row, so pickers can leave out leavers', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getAll());
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [
            { ...listItem, employmentStatus: 'Terminated', exitDate: '2026-06-15' },
            { ...listItem, id: 6 },
          ],
          total: 2,
          pageIndex: 0,
          pageSize: 200,
        });
      const [left, current] = await promise;
      expect(left.exitDate).toBe('2026-06-15');
      expect(current.exitDate).toBeNull();
      http.verify();
    });

    it('getAll keeps the manager of a list row, so the reporting structure has its lines', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getAll());
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [
            { ...listItem, id: 3, managerId: null },
            { ...listItem, managerId: 3 },
            { ...listItem, id: 6 }, // an older server without the field
          ],
          total: 3,
          pageIndex: 0,
          pageSize: 200,
        });
      const [boss, report, older] = await promise;
      expect(boss.managerId).toBeNull();
      expect(report.managerId).toBe(3);
      expect(older.managerId).toBeNull();
      http.verify();
    });

    it('getAll keeps the section and job grade of a list row, so the reporting structure can group and order', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getAll());
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [
            { ...listItem, id: 3, sectionId: 7, jobGradeId: 2 },
            { ...listItem, sectionId: null, jobGradeId: 5 },
            { ...listItem, id: 6 }, // an older server without the fields
          ],
          total: 3,
          pageIndex: 0,
          pageSize: 200,
        });
      const [placed, direct, older] = await promise;
      expect(placed.sectionId).toBe(7);
      expect(placed.jobGradeId).toBe(2);
      expect(direct.sectionId).toBeNull();
      expect(direct.jobGradeId).toBe(5);
      expect(older.sectionId).toBeNull();
      expect(older.jobGradeId).toBe(0);
      http.verify();
    });

    it('sends withoutShift as a query parameter and leaves out an empty shift filter', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(
        service.query({
          pageIndex: 0,
          pageSize: 1,
          filters: { withoutShift: true, shiftId: null },
        }),
      );
      const req = http.expectOne((r) => r.url === `${BASE}/query`);
      expect(req.request.params.get('withoutShift')).toBe('true');
      expect(req.request.params.has('shiftId')).toBe(false);
      req.flush({ items: [], total: 3, pageIndex: 0, pageSize: 1 });
      answerLookups(http);
      expect((await promise).total).toBe(3);

      // Not set: no parameter at all.
      const plain = firstValueFrom(
        service.query({ pageIndex: 0, pageSize: 1, filters: { withoutShift: null, shiftId: 2 } }),
      );
      const second = http.expectOne((r) => r.url === `${BASE}/query`);
      expect(second.request.params.has('withoutShift')).toBe(false);
      expect(second.request.params.get('shiftId')).toBe('2');
      second.flush({ items: [], total: 0, pageIndex: 0, pageSize: 1 });
      await plain; // organization names are cached from the first query

      http.verify();
    });

    it('maps the rotation fields of a list row, both of a pair or neither', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.query({ pageIndex: 0, pageSize: 10 }));
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [
            {
              ...listItem,
              rotationPatternId: 2,
              rotationAnchorDate: '2026-11-30T00:00:00',
              nextShiftId: null,
              nextShiftFrom: '2027-01-04',
              nextRotationPatternId: 1,
              nextRotationAnchorDate: '2027-01-01',
            },
            // A pattern without its cycle start is not a rotation.
            { ...listItem, id: 6, employeeCode: 'EMP006', rotationPatternId: 2 },
          ],
          total: 2,
          pageIndex: 0,
          pageSize: 10,
        });
      answerLookups(http);
      const [rotating, odd] = (await promise).items;
      expect(rotating).toMatchObject({
        rotationPatternId: 2,
        rotationAnchorDate: '2026-11-30',
        nextShiftId: null,
        nextShiftFrom: '2027-01-04',
        nextRotationPatternId: 1,
        nextRotationAnchorDate: '2027-01-01',
      });
      expect(odd).toMatchObject({
        rotationPatternId: null,
        rotationAnchorDate: null,
        nextRotationPatternId: null,
        nextRotationAnchorDate: null,
      });
      http.verify();
    });

    it('maps the shift timeline fields of a list row (Since and the scheduled move)', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.query({ pageIndex: 0, pageSize: 10 }));
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [
            {
              ...listItem,
              shiftSince: '2024-03-04T00:00:00',
              nextShiftId: 4,
              nextShiftFrom: '2026-12-01T00:00:00',
            },
            // An older server (or a row without a timeline) sends none of the three fields.
            { ...listItem, id: 6, employeeCode: 'EMP006', shiftId: null },
            { ...listItem, id: 7, employeeCode: 'EMP007', shiftSince: null, nextShiftId: null },
          ],
          total: 3,
          pageIndex: 0,
          pageSize: 10,
        });
      answerLookups(http);
      const [moving, bare, cleared] = (await promise).items;
      expect(moving).toMatchObject({
        shiftId: 9,
        shiftSince: '2024-03-04',
        nextShiftId: 4,
        nextShiftFrom: '2026-12-01',
      });
      expect(bare).toMatchObject({
        shiftId: null,
        shiftSince: null,
        nextShiftId: null,
        nextShiftFrom: null,
      });
      expect(cleared).toMatchObject({ shiftSince: null, nextShiftId: null, nextShiftFrom: null });
      // An API without the list still shows its one move.
      expect(moving.scheduledShifts).toEqual([
        {
          effectiveFrom: '2026-12-01',
          shiftId: 4,
          rotationPatternId: null,
          rotationAnchorDate: null,
        },
      ]);
      expect(bare.scheduledShifts).toEqual([]);
      http.verify();
    });

    it('maps every scheduled move of a list row, in the order the server sends', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.query({ pageIndex: 0, pageSize: 10 }));
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [
            {
              ...listItem,
              nextShiftId: 4,
              nextShiftFrom: '2027-01-04',
              scheduledShifts: [
                { effectiveFrom: '2027-01-04', shiftId: 4 },
                {
                  effectiveFrom: '2027-01-18T00:00:00',
                  shiftId: null,
                  rotationPatternId: 2,
                  rotationAnchorDate: '2027-01-15T00:00:00',
                },
                { effectiveFrom: '2027-02-01', shiftId: null },
              ],
            },
            { ...listItem, id: 6, employeeCode: 'EMP006', scheduledShifts: [] },
          ],
          total: 2,
          pageIndex: 0,
          pageSize: 10,
        });
      answerLookups(http);
      const [moving, none] = (await promise).items;
      const fixed = { rotationPatternId: null, rotationAnchorDate: null };
      expect(moving.scheduledShifts).toEqual([
        { effectiveFrom: '2027-01-04', shiftId: 4, ...fixed },
        {
          effectiveFrom: '2027-01-18',
          shiftId: null,
          rotationPatternId: 2,
          rotationAnchorDate: '2027-01-15',
        },
        { effectiveFrom: '2027-02-01', shiftId: null, ...fixed },
      ]);
      expect(none.scheduledShifts).toEqual([]);
      http.verify();
    });
  });

  describe('detail', () => {
    it('assembles the employee from the record, personal data and bank account', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      expect(employee.employeeCode).toBe('EMP005');
      expect(employee.nationalId).toBe('12/AAA(N)000000');
      expect(employee.address.city).toBe('Yangon');
      expect(employee.bank.bankName).toBe('Sample Bank');
      // The profile only ever receives the masked number.
      expect(employee.bank.accountNumber).toBe('******7890');
      expect(JSON.stringify(employee)).not.toContain('12345677890');
      expect(employee.photoUrl).toBeNull();
      http.verify();
    });

    it('answers a 403 on the sensitive endpoints with placeholder text, not an error', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getById(5));
      http.expectOne(`${BASE}/5`).flush(record);
      await tick();
      const forbidden = { status: 403, statusText: 'Forbidden' };
      http.expectOne(`${BASE}/5/personal`).flush({ code: 'Forbidden' }, forbidden);
      http.expectOne(`${BASE}/5/bank-account`).flush({ code: 'Forbidden' }, forbidden);
      const employee = await promise;
      expect(employee.nationalId).toBe('Not permitted');
      expect(employee.bank.bankName).toBe('Not permitted');
      // A user who may not read the account is not shown its masked number either.
      expect(employee.bank.accountNumber).toBe('');
    });

    it('treats a missing bank account as "no account yet"', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getById(5));
      http.expectOne(`${BASE}/5`).flush({ ...record, bankAccountMasked: null });
      await tick();
      http.expectOne(`${BASE}/5/personal`).flush(personal);
      http.expectOne(`${BASE}/5/bank-account`).flush({}, { status: 404, statusText: 'Not Found' });
      expect((await promise).bank.bankName).toBe('');
    });
  });

  describe('update', () => {
    it('sends each changed section to its own endpoint with the newest rowVersion', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, {
          ...employee,
          firstName: 'Aye Aye',
          phone: '+95 9 222 222 222',
          bank: { ...employee.bank, bankName: 'Other Bank', accountNumber: '99887766554' },
        }),
      );

      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.rowVersion).toBe('AAAAV1');
      expect(put.request.body.firstName).toBe('Aye Aye');
      expect('phone' in put.request.body).toBe(false);
      expect('nationalId' in put.request.body).toBe(false);
      expect('employmentStatus' in put.request.body).toBe(false);
      expect('bank' in put.request.body).toBe(false);
      put.flush({ ...record, firstName: 'Aye Aye', rowVersion: 'AAAAV2' });
      await tick();

      const putPersonal = http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` });
      // The employment PUT changed the shared employee RowVersion: the personal PUT carries the new one.
      expect(putPersonal.request.body.rowVersion).toBe('AAAAV2');
      expect(putPersonal.request.body.phone).toBe('+95 9 222 222 222');
      expect('firstName' in putPersonal.request.body).toBe(false);
      putPersonal.flush({ ...personal, phone: '+95 9 222 222 222', rowVersion: 'AAAAV3' });
      await tick();

      const putBank = http.expectOne({ method: 'PUT', url: `${BASE}/5/bank-account` });
      expect(putBank.request.body).toEqual({
        bankName: 'Other Bank',
        branchName: undefined,
        accountName: 'Aye Chan',
        accountNumber: '99887766554',
        rowVersion: 'AAAAB1',
      });
      putBank.flush({
        ...bank,
        bankName: 'Other Bank',
        accountNumber: '99887766554',
        rowVersion: 'AAAAB2',
      });

      const saved = await promise;
      expect(saved.firstName).toBe('Aye Aye');
      expect(saved.bank.accountNumber).toBe('******6554');
      http.verify();
    });

    it('sends nothing for sections that did not change', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      await firstValueFrom(service.update(5, { ...employee }));
      http.verify();
    });

    it('re-reads the full account number when only another bank field changed', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, { bank: { ...employee.bank, bankName: 'Renamed Bank' } }),
      );
      await tick();
      http.expectOne({ method: 'GET', url: `${BASE}/5/bank-account` }).flush(bank);
      await tick();
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5/bank-account` });
      expect(put.request.body.accountNumber).toBe('12345677890');
      put.flush({ ...bank, bankName: 'Renamed Bank' });
      await promise;
    });

    it('keeps the stored account when the masked number comes back unchanged with another edit', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      expect(employee.bank.accountNumber).toBe('******7890');
      const promise = firstValueFrom(
        service.update(5, { ...employee, phone: '+95 9 333 333 333' }),
      );
      await tick();
      http
        .expectOne({ method: 'PUT', url: `${BASE}/5/personal` })
        .flush({ ...personal, phone: '+95 9 333 333 333', rowVersion: 'AAAAV2' });
      const saved = await promise;
      expect(saved.bank.accountNumber).toBe('******7890');
      http.verify(); // no bank-account read or write
    });

    it('sends a masked number other than the loaded one as typed, so the server refuses it', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, { bank: { ...employee.bank, accountNumber: '******1111' } }),
      );
      await tick();
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5/bank-account` });
      expect(put.request.body.accountNumber).toBe('******1111');
      expect(put.request.body.rowVersion).toBe('AAAAB1');
      put.flush(
        {
          code: 'Validation',
          detail: 'Invalid.',
          errors: { accountNumber: ['Account number must be 8 to 20 digits.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      const error = await rejection(promise);
      expect(error.message).toContain('Bank account not saved');
      expect(error.fieldErrors?.['bankAccountNumber']).toBeTruthy();
      http.verify(); // the stored full number was never read
    });

    it('a partial change (shift only) sends the whole employment record', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.update(5, { shiftId: 11 }));
      http.expectOne({ method: 'GET', url: `${BASE}/5` }).flush(record);
      await tick();
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.shiftId).toBe(11);
      expect(put.request.body.firstName).toBe('Aye');
      expect(put.request.body.employeeCode).toBe('EMP005');
      put.flush({ ...record, shiftId: 11, rowVersion: 'AAAAV2' });
      await promise;
      http.verify();
    });

    it('names the section that failed', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const failure = rejection(
        firstValueFrom(
          service.update(5, {
            address: { ...employee.address, city: '' },
            emergencyContact: { ...employee.emergencyContact, name: '' },
          }),
        ),
      );
      await tick();
      http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` }).flush(
        {
          code: 'Validation',
          detail: 'Invalid.',
          errors: { 'address.city': ['City is required.'], 'emergencyContact.name': ['Required.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      const error = await failure;
      expect(error.code).toBe('Validation');
      expect(error.message).toContain('Personal details not saved');
      expect(error.fieldErrors).toEqual({
        city: 'City is required.',
        emergencyName: 'Required.',
      });
    });

    it('refuses to write personal data it was not allowed to read', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.getById(5));
      http.expectOne(`${BASE}/5`).flush(record);
      await tick();
      const denied = { status: 403, statusText: 'Forbidden' };
      http.expectOne(`${BASE}/5/personal`).flush({}, denied);
      http.expectOne(`${BASE}/5/bank-account`).flush({}, denied);
      const employee = await promise;
      const error = await rejection(
        firstValueFrom(service.update(5, { phone: '+95 9 333 333 333' })),
      );
      expect(error.code).toBe('Forbidden');
      expect(error.message).toContain('not allowed');
      expect(employee.phone).toBe('Not permitted');
      http.verify(); // no PUT was sent
    });

    it('maps a 409 on save to the reload message', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const failure = rejection(
        firstValueFrom(service.update(5, { ...employee, lastName: 'Zaw' })),
      );
      http
        .expectOne({ method: 'PUT', url: `${BASE}/5` })
        .flush({ code: 'Conflict' }, { status: 409, statusText: 'Conflict' });
      const error = await failure;
      expect(error.code).toBe('Conflict');
      expect(error.message).toContain('The record changed. Reload and try again.');
    });
  });

  describe('payment method', () => {
    it('reads the method from the record, Bank when it is missing', async () => {
      const { http, service } = setup();
      const cash = await loadEmployee(http, service, { ...record, paymentMethod: 'Cash' });
      expect(cash.paymentMethod).toBe('Cash');
      expect(cash.bank.bankName).toBe('Sample Bank'); // an account may stay on file
      http.verify();
    });

    it('reads a record without the method as Bank', async () => {
      const { http, service } = setup();
      expect((await loadEmployee(http, service)).paymentMethod).toBe('Bank');
    });

    it('sends a changed method with the employment details, not to the bank account', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(service.update(5, { ...employee, paymentMethod: 'Cash' }));
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.paymentMethod).toBe('Cash');
      expect(put.request.body.rowVersion).toBe('AAAAV1');
      put.flush({ ...record, paymentMethod: 'Cash', rowVersion: 'AAAAV2' });
      const saved = await promise;
      expect(saved.paymentMethod).toBe('Cash');
      http.verify(); // no personal or bank call
    });

    it('sends the method on every employment PUT, unchanged when it was not edited', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.update(5, { shiftId: 11 }));
      http
        .expectOne({ method: 'GET', url: `${BASE}/5` })
        .flush({ ...record, paymentMethod: 'Cash' });
      await tick();
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.paymentMethod).toBe('Cash');
      put.flush({ ...record, paymentMethod: 'Cash', shiftId: 11, rowVersion: 'AAAAV2' });
      await promise;
      http.verify();
    });

    it('creates a Cash employee without a bank account call', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(
        service.create({
          ...MOCK_EMPLOYEES[0],
          employeeCode: 'EMP061',
          paymentMethod: 'Cash',
          bank: { bankName: '', branchName: '', accountName: '', accountNumber: '' },
        }),
      );
      const post = http.expectOne({ method: 'POST', url: BASE });
      expect(post.request.body.paymentMethod).toBe('Cash');
      post.flush({ ...record, id: 61, paymentMethod: 'Cash', bankAccountMasked: null });
      const created = await promise;
      expect(created.paymentMethod).toBe('Cash');
      expect(created.bank.accountNumber).toBe('');
      http.verify(); // no PUT /61/bank-account
    });

    it('puts a refused method on the paymentMethod field', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const failure = rejection(
        firstValueFrom(service.update(5, { ...employee, paymentMethod: 'Cash' })),
      );
      http.expectOne({ method: 'PUT', url: `${BASE}/5` }).flush(
        {
          code: 'Validation',
          detail: 'Invalid.',
          errors: { paymentMethod: ['Choose Bank or Cash.'] },
        },
        { status: 400, statusText: 'Bad Request' },
      );
      const error = await failure;
      expect(error.code).toBe('Validation');
      expect(error.message).toContain('Employment details not saved');
      expect(error.fieldErrors).toEqual({ paymentMethod: 'Choose Bank or Cash.' });
    });

    it.each([OWN_PAYMENT_METHOD_MESSAGE, PAYMENT_METHOD_NEEDS_EDIT_BANK_MESSAGE])(
      'puts the 403 "%s" on the paymentMethod field',
      async (detail) => {
        const { http, service } = setup();
        const employee = await loadEmployee(http, service);
        const failure = rejection(
          firstValueFrom(service.update(5, { ...employee, paymentMethod: 'Cash' })),
        );
        http
          .expectOne({ method: 'PUT', url: `${BASE}/5` })
          .flush(
            { title: 'Forbidden', detail, code: 'Forbidden' },
            { status: 403, statusText: 'Forbidden' },
          );
        const error = await failure;
        expect(error.code).toBe('Forbidden');
        expect(error.message).toBe(`Employment details not saved. ${detail}`);
        expect(error.fieldErrors).toEqual({ paymentMethod: detail });
        http.verify(); // nothing after the refused employment PUT
      },
    );

    it('leaves any other 403 of the employment PUT off the paymentMethod field', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const failure = rejection(
        firstValueFrom(service.update(5, { ...employee, lastName: 'Zaw' })),
      );
      http
        .expectOne({ method: 'PUT', url: `${BASE}/5` })
        .flush(null, { status: 403, statusText: 'Forbidden' });
      const error = await failure;
      expect(error.code).toBe('Forbidden');
      expect(error.message).toBe(
        'Employment details not saved. You do not have permission to do that.',
      );
      expect(error.fieldErrors).toBeUndefined();
    });

    it("names the bank account when the API refuses a change of one's own account", async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const failure = rejection(
        firstValueFrom(service.update(5, { bank: { ...employee.bank, bankName: 'Renamed Bank' } })),
      );
      await tick();
      http.expectOne({ method: 'GET', url: `${BASE}/5/bank-account` }).flush(bank);
      await tick();
      http
        .expectOne({ method: 'PUT', url: `${BASE}/5/bank-account` })
        .flush(
          { title: 'Forbidden', detail: OWN_BANK_ACCOUNT_MESSAGE, code: 'Forbidden' },
          { status: 403, statusText: 'Forbidden' },
        );
      const error = await failure;
      expect(error.code).toBe('Forbidden');
      expect(error.message).toBe(`Bank account not saved. ${OWN_BANK_ACCOUNT_MESSAGE}`);
    });
  });

  describe('bank account without employees:ViewBank', () => {
    const noBank = ['employees:View', 'employees:Edit', 'employees:ViewSensitive'];

    it('reads a null masked number as "not permitted", never as "no account"', async () => {
      const { http, service } = setup(noBank);
      const promise = firstValueFrom(service.getById(5));
      http.expectOne(`${BASE}/5`).flush({ ...record, bankAccountMasked: null });
      await tick();
      http.expectOne(`${BASE}/5/personal`).flush(personal);
      const employee = await promise;
      // Placeholder text, no number: nothing says whether an account exists.
      expect(employee.bank).toEqual({
        bankName: 'Not permitted',
        branchName: '',
        accountName: 'Not permitted',
        accountNumber: '',
      });
      http.verify(); // the bank account is not even asked for
    });

    it('drops a masked number an older API still sends', async () => {
      const { http, service } = setup(noBank);
      const promise = firstValueFrom(service.getById(5));
      http.expectOne(`${BASE}/5`).flush(record);
      await tick();
      http.expectOne(`${BASE}/5/personal`).flush(personal);
      const employee = await promise;
      expect(employee.bank.accountNumber).toBe('');
      expect(JSON.stringify(employee)).not.toContain('7890');
    });

    it('keeps the number out of a record saved before the bank account was read', async () => {
      const { http, service } = setup(noBank);
      const promise = firstValueFrom(service.update(5, { shiftId: 11 }));
      http.expectOne({ method: 'GET', url: `${BASE}/5` }).flush(record);
      await tick();
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      // The method goes back unchanged: only a different one needs employees:EditBank.
      expect(put.request.body.paymentMethod).toBe('Bank');
      put.flush({ ...record, shiftId: 11, rowVersion: 'AAAAV2' });
      const saved = await promise;
      expect(saved.bank.accountNumber).toBe('');
      http.verify();
    });

    it('refuses to write a bank account it was not allowed to read', async () => {
      const { http, service } = setup(noBank);
      const promise = firstValueFrom(service.getById(5));
      http.expectOne(`${BASE}/5`).flush({ ...record, bankAccountMasked: null });
      await tick();
      http.expectOne(`${BASE}/5/personal`).flush(personal);
      await promise;
      const error = await rejection(
        firstValueFrom(
          service.update(5, {
            bank: {
              bankName: 'Sample Bank',
              branchName: '',
              accountName: 'Aye Chan',
              accountNumber: '123456789012',
            },
          }),
        ),
      );
      expect(error.code).toBe('Forbidden');
      expect(error.message).toContain('Bank account not saved');
      http.verify(); // no PUT was sent
    });
  });

  describe('status', () => {
    it('uses the status command, never a PUT', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, { ...employee, employmentStatus: 'On Leave' }),
      );
      const post = http.expectOne({ method: 'POST', url: `${BASE}/5/status` });
      expect(post.request.body).toEqual({ rowVersion: 'AAAAV1', status: 'On Leave' });
      post.flush({ ...record, employmentStatus: 'On Leave', rowVersion: 'AAAAV2' });
      expect((await promise).employmentStatus).toBe('On Leave');
      http.verify();
    });

    it('uses exit for Resigned and reinstate for coming back', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const exit = firstValueFrom(
        service.update(5, { employmentStatus: 'Resigned', exitDate: '2025-06-30' }),
      );
      const post = http.expectOne({ method: 'POST', url: `${BASE}/5/exit` });
      expect(post.request.body).toEqual({
        rowVersion: 'AAAAV1',
        exitDate: '2025-06-30',
        status: 'Resigned',
      });
      post.flush({
        ...record,
        employmentStatus: 'Resigned',
        exitDate: '2025-06-30',
        rowVersion: 'AAAAV2',
      });
      expect((await exit).exitDate).toBe('2025-06-30');

      const back = firstValueFrom(service.update(employee.id, { employmentStatus: 'Active' }));
      const reinstate = http.expectOne({ method: 'POST', url: `${BASE}/5/reinstate` });
      expect(reinstate.request.body).toEqual({ rowVersion: 'AAAAV2', status: 'Active' });
      reinstate.flush({ ...record, rowVersion: 'AAAAV3' });
      await back;
    });
  });

  describe('delete', () => {
    it('sends the rowVersion in the body', async () => {
      const { http, service } = setup();
      await loadEmployee(http, service);
      const promise = firstValueFrom(service.delete(5));
      const req = http.expectOne({ method: 'DELETE', url: `${BASE}/5` });
      expect(req.request.body).toEqual({ rowVersion: 'AAAAV1' });
      req.flush(null, { status: 204, statusText: 'No Content' });
      await promise;
    });

    it('maps a 409 (direct reports) to a conflict error', async () => {
      const { http, service } = setup();
      const failure = rejection(firstValueFrom(service.delete(5)));
      http.expectOne({ method: 'GET', url: `${BASE}/5` }).flush(record);
      await tick();
      http
        .expectOne({ method: 'DELETE', url: `${BASE}/5` })
        .flush(
          { code: 'Conflict', detail: 'Aye Chan manages 2 employees.' },
          { status: 409, statusText: 'Conflict' },
        );
      const error = await failure;
      expect(error.code).toBe('Conflict');
      expect(error.message).toBe('Aye Chan manages 2 employees.');
    });
  });

  describe('create', () => {
    const base = MOCK_EMPLOYEES[0];
    const model: CreateModel<Employee> = {
      ...base,
      employeeCode: 'EMP061',
      employmentStatus: 'Probation',
      bank: {
        bankName: 'Sample Bank',
        branchName: '',
        accountName: 'Sample',
        accountNumber: '12345678',
      },
    };

    it('reads the next code, then posts personal fields at the top level and saves the bank', async () => {
      const { http, service } = setup();
      const codePromise = firstValueFrom(service.nextEmployeeCode());
      http.expectOne(`${BASE}/next-code`).flush({ code: 'EMP061' });
      expect(await codePromise).toBe('EMP061');

      const promise = firstValueFrom(service.create(model));
      const post = http.expectOne({ method: 'POST', url: BASE });
      expect(post.request.body.employeeCode).toBe('EMP061');
      expect(post.request.body.employmentStatus).toBe('Probation');
      expect(post.request.body.nationalId).toBe(base.nationalId);
      expect(post.request.body.address).toEqual(base.address);
      expect('bank' in post.request.body).toBe(false);
      expect('id' in post.request.body).toBe(false);
      post.flush({ ...record, id: 61, employeeCode: 'EMP061', employmentStatus: 'Probation' });
      await tick();
      const bankPut = http.expectOne({ method: 'PUT', url: `${BASE}/61/bank-account` });
      expect(bankPut.request.body.accountNumber).toBe('12345678');
      expect(bankPut.request.body.rowVersion).toBeUndefined();
      bankPut.flush({ ...bank, employeeId: 61, accountNumber: '12345678' });

      const created = await promise;
      expect(created.id).toBe(61);
      expect(created.bank.accountNumber).toBe('******5678');
      http.verify();
    });

    it('reports a bank failure after the employee was created', async () => {
      const { http, service } = setup();
      const failure = rejection(firstValueFrom(service.create(model)));
      http.expectOne({ method: 'POST', url: BASE }).flush({ ...record, id: 61 });
      await tick();
      http
        .expectOne({ method: 'PUT', url: `${BASE}/61/bank-account` })
        .flush({ code: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
      const error = await failure;
      expect(error.code).toBe('Forbidden');
      expect(error.message).toContain('was created');
      expect(error.message).toContain('bank account was not saved');
    });
  });

  describe('photo', () => {
    // An 8-byte PNG signature and a 3-byte JPEG start: enough to check the type, name and size.
    const PNG = 'data:image/png;base64,iVBORw0KGgo=';
    const JPEG = 'data:image/jpeg;base64,/9j/';
    const SERVER_PHOTO = '/api/employees/5/photo/0123456789abcdef0123456789abcdef';
    const withPhoto = { ...record, photoUrl: SERVER_PHOTO };

    const createModel: CreateModel<Employee> = {
      ...MOCK_EMPLOYEES[0],
      employeeCode: 'EMP061',
      photoUrl: PNG,
      bank: { bankName: '', branchName: '', accountName: '', accountNumber: '' },
    };

    function expectUpload(http: HttpTestingController, id: number, rowVersion: string) {
      const req = http.expectOne({ method: 'POST', url: `${BASE}/${id}/photo` });
      const body = req.request.body as FormData;
      expect(body).toBeInstanceOf(FormData);
      expect(body.get('rowVersion')).toBe(rowVersion);
      expect(req.request.headers.has('Content-Type')).toBe(false);
      return { req, file: body.get('file') as File };
    }

    const invalid = (message: string) => ({
      code: 'Validation',
      detail: message,
      errors: { file: [message] },
    });
    const badRequest = { status: 400, statusText: 'Bad Request' };

    it('creates the employee without the data URL, then uploads the photo as a file', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.create(createModel));
      const post = http.expectOne({ method: 'POST', url: BASE });
      expect(post.request.body.photoUrl).toBeNull();
      post.flush({ ...record, id: 61, employeeCode: 'EMP061' });
      await tick();

      const { req, file } = expectUpload(http, 61, 'AAAAV1');
      expect(file.name).toBe('photo.png');
      expect(file.type).toBe('image/png');
      expect(file.size).toBe(8);
      const url = '/api/employees/61/photo/fedcba9876543210fedcba9876543210';
      req.flush({ ...record, id: 61, employeeCode: 'EMP061', photoUrl: url, rowVersion: 'V2' });

      const created = await promise;
      expect(created.photoUrl).toBe(url);
      http.verify();
    });

    it('creates an employee without a photo with no upload', async () => {
      const { http, service } = setup();
      const promise = firstValueFrom(service.create({ ...createModel, photoUrl: null }));
      const post = http.expectOne({ method: 'POST', url: BASE });
      expect(post.request.body.photoUrl).toBeNull();
      post.flush({ ...record, id: 61, employeeCode: 'EMP061' });
      const created = await promise;
      expect(created.photoUrl).toBeNull();
      http.verify();
    });

    it('reports a photo failure after the employee was created', async () => {
      const { http, service } = setup();
      const failure = rejection(firstValueFrom(service.create(createModel)));
      http
        .expectOne({ method: 'POST', url: BASE })
        .flush({ ...record, id: 61, employeeCode: 'EMP061' });
      await tick();
      expectUpload(http, 61, 'AAAAV1').req.flush(
        invalid('The image is larger than 1 MB.'),
        badRequest,
      );
      const error = await failure;
      expect(error.code).toBe('Validation');
      expect(error.message).toBe(
        'The employee was created (EMP061), but the photo was not saved. The image is larger than 1 MB.',
      );
    });

    it('keeps the data URL out of the PUT and uploads the new photo after it', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service, withPhoto);
      const promise = firstValueFrom(
        service.update(5, { ...employee, firstName: 'Aye Aye', photoUrl: JPEG }),
      );

      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.photoUrl).toBe(SERVER_PHOTO);
      expect(JSON.stringify(put.request.body)).not.toContain('data:');
      put.flush({ ...withPhoto, firstName: 'Aye Aye', rowVersion: 'AAAAV2' });
      await tick();

      const { req, file } = expectUpload(http, 5, 'AAAAV2');
      expect(file.name).toBe('photo.jpg');
      expect(file.type).toBe('image/jpeg');
      const url = '/api/employees/5/photo/ffffffffffffffffffffffffffffffff';
      req.flush({ ...withPhoto, firstName: 'Aye Aye', photoUrl: url, rowVersion: 'AAAAV3' });

      const saved = await promise;
      expect(saved.firstName).toBe('Aye Aye');
      expect(saved.photoUrl).toBe(url);
      http.verify();
    });

    it('does not count a new photo as an employment change', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(service.update(5, { ...employee, photoUrl: PNG }));
      await tick();
      expectUpload(http, 5, 'AAAAV1').req.flush({ ...record, photoUrl: SERVER_PHOTO });
      expect((await promise).photoUrl).toBe(SERVER_PHOTO);
      http.verify(); // no PUT /5
    });

    it('deletes the photo with the rowVersion when it was removed', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service, withPhoto);
      const promise = firstValueFrom(service.update(5, { ...employee, photoUrl: null }));
      await tick();
      const del = http.expectOne({ method: 'DELETE', url: `${BASE}/5/photo` });
      expect(del.request.body).toEqual({ rowVersion: 'AAAAV1' });
      del.flush({ ...record, photoUrl: null, rowVersion: 'AAAAV2' });
      expect((await promise).photoUrl).toBeNull();
      http.verify();
    });

    it('sends no photo request when the photo is unchanged', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service, withPhoto);
      expect(employee.photoUrl).toBe(SERVER_PHOTO);
      await firstValueFrom(service.update(5, { ...employee }));
      http.verify();
    });

    it('sends no delete when there was no photo to remove', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      await firstValueFrom(service.update(5, { ...employee, photoUrl: null }));
      http.verify();
    });

    it('names the photo when the upload or the delete fails', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service, withPhoto);
      const refused = rejection(firstValueFrom(service.update(5, { ...employee, photoUrl: PNG })));
      await tick();
      expectUpload(http, 5, 'AAAAV1').req.flush(invalid('Choose a PNG or JPG image.'), badRequest);
      const error = await refused;
      expect(error.code).toBe('Validation');
      expect(error.message).toBe('Photo not saved. Choose a PNG or JPG image.');

      const stale = rejection(firstValueFrom(service.update(5, { ...employee, photoUrl: null })));
      await tick();
      http
        .expectOne({ method: 'DELETE', url: `${BASE}/5/photo` })
        .flush({ code: 'Conflict' }, { status: 409, statusText: 'Conflict' });
      const conflict = await stale;
      expect(conflict.code).toBe('Conflict');
      expect(conflict.message).toBe('Photo not saved. The record changed. Reload and try again.');
    });
  });

  // hr.Employee has ONE RowVersion, checked by PUT /{id}, PUT /{id}/personal, the status commands
  // and the photo. One Save that changes several of them must send each request the version the
  // previous one answered with, and still end in a 409 when the form was stale from the start.
  describe('one save that changes several parts of the record', () => {
    const PNG = 'data:image/png;base64,iVBORw0KGgo=';

    it('uploads the photo with the version the personal PUT answered with (phone + photo)', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, { ...employee, phone: '+95 9 444 444 444', photoUrl: PNG }),
      );
      await tick();
      const putPersonal = http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` });
      expect(putPersonal.request.body.rowVersion).toBe('AAAAV1');
      putPersonal.flush({ ...personal, phone: '+95 9 444 444 444', rowVersion: 'AAAAV2' });
      await tick();

      const upload = http.expectOne({ method: 'POST', url: `${BASE}/5/photo` });
      expect((upload.request.body as FormData).get('rowVersion')).toBe('AAAAV2');
      const url = '/api/employees/5/photo/0123456789abcdef0123456789abcdef';
      upload.flush({ ...record, photoUrl: url, rowVersion: 'AAAAV3' });

      const saved = await promise;
      expect(saved.phone).toBe('+95 9 444 444 444');
      expect(saved.photoUrl).toBe(url);
      http.verify();
    });

    it('sends the personal PUT the version the employment PUT answered with (position + phone)', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, { ...employee, positionId: 7, phone: '+95 9 555 555 555' }),
      );
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.rowVersion).toBe('AAAAV1');
      put.flush({ ...record, positionId: 7, rowVersion: 'AAAAV2' });
      await tick();

      const putPersonal = http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` });
      expect(putPersonal.request.body.rowVersion).toBe('AAAAV2');
      putPersonal.flush({ ...personal, phone: '+95 9 555 555 555', rowVersion: 'AAAAV3' });
      const saved = await promise;
      expect(saved.positionId).toBe(7);
      expect(saved.phone).toBe('+95 9 555 555 555');

      // The next save starts from the version the personal PUT answered with.
      const next = firstValueFrom(service.update(5, { ...saved, positionId: 8 }));
      const again = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(again.request.body.rowVersion).toBe('AAAAV3');
      again.flush({ ...record, positionId: 8, rowVersion: 'AAAAV4' });
      await next;
      http.verify();
    });

    it('sends the exit command the version the personal PUT answered with (phone + status)', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const promise = firstValueFrom(
        service.update(5, {
          ...employee,
          phone: '+95 9 666 666 666',
          employmentStatus: 'Resigned',
          exitDate: '2025-06-30',
        }),
      );
      await tick();
      const putPersonal = http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` });
      expect(putPersonal.request.body.rowVersion).toBe('AAAAV1');
      putPersonal.flush({ ...personal, phone: '+95 9 666 666 666', rowVersion: 'AAAAV2' });
      await tick();

      const exit = http.expectOne({ method: 'POST', url: `${BASE}/5/exit` });
      expect(exit.request.body.rowVersion).toBe('AAAAV2');
      exit.flush({
        ...record,
        employmentStatus: 'Resigned',
        exitDate: '2025-06-30',
        rowVersion: 'AAAAV3',
      });
      expect((await promise).employmentStatus).toBe('Resigned');

      // A personal change after the exit carries the version the exit answered with.
      const later = firstValueFrom(service.update(5, { phone: '+95 9 777 777 777' }));
      await tick();
      const putLater = http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` });
      expect(putLater.request.body.rowVersion).toBe('AAAAV3');
      putLater.flush({ ...personal, phone: '+95 9 777 777 777', rowVersion: 'AAAAV4' });
      await later;
      http.verify();
    });

    it('still ends in the reload message when the form was stale from the start', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      const failure = rejection(
        firstValueFrom(
          service.update(5, { ...employee, positionId: 7, phone: '+95 9 555 555 555' }),
        ),
      );
      // Someone else saved the record since it was read: the first request is refused.
      http
        .expectOne({ method: 'PUT', url: `${BASE}/5` })
        .flush({ code: 'Conflict' }, { status: 409, statusText: 'Conflict' });
      const error = await failure;
      expect(error.code).toBe('Conflict');
      expect(error.message).toContain('Employment details not saved');
      http.verify(); // no personal PUT after the refusal, and no retry
    });

    it('does not move personal data read at an older version onto a newer record', async () => {
      const { http, service } = setup();
      const employee = await loadEmployee(http, service);
      // A list read shows the record changed elsewhere (V5): the cached record is dropped, but the
      // personal values on the form are still the ones read at V1.
      const all = firstValueFrom(service.getAll());
      http
        .expectOne((r) => r.url === `${BASE}/query`)
        .flush({
          items: [{ ...listItem, rowVersion: 'AAAAV5' }],
          total: 1,
          pageIndex: 0,
          pageSize: 200,
        });
      await all;

      const failure = rejection(
        firstValueFrom(
          service.update(5, { ...employee, positionId: 7, phone: '+95 9 555 555 555' }),
        ),
      );
      http
        .expectOne({ method: 'GET', url: `${BASE}/5` })
        .flush({ ...record, rowVersion: 'AAAAV5' });
      await tick();
      const put = http.expectOne({ method: 'PUT', url: `${BASE}/5` });
      expect(put.request.body.rowVersion).toBe('AAAAV5');
      put.flush({ ...record, positionId: 7, rowVersion: 'AAAAV6' });
      await tick();

      // The personal PUT keeps the version its values were read at, so the server refuses it.
      const putPersonal = http.expectOne({ method: 'PUT', url: `${BASE}/5/personal` });
      expect(putPersonal.request.body.rowVersion).toBe('AAAAV1');
      putPersonal.flush({ code: 'Conflict' }, { status: 409, statusText: 'Conflict' });
      const error = await failure;
      expect(error.code).toBe('Conflict');
      expect(error.message).toContain('Personal details not saved');
      http.verify();
    });
  });

  describe('history', () => {
    it('reads the history of one employee, newest first, and refuses writes', async () => {
      setup();
      const history = TestBed.inject(EmploymentHistoryDataService);
      const http = TestBed.inject(HttpTestingController);
      const promise = firstValueFrom(
        history.query({
          pageIndex: 0,
          pageSize: 200,
          filters: { employeeId: 5 },
          sort: { active: 'date', direction: 'desc' },
        }),
      );
      http.expectOne(`${BASE}/5/history`).flush([
        {
          id: 1,
          employeeId: 5,
          date: '2024-01-15',
          type: 'Joined',
          title: 'Joined',
          details: '',
          recordedBy: 'System',
        },
        {
          id: 2,
          employeeId: 5,
          date: '2025-01-01',
          type: 'Promotion',
          title: 'Promoted',
          details: '',
          recordedBy: 'System',
        },
      ]);
      const page = await promise;
      expect(page.items.map((e) => e.id)).toEqual([2, 1]);
      expect((await rejection(firstValueFrom(history.delete(1)))).code).toBe('Forbidden');
    });
  });
});
