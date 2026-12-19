import { Browser, BrowserContext, expect, Page, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { blockWebFonts, RUN_ID } from './helpers';

/**
 * Shared helpers of the payroll flow specs (payroll.flow.spec.ts and payroll-items.flow.spec.ts):
 * API calls from inside the signed-in app, and the throwaway accounts of the multi-user flows.
 */

export interface Answer<T> {
  status: number;
  /** The parsed body of a 2xx answer, else null. */
  json: T;
  /** The raw body (the message of a refusal). */
  text: string;
}

/**
 * Calls the API from inside the signed-in app (the session cookie and the anti-forgery token come
 * from the browser): preconditions, checks of what the server stores, refusals the screens do not
 * offer, and the clean-up. The business actions under test go through the screens.
 */
export async function call<T = unknown>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer<T>> {
  return page.evaluate(
    async ({ method, path, body }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const response = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json', 'X-XSRF-TOKEN': xsrf },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      let json: unknown = null;
      if (response.ok && text) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }
      return { status: response.status, json: json as never, text };
    },
    { method, path, body },
  );
}

export interface Versioned {
  id: number;
  rowVersion: string;
}

/** Grants by module, as the permissions screen saves them (`{ payroll: ['View', 'Create'] }`). */
export type Grants = Record<string, string[]>;

/** A role of this run (its name carries the run id); returns its id. */
export async function createRole(page: Page, name: string, grants: Grants): Promise<number> {
  const created = await call<Versioned>(page, 'POST', '/api/roles', {
    name,
    description: `${RUN_ID} real-system payroll test role`,
    status: 'Active',
  });
  expect(created.status, `role ${name}: ${created.text}`).toBe(201);
  await setGrants(page, created.json.id, grants);
  return created.json.id;
}

/** Replaces the grants of a role (an Edit grant needs its View pair). */
export async function setGrants(page: Page, roleId: number, grants: Grants) {
  const current = await call<{ rowVersion: string }>(
    page,
    'GET',
    `/api/role-permissions/${roleId}`,
  );
  expect(current.status, current.text).toBe(200);
  const saved = await call(page, 'PUT', `/api/role-permissions/${roleId}`, {
    grants,
    rowVersion: current.json.rowVersion,
  });
  expect(saved.status, `grants of role ${roleId}: ${saved.text}`).toBe(200);
}

export interface Account {
  id: number;
  employeeId: number;
  person: string;
  email: string;
  context: BrowserContext;
  page: Page;
}

/**
 * Gives an employee a throwaway account with the role and signs it in, in a fresh browser without
 * HR's session. The password is generated for this run, never printed and dies with the account.
 */
export async function createAccount(
  page: Page,
  browser: Browser,
  baseURL: string,
  employeeId: number,
  roleId: number,
): Promise<Account> {
  // The password never passes through a Playwright call (those are recorded with their values in
  // the trace and the HTML report): Node's own fetch creates the account and signs it in, and only
  // the session cookies go to the new browser.
  const hr = CookieJar.fromStorageState(String(test.info().project.use.storageState), baseURL);
  const password = `${randomBytes(18).toString('base64url')}aA1`;
  const created = await hr.call<{ id: number; displayName: string; email: string }>(
    baseURL,
    'POST',
    '/api/users',
    { employeeId, roleId, status: 'Active', initialPassword: password },
  );
  expect(created.status, `account of employee ${employeeId}: ${created.status}`).toBe(201);
  const session = await CookieJar.signIn(baseURL, created.json.email, password);
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [] },
  });
  await context.addCookies(session.forBrowser(baseURL));
  const signedIn = await context.newPage();
  await blockWebFonts(signedIn);
  await signedIn.goto('/dashboard');
  await expect(signedIn).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  return {
    id: created.json.id,
    employeeId,
    person: created.json.displayName,
    email: created.json.email,
    context,
    page: signedIn,
  };
}

/**
 * Deletes the accounts and roles of this run (by the role names), through the API. Used at the end
 * of a test and by the safety net; closing the accounts' browsers is the caller's part.
 */
export async function deleteRolesAndAccounts(page: Page, roleNames: readonly string[]) {
  const roles = await call<(Versioned & { name: string })[]>(page, 'GET', '/api/roles');
  for (const role of (roles.json ?? []).filter((r) => roleNames.includes(r.name))) {
    await deleteAccountsOfRole(page, role.id);
    await call(page, 'DELETE', `/api/roles/${role.id}`, { rowVersion: role.rowVersion });
  }
}

/** Deletes the accounts that hold a role (the starter roles keep their seed accounts: by id). */
export async function deleteAccountsOfRole(page: Page, roleId: number, only?: readonly number[]) {
  const users = await call<{ items: Versioned[] }>(
    page,
    'GET',
    `/api/users/query?roleId=${roleId}&pageIndex=0&pageSize=100`,
  );
  for (const user of users.json?.items ?? []) {
    if (only && !only.includes(user.id)) continue;
    const gone = await call(page, 'DELETE', `/api/users/${user.id}`, {
      rowVersion: user.rowVersion,
    });
    expect(gone.status, `account ${user.id} is deleted: ${gone.text}`).toBeLessThan(300);
  }
}

/**
 * Current employees without an account, by code: the people the throwaway accounts are given to.
 * Never the ones listed in `except`.
 */
export async function employeesWithoutAccount(
  page: Page,
  except: readonly string[],
): Promise<{ id: number; employeeCode: string }[]> {
  const users = await call<{ items: { employeeId: number }[] }>(
    page,
    'GET',
    '/api/users/query?pageIndex=0&pageSize=500',
  );
  const taken = new Set((users.json?.items ?? []).map((u) => u.employeeId));
  const staff = await call<{
    items: {
      id: number;
      employeeCode: string;
      employmentStatus: string;
      exitDate: string | null;
    }[];
  }>(page, 'GET', '/api/employees/query?pageSize=500');
  return (staff.json?.items ?? [])
    .filter(
      (e) =>
        !taken.has(e.id) &&
        !e.exitDate &&
        ['Active', 'Probation'].includes(e.employmentStatus) &&
        !except.includes(e.employeeCode),
    )
    .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));
}

/** The id of an employee by code. */
export async function employeeIdOf(page: Page, code: string): Promise<number> {
  const found = await call<{ items: { id: number; employeeCode: string }[] }>(
    page,
    'GET',
    `/api/employees/query?search=${encodeURIComponent(code)}&pageSize=10`,
  );
  const employee = found.json.items.find((e) => e.employeeCode === code);
  expect(employee, `employee ${code}`).toBeTruthy();
  return employee!.id;
}

/** Today in the browser's time zone, as yyyy-MM-dd. */
export function todayIso(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/**
 * Cookies for API calls made from Node rather than through Playwright, so that nothing they send
 * is recorded. Used for the throwaway accounts' passwords, which a Playwright call (fill, evaluate, request)
 * would record with its value in the trace and the HTML report.
 */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  /** Signs an account in; the password goes only to the API, never through Playwright. */
  static async signIn(baseURL: string, email: string, password: string): Promise<CookieJar> {
    const jar = new CookieJar();
    await jar.call(baseURL, 'GET', '/api/auth/antiforgery');
    const signedIn = await jar.call(baseURL, 'POST', '/api/auth/login', {
      email,
      password,
      rememberMe: false,
    });
    expect(signedIn.status, `${email} signs in`).toBeLessThan(300);
    // The anti-forgery token belongs to the signed-in identity: fetch the new one.
    await jar.call(baseURL, 'GET', '/api/auth/antiforgery');
    return jar;
  }

  /** HR's saved session (the setup project's storage state). */
  static fromStorageState(file: string, baseURL: string): CookieJar {
    const host = new URL(baseURL).hostname;
    const state = JSON.parse(readFileSync(file, 'utf8')) as {
      cookies: { name: string; value: string; domain: string }[];
    };
    const jar = new CookieJar();
    for (const c of state.cookies) {
      if (c.domain.replace(/^\./, '') === host) jar.cookies.set(c.name, c.value);
    }
    return jar;
  }

  async call<T>(baseURL: string, method: string, path: string, body?: unknown): Promise<Answer<T>> {
    const response = await fetch(new URL(path, baseURL), {
      method,
      redirect: 'manual',
      headers: {
        'content-type': 'application/json',
        'X-XSRF-TOKEN': decodeURIComponent(this.cookies.get('XSRF-TOKEN') ?? ''),
        cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(';')[0];
      const at = pair.indexOf('=');
      this.cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1));
    }
    const text = await response.text();
    let json: unknown = null;
    if (response.ok && text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: response.status, json: json as T, text };
  }

  /** The cookies for a browser context (the session cookies are HTTP-only, as the API sets them). */
  forBrowser(baseURL: string) {
    return [...this.cookies].map(([name, value]) => ({
      name,
      value,
      url: baseURL,
      httpOnly: name !== 'XSRF-TOKEN',
      sameSite: 'Strict' as const,
    }));
  }
}
