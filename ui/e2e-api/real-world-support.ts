import { Browser, expect, Page } from '@playwright/test';
import { dialog, loaded } from './helpers';
import {
  Account,
  Answer,
  call,
  createAccount,
  deleteAccountsOfRole,
  employeeIdOf,
  employeesWithoutAccount,
  Versioned,
} from './payroll-support';

/**
 * Shared helpers of the real-world scenarios (ORG-RS-14, EMP-RS-23, PAY-RS-18, PAY-RS-19,
 * FIN-RS-08): a fictional employee as test data, the second person who approves a payroll period,
 * and the note of a month with two salaries.
 */

/**
 * Reads the note of a month split between two salaries, "14/31 days × 2600000 + 17/31 days ×
 * 2800000", and works out what those days pay. The days of the month come from the note, so a
 * company's proration rule (such as a fixed 30-day month) gives the right amount too.
 */
export function readSplitNote(note: string) {
  const part = /^(\d+(?:\.\d+)?)\/(\d+) days × (\d+(?:\.\d+)?)$/;
  const parts = note.split(' + ').map((text) => {
    const match = part.exec(text.trim());
    expect(match, `a part of the note "${note}"`).toBeTruthy();
    return { days: Number(match![1]), of: Number(match![2]), basic: Number(match![3]) };
  });
  const pay = parts.reduce((sum, p) => sum + (p.basic * p.days) / p.of, 0);
  return { parts, pay: Math.round(pay * 100) / 100 };
}

/** A fictional employee of a test. The code carries the run's tag, so a safety net finds it. */
export interface Fictional {
  code: string;
  first: string;
  last: string;
  /** Where the person works; Hnin Ei Phyu's place (Human Resources, Yangon) when left out. */
  place?: { departmentId: number; positionId: number; jobGradeId: number };
  managerId?: number;
}

export interface FictionalHire {
  id: number;
  code: string;
  name: string;
}

/** Sends the request that registers a fictional employee, and returns the server's answer. */
export async function postFictional(page: Page, who: Fictional): Promise<Answer<{ id: number }>> {
  const model = await call<{
    companyId: number;
    branchId: number;
    departmentId: number;
    positionId: number;
    jobGradeId: number;
  }>(page, 'GET', `/api/employees/${await employeeIdOf(page, 'EMP006')}`);
  expect(model.status, model.text).toBe(200);
  const place = who.place ?? model.json;
  return call<{ id: number }>(page, 'POST', '/api/employees', {
    employeeCode: who.code,
    firstName: who.first,
    lastName: who.last,
    gender: 'Female',
    workEmail: `${who.code.toLowerCase()}@apexhorizon.example`,
    photoUrl: null,
    companyId: model.json.companyId,
    branchId: model.json.branchId,
    departmentId: place.departmentId,
    sectionId: null,
    positionId: place.positionId,
    jobGradeId: place.jobGradeId,
    managerId: who.managerId ?? null,
    shiftId: null,
    employmentType: 'Full-time',
    joiningDate: '2025-01-06',
    probationEndDate: null,
    employmentStatus: 'Active',
    dateOfBirth: '1996-06-06',
    maritalStatus: 'Single',
    nationality: 'Myanmar',
    nationalId: `RS/${who.code}(N)000000`,
    personalEmail: null,
    phone: '+95 9 000 000 000',
    alternatePhone: null,
    address: {
      line1: 'No. 1, Fictional Road',
      line2: '',
      city: 'Yangon',
      state: '',
      postalCode: '',
      country: 'Myanmar',
    },
    emergencyContact: {
      name: 'Fictional Contact',
      relationship: 'Mother',
      phone: '+95 9 000 000 001',
    },
    paymentMethod: 'Cash',
  });
}

/**
 * Registers a fictional employee straight through the API: the hire screen is the subject of
 * EMP-RS-01, here the person is only test data. No salary, no shift, paid in cash.
 */
export async function hireFictional(page: Page, who: Fictional): Promise<FictionalHire> {
  const created = await postFictional(page, who);
  expect(created.status, `the fictional employee ${who.code}: ${created.text}`).toBe(201);
  return { id: created.json.id, code: who.code, name: `${who.first} ${who.last}` };
}

/** Deletes a fictional employee by code; an employee who is gone already counts as deleted. */
export async function removeFictional(page: Page, code: string): Promise<void> {
  const found = await call<{ items: (Versioned & { employeeCode: string })[] }>(
    page,
    'GET',
    `/api/employees/query?search=${encodeURIComponent(code)}&pageSize=5`,
  );
  const employee = found.json?.items.find((e) => e.employeeCode === code);
  if (!employee) return;
  const gone = await call(page, 'DELETE', `/api/employees/${employee.id}`, {
    rowVersion: employee.rowVersion,
  });
  expect(gone.status, `the fictional employee ${code} is deleted: ${gone.text}`).toBe(204);
}

const APPROVER_ROLE = 'HR Officer';

async function approverRoleId(page: Page): Promise<number> {
  const roles = await call<{ id: number; name: string }[]>(page, 'GET', '/api/roles');
  const role = roles.json?.find((r) => r.name === APPROVER_ROLE);
  expect(role, `the starter role ${APPROVER_ROLE}`).toBeTruthy();
  return role!.id;
}

/**
 * A second person for the approval: whoever processed a period may not approve it (PAY-24). An
 * employee without an account gets a throwaway HR Officer account and is signed in in a browser of
 * its own. Never one of the employees in `except` (the people whose pay the test looks at).
 */
export async function signInApprover(
  page: Page,
  browser: Browser,
  baseURL: string,
  except: readonly string[],
): Promise<Account> {
  const free = await employeesWithoutAccount(page, ['EMP002', 'EMP056', ...except]);
  expect(free.length, 'an employee without an account').toBeGreaterThan(0);
  return createAccount(page, browser, baseURL, free[0].id, await approverRoleId(page));
}

/** Deletes the approver's account (never another account of the role). */
export async function removeApprover(page: Page, accountId: number): Promise<void> {
  await deleteAccountsOfRole(page, await approverRoleId(page), [accountId]);
}

/** The approver opens the period's review page and approves it. */
export async function approvePeriod(approver: Page, runId: number, name: string): Promise<void> {
  await approver.goto(`/payroll/processing/${runId}`);
  const heading = approver.getByRole('heading', { level: 1 });
  await expect(heading).toContainText(`${name} payroll`, { timeout: 15_000 });
  await loaded(approver);
  await approver.getByRole('button', { name: 'Approve payroll' }).click();
  await expect(dialog(approver)).toContainText(`Approve ${name} payroll?`);
  const sent = approver.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().endsWith(`/${runId}/approve`),
  );
  await dialog(approver).getByRole('button', { name: 'Approve payroll' }).click();
  expect((await sent).status(), `${name} is approved`).toBe(200);
  await expect(heading).toContainText(/Approved/, { timeout: 15_000 });
}

/** Clean-up: returns a processed or approved period to draft and deletes it. Never a paid one. */
export async function removePeriod(page: Page, runId: number, reason: string): Promise<void> {
  const run = await call<Versioned & { status: string }>(page, 'GET', `/api/payroll-runs/${runId}`);
  if (run.status === 404) return;
  expect(run.json.status, 'a paid period is final').not.toBe('Paid');
  let version = run.json.rowVersion;
  if (run.json.status !== 'Draft') {
    const back = await call<Versioned>(page, 'POST', `/api/payroll-runs/${runId}/return-to-draft`, {
      rowVersion: version,
      reason,
    });
    expect(back.status, back.text).toBe(200);
    version = back.json.rowVersion;
  }
  const gone = await call(page, 'DELETE', `/api/payroll-runs/${runId}`, { rowVersion: version });
  expect(gone.status, gone.text).toBe(204);
}
