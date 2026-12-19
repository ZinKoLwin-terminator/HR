import { Browser, expect, Page, test as base, TestInfo } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { blockWebFonts, RUN_ID } from '../helpers';
import { Answer, call, CookieJar, employeesWithoutAccount, Versioned } from '../payroll-support';

/**
 * Shared steps of the real-system normal-flow tests (project `normal-flow` of
 * playwright.api.config.ts). The HR Administrator is the saved session (`page`). The other people of
 * a flow (manager, payroll officer, recruiter, employee...) are throwaway accounts this run gives to
 * current employees without an account, with the guide's starter role and a generated password
 * that is never printed; `endPeople` deletes them. Real accounts' passwords are never used.
 *
 * Writes stay in the database. Each flow marks what it creates with RUN_ID, removes what can be
 * removed, never marks a payroll period Paid, and lists what stays in its header comment.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await blockWebFonts(page);
    await use(page);
  },
});
export { expect, RUN_ID };

/** Runs only with HRMS_E2E_ALLOW_WRITES=1 against a local address (as the flow specs). */
export function requireWritesForNormalFlow() {
  test.skip(
    process.env['HRMS_E2E_ALLOW_WRITES'] !== '1',
    'Normal flows change the local database: set HRMS_E2E_ALLOW_WRITES=1 after a backup.',
  );
}

export interface Person {
  /** The user account id (to delete it). */
  id: number;
  employeeId: number;
  employeeCode: string;
  name: string;
  role: string;
  page: Page;
}

const people: Person[] = [];

/**
 * Gives a current employee without an account a throwaway account with a starter role (e.g.
 * 'Payroll Officer', 'Department Manager', 'Recruiter', 'HR Officer', 'Employee') and signs it in, in
 * its own browser window. Its video is kept with the test's results. Pass `employeeCode` to choose
 * the person (it must have no account yet); otherwise the first free one not in `except` is used.
 */
export async function personWithRole(
  page: Page,
  browser: Browser,
  testInfo: TestInfo,
  role: string,
  options: { employeeCode?: string; except?: readonly string[] } = {},
): Promise<Person> {
  const roles = await call<{ id: number; name: string }[]>(page, 'GET', '/api/roles');
  const roleId = roles.json.find((r) => r.name === role)?.id;
  expect(roleId, `starter role ${role}`).toBeTruthy();

  const free = (await employeesWithoutAccount(page, options.except ?? [])).filter(
    (e) => !options.employeeCode || e.employeeCode === options.employeeCode,
  );
  expect(free.length, `a current employee without an account for ${role}`).toBeGreaterThan(0);
  // The password must never pass through a Playwright call (fill, evaluate, request): those are
  // recorded with their values in the trace and the HTML report. The account is created and signed
  // in with Node's own fetch, and only the session cookies go to the person's browser.
  const baseURL = String(testInfo.project.use.baseURL);
  const hr = CookieJar.fromStorageState(String(testInfo.project.use.storageState), baseURL);
  const password = `${randomBytes(18).toString('base64url')}aA1`;
  // Several flows may run at once: when another flow takes the same employee first, try the next.
  let employee: (typeof free)[number] | undefined;
  let created: Answer<{ id: number; displayName: string; email: string }> | undefined;
  for (const candidate of free.slice(0, 5)) {
    created = await hr.call(baseURL, 'POST', '/api/users', {
      employeeId: candidate.id,
      roleId,
      status: 'Active',
      initialPassword: password,
    });
    if (created.status === 201) {
      employee = candidate;
      break;
    }
  }
  expect(employee, `an account for ${role}: ${created?.status} ${created?.text}`).toBeTruthy();
  if (!employee || !created) throw new Error('unreachable');

  const session = await CookieJar.signIn(baseURL, created.json.email, password);

  const viewport = { width: 1440, height: 900 };
  const context = await browser.newContext({
    baseURL,
    viewport,
    timezoneId: testInfo.project.use.timezoneId,
    storageState: { cookies: [], origins: [] },
    recordVideo: { dir: testInfo.outputPath(`video-${employee.employeeCode}`), size: viewport },
  });
  await context.addCookies(session.forBrowser(baseURL));
  const personPage = await context.newPage();
  await blockWebFonts(personPage);
  await personPage.goto('/dashboard');
  await expect(personPage).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  const person: Person = {
    id: created.json.id,
    employeeId: employee.id,
    employeeCode: employee.employeeCode,
    name: created.json.displayName,
    role,
    page: personPage,
  };
  people.push(person);
  return person;
}

/**
 * Closes the people's windows (their videos are attached to the report) and deletes their accounts.
 * Call it in afterAll / finally with HR's page.
 */
export async function endPeople(page: Page, testInfo: TestInfo) {
  for (const person of people.splice(0)) {
    const video = person.page.video();
    await person.page.context().close();
    if (video) {
      await testInfo.attach(`video: ${person.role} (${person.employeeCode})`, {
        path: await video.path(),
        contentType: 'video/webm',
      });
    }
    const user = await call<Versioned>(page, 'GET', `/api/users/${person.id}`);
    if (user.status === 200) {
      await call(page, 'DELETE', `/api/users/${person.id}`, { rowVersion: user.json.rowVersion });
    }
  }
}

/**
 * Opens a sidebar link inside its group (several groups have a "Dashboard", "Reviews" or "Reports"
 * link). Pass group '' for a top-level link.
 */
export async function openMenu(page: Page, group: string, link: string) {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  if (!group) {
    await nav.getByRole('link', { name: link, exact: true }).first().click();
    return;
  }
  const button = nav.getByRole('button', { name: group }).first();
  // Wait for the menu to render (count() does not wait): the group's button, or a top-level link.
  await expect(button.or(nav.getByRole('link', { name: link, exact: true })).first()).toBeVisible();
  // A top-level link (e.g. "My Payslips") has no group button: look in the whole menu.
  const groupId = (await button.count()) ? await button.getAttribute('aria-controls') : null;
  const scope = groupId ? page.locator(`#${groupId}`) : nav;
  const target = scope.getByRole('link', { name: link, exact: true }).first();
  if (groupId && !(await target.isVisible())) await button.click();
  await target.click();
}

/** The open dialog (the newest one). */
export const dialog = (page: Page) => page.getByRole('dialog').last();
