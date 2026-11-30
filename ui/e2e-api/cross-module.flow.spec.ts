import { APIRequestContext, Browser, expect, Page, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  findRow,
  flow,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Cross-module flows on the real system (UI → API → local database), signed in as Su Myat Noe
 * (EMP002, HR Administrator), where one module's record changes what another module does.
 *
 * X-RS-01: a company holiday added in Attendance takes a day off a leave request in Leave. The
 * test adds its own holiday on a free weekday of next year, reads the day count of a leave form
 * that is never saved, and deletes the holiday again.
 *
 * X-RS-02: a role decides what its users see and may do, and the server enforces it. The test
 * creates a role with Recruitment View and Dashboard View only and a user account for a current
 * employee without one, signs in as that user in a second browser with a throwaway password made
 * for this run (never printed), and deletes the account and the role again.
 *
 * Nothing stays in the database apart from app.ActivityLog entries (and the last sign-in time,
 * which goes with the deleted account). A safety net (afterAll) removes this run's holiday, user
 * and role through the API when a test stopped half-way.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 5 (X-..).
 */

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

const HOLIDAY = `RS Holiday ${RUN_ID}`;
const ROLE = `RS Viewer ${RUN_ID}`;
const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const ROLE_SEARCH = /Search roles/;
const USER_SEARCH = /Search by name or email/;

// ---- Safety net ----------------------------------------------------------------------------

let leftovers = false;

async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  interface Row {
    id: number;
    name: string;
    rowVersion: string;
    roleId?: number;
  }
  const left: string[] = [];
  const del = async (path: string, row: Row, label: string) => {
    const r = await api.delete(path, { data: { rowVersion: row.rowVersion }, headers });
    if (!r.ok()) left.push(label);
  };
  for (const h of ((await (await api.get('/api/holidays')).json()) as Row[]).filter(
    (h) => h.name === HOLIDAY,
  )) {
    await del(`/api/holidays/${h.id}`, h, `holiday ${h.name}`);
  }
  for (const role of ((await (await api.get('/api/roles')).json()) as Row[]).filter(
    (r) => r.name === ROLE,
  )) {
    const found = await api.get('/api/users/query', {
      params: { roleId: role.id, pageIndex: 0, pageSize: 50 },
    });
    for (const user of ((await found.json()) as { items: Row[] }).items) {
      await del(`/api/users/${user.id}`, user, `user #${user.id}`);
    }
    await del(`/api/roles/${role.id}`, role, `role ${role.name}`);
  }
  return left;
}

test.afterAll(async ({ playwright }, testInfo) => {
  if (!leftovers) return;
  const api = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: SESSION_FILE,
  });
  const left = await removeLeftovers(api);
  await api.dispose();
  if (left.length) console.warn(`Cross-module records of ${RUN_ID} left behind:`, left);
});

// ---- Helpers -------------------------------------------------------------------------------

/** Mondays (yyyy-MM-dd) from March to October of next year, in a shuffled order. */
function mondaysNextYear(): string[] {
  const year = new Date().getFullYear() + 1;
  const days: string[] = [];
  for (
    let d = new Date(Date.UTC(year, 2, 1));
    d.getUTCMonth() < 10;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    if (d.getUTCDay() === 1) days.push(d.toISOString().slice(0, 10));
  }
  return days.sort(() => Math.random() - 0.5);
}

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Opens a new annual leave request for EMP006 from `from` to `to`, reads the working days the
 * form counts, and closes the form without saving.
 */
async function leaveDays(page: Page, from: string, to: string): Promise<number> {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', EMPLOYEE);
  await dialog(page)
    .getByRole('radio', { name: /^Annual leave/i })
    .click();
  await dialog(page).getByLabel('First day').fill(from);
  await dialog(page).getByLabel('Last day').fill(to);
  const days = dialog(page).locator('.summary strong');
  await expect(days).toBeVisible();
  const count = Number((await days.innerText()).trim());
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  // A changed form asks before it is closed.
  if (
    await alertDialog(page)
      .isVisible()
      .catch(() => false)
  ) {
    await alertDialog(page)
      .getByRole('button', { name: /Discard/ })
      .click();
  }
  await expect(dialog(page)).toHaveCount(0);
  return count;
}

/** The holiday calendar on the year of `date`. */
async function openHolidayYear(page: Page, date: string) {
  await page.goto('/attendance/holidays');
  await loaded(page);
  if (date.slice(0, 4) !== String(new Date().getFullYear())) {
    await page.getByRole('button', { name: 'Next year' }).click();
  }
}

const holidayRow = (page: Page) => page.locator('button.row').filter({ hasText: HOLIDAY });

async function signInAs(browser: Browser, baseURL: string, email: string, password: string) {
  // A context made in a test takes the project's options, HR's saved session included: start empty.
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await blockWebFonts(page);
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  return { context, page };
}

// ---- Tests ---------------------------------------------------------------------------------

test(
  'X-RS-01: a company holiday takes a day off a leave request that spans it',
  flow(
    'X-RS-01',
    'Leave is counted in working days: weekends and holidays inside a request are not taken from ' +
      'the balance. When HR adds a company holiday in the attendance holiday calendar, a leave ' +
      'request over that week counts one day less at once; when the holiday is removed, the day ' +
      'counts again. The leave form is only read, never saved.',
  ),
  async ({ page }) => {
    let monday = '';
    let wednesday = '';

    await step('HR finds a Monday-to-Friday week of next year with no holiday', async () => {
      for (const candidate of mondaysNextYear().slice(0, 6)) {
        if ((await leaveDays(page, candidate, addDays(candidate, 4))) === 5) {
          monday = candidate;
          break;
        }
      }
      expect(monday, 'a week of five working days').not.toBe('');
      wednesday = addDays(monday, 2);
    });

    await step(`HR adds the company holiday "${HOLIDAY}" on Wednesday ${wednesday}`, async () => {
      leftovers = true;
      await openHolidayYear(page, wednesday);
      await page.getByRole('button', { name: 'Add holiday' }).click();
      await dialogFocused(page);
      await dialog(page).getByLabel('Holiday name').fill(HOLIDAY);
      await dialog(page)
        .getByRole('radio', { name: /Company holiday/ })
        .check();
      await dialog(page).getByRole('textbox', { name: 'Date', exact: true }).fill(wednesday);
      await dialog(page).getByRole('button', { name: 'Create holiday' }).click();
      await expect(page.getByText(`Holiday "${HOLIDAY}" created successfully.`)).toBeVisible();
    });

    // X-18
    await step('The same leave request now counts 4 days', async () => {
      expect(await leaveDays(page, monday, addDays(monday, 4))).toBe(4);
    });

    await step('HR removes the holiday; the request counts 5 days again', async () => {
      await openHolidayYear(page, wednesday);
      await holidayRow(page).click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Holiday "${HOLIDAY}" deleted.`).first()).toBeVisible();
      leftovers = false;
      expect(await leaveDays(page, monday, addDays(monday, 4))).toBe(5);
    });
  },
);

test(
  'X-RS-02: a role shows its users only what it grants, and the server refuses the rest',
  flow(
    'X-RS-02',
    'What a user may see and do comes from their role, module by module and action by action. ' +
      'HR creates a role that may only view Recruitment and the dashboard, and an account with ' +
      'that role. Signed in as that user, the sidebar shows Recruitment but no Employees, Payroll ' +
      'or Settings; opening the employee list by its address leads to "no access"; the job ' +
      'openings list offers no Add button; and a create request sent to the API directly is ' +
      'refused, because the server checks every request, not the screen. HR then deletes the ' +
      'account and the role.',
  ),
  async ({ page, browser }, testInfo) => {
    test.slow();
    const password = randomBytes(18).toString('base64url');
    let person = '';
    let email = '';
    let ownOpenings = 0;
    const box = (label: string) => page.getByRole('checkbox', { name: label, exact: true });

    await step(
      `HR creates the role "${ROLE}" with Recruitment View and Dashboard View`,
      async () => {
        leftovers = true;
        await page.goto('/settings/roles');
        await listLoaded(page);
        await openDialog(page, 'Add role');
        await dialog(page).getByLabel('Role name').fill(ROLE);
        await dialog(page).getByRole('button', { name: 'Create role' }).click();
        await expect(page.getByText(`Role "${ROLE}" created successfully.`)).toBeVisible();
        await rowMenu(await findRow(page, ROLE_SEARCH, ROLE), 'Edit permissions');
        await loaded(page);
        await box('Recruitment View').check();
        await box('Dashboard View').check();
        await page.getByRole('button', { name: 'Save permissions' }).click();
        await expect(page.getByText(`Permissions of ${ROLE} saved.`)).toBeVisible();
      },
    );

    await step('HR gives a current employee an account with that role', async () => {
      await page.goto('/settings/users');
      await listLoaded(page);
      await openDialog(page, 'Add user');
      await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
      const first = page.getByRole('option').first();
      await expect(first).toBeVisible();
      person = (await first.innerText()).trim().replace(/\s*\(EMP\d+\)$/, '');
      await first.click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await chooseInDialog(page, 'Role', ROLE);
      // A throwaway password, generated for this run and never printed; the account is deleted below.
      await dialog(page).getByLabel('Initial password').fill(password);
      await dialog(page).getByRole('button', { name: 'Create user' }).click();
      await expect(page.getByText(`User "${person}" created successfully.`)).toBeVisible();
      const found = await page.request.get('/api/users/query', {
        params: { search: person, pageIndex: 0, pageSize: 5 },
      });
      const account = (
        (await found.json()) as {
          items: { email: string; displayName: string; employeeId: number }[];
        }
      ).items.find((u) => u.displayName === person)!;
      email = account.email;
      // The openings this employee is hiring manager of: all a View-only role may see.
      const managed = await page.request.get('/api/job-openings/query', {
        params: { hiringManagerId: account.employeeId, pageIndex: 0, pageSize: 1 },
      });
      ownOpenings = ((await managed.json()) as { total: number }).total;
    });

    const signedIn = await signInAs(browser, testInfo.project.use.baseURL!, email, password);
    const user = signedIn.page;
    try {
      // X-11
      await step(`${person} signs in; the sidebar shows only Recruitment`, async () => {
        const nav = user.getByRole('navigation', { name: 'Main navigation' });
        await expect(nav.getByText('Recruitment', { exact: true })).toBeVisible();
        for (const group of ['Employees', 'Payroll', 'Settings']) {
          await expect(nav.getByText(group, { exact: true })).toHaveCount(0);
        }
      });

      // X-12
      await step('The employee list, opened by its address, says there is no access', async () => {
        await user.goto('/employees/list');
        await expect(user).toHaveURL(/\/forbidden$/);
        await expect(user.getByText('You do not have access to this page')).toBeVisible();
      });

      // X-13
      // X-13, and "HR all, managers own" (Security/RecruitmentScope.cs)
      await step(
        'Job openings: only those the user is hiring manager of, and no Add button',
        async () => {
          await user.goto('/recruitment/job-openings');
          await loaded(user);
          await expect(user.getByRole('heading', { name: 'Job openings', level: 1 })).toBeVisible();
          if (ownOpenings === 0) {
            await expect(user.getByText('No job opening records found')).toBeVisible();
          } else {
            await expect(rows(user)).toHaveCount(Math.min(ownOpenings, 10));
          }
          const seen = await user.request.get('/api/job-openings/query', {
            params: { pageIndex: 0, pageSize: 1 },
          });
          expect(((await seen.json()) as { total: number }).total).toBe(ownOpenings);
          await expect(user.getByRole('button', { name: 'Add job opening' })).toHaveCount(0);
        },
      );

      // X-17
      await step('A create request sent to the API directly is refused (403)', async () => {
        const xsrf = (await signedIn.context.cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value;
        const response = await user.request.post('/api/job-openings', {
          data: {},
          headers: { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') },
        });
        expect(response.status()).toBe(403);
      });
    } finally {
      await signedIn.context.close();
    }

    await step(`HR deletes the account of ${person}, then the role`, async () => {
      await page.goto('/settings/users');
      await listLoaded(page);
      await rowMenu(await findRow(page, USER_SEARCH, person), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`User "${person}" deleted.`)).toBeVisible();
      await page.goto('/settings/roles');
      await listLoaded(page);
      await rowMenu(await findRow(page, ROLE_SEARCH, ROLE), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Role "${ROLE}" deleted.`)).toBeVisible();
      leftovers = false;
    });
  },
);
