import { APIRequestContext, Browser, expect, Locator, Page, test } from '@playwright/test';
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
import {
  moduleLink,
  openPage,
  printCurrentView,
  printedOrganization,
  stubPrint,
} from './list-layout-b';
import { SESSION_FILE } from './session';

/**
 * Settings flows on the real system (UI → API → local database), signed in as Su Myat Noe (EMP002,
 * HR Administrator). Settings decide who may do what, so these tests only ever change records they
 * create themselves: custom roles named with the run id (RS-...), their permissions, and user
 * accounts for those roles. The built-in roles, the HR Administrator permissions and Su Myat Noe's own
 * account are only read: a refused change to them is checked on the screen (the action is not
 * offered or the matrix is locked) and never sent, because a server that accepted it would lock
 * the administrator out. General settings are changed and put back to the values the test found.
 *
 * Some tests sign in as their own test account in a second, empty browser, with a throwaway
 * password generated for the run (never printed). The sign-in limit of the API is 10 attempts per
 * minute from one address; the whole file uses 9.
 *
 * Nothing stays in the database apart from app.ActivityLog entries: the users and the roles are
 * deleted, and the general settings get their old values back (a new row version). A safety net
 * (afterAll) does the same through the API when a test stopped half-way. Outside the database, the
 * password reset of SET-RS-05 leaves one mail file in the API's App_Data/dev-mail folder (its link
 * belongs to an account that is deleted at the end of the test).
 *
 * The screens: Users and Roles are lists whose rows open their details on a click; Edit, Delete
 * and the extra actions sit in the row menu, and add and edit happen in a dialog. Permissions is a
 * matrix of checkboxes per role. General settings is a form with Reset and Save settings.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 11 (SET-..) where one exists.
 */

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

const ME = 'Su Myat Noe';
const ROLE = `RS Role ${RUN_ID}`;
const USER_ROLE = `RS Users ${RUN_ID}`;
const ACCESS_ROLE = `RS Access ${RUN_ID}`;
const RESET_ROLE = `RS Reset ${RUN_ID}`;
const ROLE_SEARCH = /Search roles/;
const USER_SEARCH = /Search by name or email/;
const STILL_HELD = '1 active user(s) still have this role. Move them to another role first.';
/** The one answer to every refused sign-in (AUTH-14, AUTH-16): it never says why. */
const SIGN_IN_FAILED = 'Sign-in failed. Check your details or contact your administrator.';

// ---- Safety net ----------------------------------------------------------------------------

interface GeneralSettings {
  organizationName: string;
  contactEmail: string;
  timezone: string;
  dateFormat: string;
  currencyCode: string;
  fiscalYearStartMonth: number;
  emailNotifications: boolean;
  weeklyDigest: boolean;
  rowVersion: string;
}

/** The general settings as the first test found them, put back by the safety net if needed. */
let originalSettings: GeneralSettings | null = null;
let leftovers = false;

async function xsrfHeaders(api: APIRequestContext) {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  return { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
}

/**
 * Removes through the API what a failed test left: users holding this run's roles, then the
 * roles, and puts the general settings back. Only records of this run are touched.
 */
async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const headers = await xsrfHeaders(api);
  const left: string[] = [];
  const roles = (await (await api.get('/api/roles')).json()) as {
    id: number;
    name: string;
    rowVersion: string;
  }[];
  for (const role of roles.filter((r) => r.name.includes(RUN_ID))) {
    // Users are read in pages only (the list carries email addresses): those holding this role.
    const found = await api.get('/api/users/query', {
      params: { roleId: role.id, pageIndex: 0, pageSize: 50 },
    });
    const users = (
      (await found.json()) as {
        items: { id: number; roleId: number; displayName: string; rowVersion: string }[];
      }
    ).items;
    for (const user of users.filter((u) => u.roleId === role.id)) {
      const deleted = await api.delete(`/api/users/${user.id}`, {
        data: { rowVersion: user.rowVersion },
        headers,
      });
      if (!deleted.ok()) left.push(`user ${user.displayName}`);
    }
    const deleted = await api.delete(`/api/roles/${role.id}`, {
      data: { rowVersion: role.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`role ${role.name}`);
  }
  if (originalSettings) {
    const now = (await (await api.get('/api/general-settings')).json()) as GeneralSettings;
    // Every field: SET-RS-06 changes the date format, SET-RS-01 the organization name.
    const values = (s: GeneralSettings) => JSON.stringify({ ...s, rowVersion: '' });
    if (values(now) !== values(originalSettings)) {
      const put = await api.put('/api/general-settings', {
        data: { ...originalSettings, rowVersion: now.rowVersion },
        headers,
      });
      if (!put.ok()) left.push('general settings');
    }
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
  if (left.length) console.warn(`Settings records of ${RUN_ID} left behind:`, left);
});

// ---- Helpers -------------------------------------------------------------------------------

/** Opens a list and waits for its rows. */
async function openList(page: Page, path: string) {
  await page.goto(path);
  await listLoaded(page);
}

/**
 * Opens a row's action menu, checks that it offers `present` and none of `absent`, and closes it
 * again. Nothing is clicked, so nothing is sent.
 */
async function expectMenu(page: Page, row: Locator, present: string, absent: string[]) {
  await row.getByRole('button', { name: /^Actions for/ }).click();
  await expect(page.getByRole('menuitem', { name: present, exact: true })).toBeVisible();
  for (const name of absent) {
    await expect(page.getByRole('menuitem', { name, exact: true })).toHaveCount(0);
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Escapes text for use inside a regular expression. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The error banner of the add / edit dialog (field errors sit under their fields). */
const formBanner = (page: Page) => dialog(page).locator('.form-banner');

async function createRole(page: Page, name: string, description: string) {
  await openList(page, '/settings/roles');
  await openDialog(page, 'Add role');
  await dialog(page).getByLabel('Role name').fill(name);
  await dialog(page).getByLabel('Description').fill(description);
  await dialog(page).getByRole('button', { name: 'Create role' }).click();
  await expect(page.getByText(`Role "${name}" created successfully.`)).toBeVisible();
}

/** Deletes a list row after confirming: Cancel first keeps it when `cancelFirst` is set. */
async function deleteRow(
  page: Page,
  search: RegExp,
  text: string,
  message: string,
  cancelFirst = false,
) {
  if (cancelFirst) {
    await rowMenu(await findRow(page, search, text), 'Delete');
    await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(alertDialog(page)).toHaveCount(0);
    await expect(await findRow(page, search, text)).toBeVisible();
  }
  await rowMenu(await findRow(page, search, text), 'Delete');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(message)).toBeVisible();
  await page.getByRole('searchbox', { name: search }).fill(text);
  await expect(rows(page).filter({ hasText: text })).toHaveCount(0, { timeout: 15_000 });
}

const checkbox = (page: Page, label: string) =>
  page.getByRole('checkbox', { name: label, exact: true });

/** Creates a custom role that may only view the dashboard, so its users land on /dashboard. */
async function createDashboardRole(page: Page, name: string) {
  await createRole(page, name, 'Fictional role of a real-system test run.');
  await rowMenu(await findRow(page, ROLE_SEARCH, name), 'Edit permissions');
  await expect(page).toHaveURL(/\/settings\/permissions\?role=\d+/);
  await loaded(page);
  await checkbox(page, 'Dashboard View').check();
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText(`Permissions of ${name} saved.`)).toBeVisible();
}

interface Account {
  id: number;
  displayName: string;
  email: string;
  status: string;
  rowVersion: string;
}

/** The account of `person` as the API has it now (the list is read in pages only). */
async function readAccount(page: Page, person: string): Promise<Account> {
  const found = await page.request.get('/api/users/query', {
    params: { search: person, pageIndex: 0, pageSize: 5 },
  });
  expect(found.ok()).toBe(true);
  const account = ((await found.json()) as { items: Account[] }).items.find(
    (u) => u.displayName === person,
  );
  expect(account, `the account of ${person}`).toBeTruthy();
  return account!;
}

/**
 * Gives the first current employee without an account a new account with `role` and the given
 * initial password, and returns the employee's name.
 */
async function createAccount(page: Page, role: string, password: string): Promise<string> {
  await openList(page, '/settings/users');
  await openDialog(page, 'Add user');
  await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
  const first = page.getByRole('option').first();
  await expect(first).toBeVisible();
  const person = (await first.innerText()).trim().replace(/\s*\(EMP\d+\)$/, '');
  await first.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await chooseInDialog(page, 'Role', role);
  // A throwaway password, generated for this run and never printed; the account is deleted below.
  await dialog(page).getByLabel('Initial password').fill(password);
  await dialog(page).getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByText(`User "${person}" created successfully.`)).toBeVisible();
  return person;
}

/** Opens the user's Edit dialog, sets the status and saves. The caller checks the answer. */
async function saveUserStatus(page: Page, person: string, status: 'Active' | 'Inactive') {
  await openList(page, '/settings/users');
  await rowMenu(await findRow(page, USER_SEARCH, person), 'Edit');
  await dialogFocused(page);
  await chooseInDialog(page, 'Status', status);
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
}

/** Chooses Send password reset on the user's row and confirms with Send email. */
async function sendPasswordReset(page: Page, person: string) {
  await rowMenu(await findRow(page, USER_SEARCH, person), 'Send password reset');
  await expect(dialog(page)).toContainText(`Send a password reset email to ${person}?`);
  await dialog(page).getByRole('button', { name: 'Send email' }).click();
  await expect(dialog(page)).toHaveCount(0);
}

/** A second, empty browser (no saved session) on the sign-in page. */
async function signInPage(browser: Browser, baseURL: string) {
  // A context made in a test takes the project's options, HR's saved session included: start empty.
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await blockWebFonts(page);
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  return { context, page };
}

/** Signs in on the sign-in page and returns the HTTP status of the API's answer. */
async function signIn(page: Page, email: string, password: string): Promise<number> {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  const answer = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/auth/login',
  );
  await page.getByRole('button', { name: 'Sign in' }).click();
  return (await answer).status();
}

/** A refused sign-in: 401 from the API, the one generic text, and still on the sign-in page. */
async function expectSignInRefused(page: Page, email: string, password: string) {
  expect(await signIn(page, email, password), 'the API refuses the sign-in').toBe(401);
  await expect(page.getByRole('alert')).toContainText(SIGN_IN_FAILED);
  await expect(page).toHaveURL(/\/login/);
}

/** A date as each Date format option shows it. */
const DATE_PATTERN: Record<string, RegExp> = {
  'yyyy-MM-dd': /\d{4}-\d{2}-\d{2}/,
  'dd/MM/yyyy': /\d{2}\/\d{2}\/\d{4}/,
  'MM/dd/yyyy': /\d{2}\/\d{2}\/\d{4}/,
  'dd MMM yyyy': /\d{2} [A-Z][a-z]{2} \d{4}/,
};

/** Opens a page of a module: the module in the ribbon, then the page in its sidebar. */
async function openMenuLink(page: Page, module: string, link: string) {
  await openPage(page, module, link);
}

// ---- Tests ---------------------------------------------------------------------------------

test(
  'SET-RS-01: general settings are checked, reset, saved and put back',
  flow(
    'SET-RS-01',
    'HR keeps the organization-wide preferences: the organization name, the contact email, the ' +
      'time zone, the date format and the currency. The form refuses an empty name, an email ' +
      'without "@" and a currency that is not three capital letters, and sends nothing until ' +
      'they are fixed. Reset brings back the saved values. A saved change is kept on the server ' +
      'and shown at once, for example the organization name in the app. The test then puts the ' +
      'name back to what it found.',
  ),
  async ({ page }) => {
    const name = page.getByLabel('Organization name');
    const save = page.getByRole('button', { name: 'Save settings' });
    const reset = page.getByRole('button', { name: 'Reset', exact: true });
    let original = '';

    // SET-22
    await step('HR opens General settings; nothing to save or reset yet', async () => {
      await stubPrint(page);
      await page.goto('/settings/general');
      await loaded(page);
      await expect(name).not.toHaveValue('');
      original = await name.inputValue();
      originalSettings = (await (
        await page.request.get('/api/general-settings')
      ).json()) as GeneralSettings;
      await expect(save).toBeDisabled();
      await expect(reset).toBeDisabled();
    });

    // SET-02, SET-03
    await step('An empty name, a bad email and a lower-case currency are refused', async () => {
      const writes: string[] = [];
      page.on('request', (r) => {
        if (r.url().includes('/api/general-settings') && r.method() !== 'GET') writes.push(r.url());
      });
      await name.fill('');
      await page.getByLabel('Contact email').fill('hr-at-example');
      await page.getByLabel('Currency code').fill('mmk');
      await save.click();
      await expect(page.getByText('This field is required.')).toBeVisible();
      await expect(page.getByText('Enter a valid email address.')).toBeVisible();
      await expect(page.getByText('Use three capital letters, e.g. MMK.')).toBeVisible();
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });

    // SET-04
    await step('Reset brings back the saved values', async () => {
      await reset.click();
      await expect(name).toHaveValue(original);
      await expect(page.getByLabel('Currency code')).toHaveValue(originalSettings!.currencyCode);
      await expect(reset).toBeDisabled();
      await expect(save).toBeDisabled();
    });

    const changed = `APEX Group ${RUN_ID}`;
    // SET-22, SET-39, SET-41
    await step(`HR saves the organization name "${changed}"`, async () => {
      leftovers = true;
      await name.fill(changed);
      await save.click();
      await expect(page.getByText('General settings saved.')).toBeVisible();
      await expect(save).toBeDisabled();
    });

    await step(
      'Printed pages carry the new name at once (the shell no longer shows it)',
      async () => {
        // The list workspace redesign removed the organization name from the shell: the header of a
        // printed page is where the app shows it outside the form. Print the Users list, in the app.
        await openMenuLink(page, 'Settings', 'Users');
        await expect(page).toHaveURL(/\/settings\/users$/);
        await listLoaded(page);
        await printCurrentView(page);
        await expect(printedOrganization(page)).toHaveText(changed);
      },
    );

    await step('The name is kept on the server: a reload shows it again', async () => {
      await openMenuLink(page, 'Settings', 'General Settings');
      await expect(page).toHaveURL(/\/settings\/general$/);
      await page.reload();
      await loaded(page);
      await expect(name).toHaveValue(changed);
    });

    await step(`HR puts the name back to "${original}"`, async () => {
      await name.fill(original);
      await save.click();
      await expect(page.getByText('General settings saved.')).toBeVisible();
      await expect(name).toHaveValue(original);
      leftovers = false;
    });
  },
);

test(
  'SET-RS-02: a custom role is created, its permissions need View, and it is deleted',
  flow(
    'SET-RS-02',
    'Roles group users, and a role grants permissions module by module. The built-in roles ' +
      'cannot be deleted, and HR Administrator always has every permission, so its matrix is ' +
      'locked. HR creates a custom role; a second role with the same name is refused. In the ' +
      'permission matrix every grant needs View: granting Create also grants View, and removing ' +
      'View removes the rest of that module. Saved grants are kept on the server; Reset undoes ' +
      'unsaved changes. A role nobody holds is deleted after HR confirms.',
  ),
  async ({ page }) => {
    // SET-14 (read only: the action is not offered, nothing is sent)
    await step('HR Administrator is built-in and offers no Delete', async () => {
      await openList(page, '/settings/roles');
      const admin = await findRow(page, ROLE_SEARCH, 'HR Administrator');
      await expect(admin).toContainText('Built-in');
      await expectMenu(page, admin, 'Edit permissions', ['Delete']);
    });

    // SET-16
    await step(`HR creates the role "${ROLE}"`, async () => {
      leftovers = true;
      await createRole(page, ROLE, 'Fictional role of a real-system test run.');
      const row = await findRow(page, ROLE_SEARCH, ROLE);
      await expect(row).toContainText('Custom');
      await expect(row).toContainText('Active');
    });

    await step('A second role with the same name is refused', async () => {
      await openDialog(page, 'Add role');
      await dialog(page).getByLabel('Role name').fill(ROLE);
      await dialog(page).getByRole('button', { name: 'Create role' }).click();
      await expect(formBanner(page)).toContainText(`Role name "${ROLE}" already exists.`);
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await page.getByRole('searchbox', { name: ROLE_SEARCH }).fill(ROLE);
      await expect(rows(page)).toHaveCount(1);
    });

    const box = (label: string) => page.getByRole('checkbox', { name: label, exact: true });

    // SET-18
    await step('Granting Create on Recruitment also grants View', async () => {
      await rowMenu(await findRow(page, ROLE_SEARCH, ROLE), 'Edit permissions');
      await expect(page).toHaveURL(/\/settings\/permissions\?role=\d+/);
      await loaded(page);
      await expect(box('Recruitment View')).not.toBeChecked();
      await box('Recruitment Create').check();
      await expect(box('Recruitment View')).toBeChecked();
    });

    await step('Removing View removes the other grants of the module', async () => {
      await box('Recruitment View').uncheck();
      await expect(box('Recruitment Create')).not.toBeChecked();
    });

    // SET-19
    await step('HR grants Recruitment View and Create, and Dashboard View, and saves', async () => {
      await box('Recruitment Create').check();
      await box('Dashboard View').check();
      await page.getByRole('button', { name: 'Save permissions' }).click();
      await expect(page.getByText(`Permissions of ${ROLE} saved.`)).toBeVisible();
    });

    await step('The grants are kept on the server: a reload shows them again', async () => {
      await page.reload();
      await loaded(page);
      await expect(box('Recruitment View')).toBeChecked();
      await expect(box('Recruitment Create')).toBeChecked();
      await expect(box('Dashboard View')).toBeChecked();
    });

    await step('An unsaved change is undone by Reset', async () => {
      const reset = page.getByRole('button', { name: 'Reset', exact: true });
      await box('Dashboard View').uncheck();
      await expect(reset).toBeEnabled();
      await reset.click();
      await expect(box('Dashboard View')).toBeChecked();
      await expect(reset).toBeDisabled();
    });

    // SET-17 (read only: the matrix is locked, nothing is sent)
    await step('The HR Administrator matrix is locked', async () => {
      await openSelect(page.getByRole('combobox', { name: 'Role' }));
      await page.getByRole('option', { name: 'HR Administrator', exact: true }).click();
      await expect(page.getByText(/always has full access/)).toBeVisible();
      await expect(box('Payroll Approve')).toBeDisabled();
      await expect(box('Payroll Approve')).toBeChecked();
    });

    await step(`HR deletes "${ROLE}": Cancel keeps it, confirming removes it`, async () => {
      await openList(page, '/settings/roles');
      await deleteRow(page, ROLE_SEARCH, ROLE, `Role "${ROLE}" deleted.`, true);
      leftovers = false;
    });
  },
);

test(
  'SET-RS-03: a user account is created for a current employee; a role in use is protected',
  flow(
    'SET-RS-03',
    'A user account belongs to one current employee: its name and email come from the employee ' +
      'record, and an employee who has left or already has an account is not offered. The ' +
      'account starts with an initial password that HR hands over in person. An administrator ' +
      'cannot delete their own account or send themselves a password reset. A role cannot be ' +
      'switched off while an active user holds it, and cannot be deleted while any user holds ' +
      'it. The test account is deleted after HR confirms, and then its role.',
  ),
  async ({ page }) => {
    let person = '';

    await step(`HR creates the role "${USER_ROLE}" for the new account (set-up)`, async () => {
      leftovers = true;
      await createRole(page, USER_ROLE, 'Fictional role of a real-system test run.');
    });

    // SET-10, SET-34 (read only: the actions are not offered on her own row)
    await step(`${ME} cannot delete her own account or reset her own password`, async () => {
      await openList(page, '/settings/users');
      const own = await findRow(page, USER_SEARCH, ME);
      await expect(own).toContainText('HR Administrator');
      await expectMenu(page, own, 'Edit', ['Delete', 'Send password reset']);
      await page.getByRole('searchbox', { name: USER_SEARCH }).fill('');
    });

    await step('Create on the empty form shows what is missing', async () => {
      await openDialog(page, 'Add user');
      await dialog(page).getByRole('button', { name: 'Create user' }).click();
      await expect(formBanner(page)).toContainText('Please correct the highlighted fields.');
      await expect(
        dialog(page)
          .getByText(/required/i)
          .first(),
      ).toBeVisible();
    });

    // SET-07, SET-08
    await step(
      `Only current employees without an account are offered (not ${ME}, not EMP044)`,
      async () => {
        await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
        const offered = page.getByRole('option');
        await expect(offered.first()).toBeVisible();
        const labels = await offered.allInnerTexts();
        expect(
          labels.some((l) => l.includes('(EMP002)')),
          `${ME} has an account`,
        ).toBe(false);
        // The list rows carry the exit date (fixed 2026-11-28; before, API mode offered leavers).
        expect(
          labels.some((l) => l.includes('(EMP044)')),
          'EMP044 has left (exit date 2026-06-15)',
        ).toBe(false);
        person = labels[0].trim().replace(/\s*\(EMP\d+\)$/, '');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('listbox')).toHaveCount(0);
        await chooseInDialog(page, 'Role', USER_ROLE);
        // A throwaway password, generated for this run and never printed; the account is deleted below.
        await dialog(page)
          .getByLabel('Initial password')
          .fill(randomBytes(18).toString('base64url'));
      },
    );

    // SET-06
    await step(`HR creates the account for ${person}, a current employee, and saves`, async () => {
      await chooseInDialog(page, 'Employee', new RegExp(`^${escape(person)} \\(EMP\\d+\\)$`));
      await dialog(page).getByRole('button', { name: 'Create user' }).click();
      await expect(page.getByText(`User "${person}" created successfully.`)).toBeVisible();
      const row = await findRow(page, USER_SEARCH, person);
      await expect(row).toContainText(USER_ROLE);
      await expect(row).toContainText('Active');
    });

    await step('The employee is no longer offered for a second account', async () => {
      await page.getByRole('searchbox', { name: USER_SEARCH }).fill('');
      await openDialog(page, 'Add user');
      await openSelect(dialog(page).getByRole('combobox', { name: 'Employee' }));
      await expect(page.getByRole('option').first()).toBeVisible();
      await expect(page.getByRole('option', { name: new RegExp(`^${person} \\(EMP`) })).toHaveCount(
        0,
      );
      await page.keyboard.press('Escape');
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    // SET-15, SET-27
    await step(
      'The role held by the active account cannot be switched off or deleted',
      async () => {
        await openList(page, '/settings/roles');
        const row = await findRow(page, ROLE_SEARCH, USER_ROLE);
        await expect(row.getByRole('cell').filter({ hasText: /^1$/ })).toHaveCount(1);
        await expectMenu(page, row, 'Edit', ['Delete']);
        await rowMenu(row, 'Edit');
        await dialogFocused(page);
        await chooseInDialog(page, 'Status', 'Inactive');
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await expect(formBanner(page)).toContainText(STILL_HELD);
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(await findRow(page, ROLE_SEARCH, USER_ROLE)).toContainText('Active');
      },
    );

    await step(`HR deletes the account of ${person} after confirming`, async () => {
      await openList(page, '/settings/users');
      await deleteRow(page, USER_SEARCH, person, `User "${person}" deleted.`);
    });

    await step(`Nobody holds "${USER_ROLE}" any more, so HR deletes it`, async () => {
      await openList(page, '/settings/roles');
      const row = await findRow(page, ROLE_SEARCH, USER_ROLE);
      await expect(row.getByRole('cell').filter({ hasText: /^0$/ })).toHaveCount(1);
      await deleteRow(page, ROLE_SEARCH, USER_ROLE, `Role "${USER_ROLE}" deleted.`);
      leftovers = false;
    });
  },
);

test(
  'SET-RS-04: a switched-off account loses its open session and its sign-in; its role then follows',
  flow(
    'SET-RS-04',
    'A user sees only what the role grants, and the server checks the account on every request. ' +
      'HR creates a role that may only view the dashboard, and an account for a current employee. ' +
      'The account is linked to its employee at creation, so it is never offered "Link to ' +
      'employee", and a link request sent to the API is refused. Signed in as that user in a ' +
      'second browser, Settings is not in the sidebar, its address leads to "no access", and the ' +
      'app does not even ask for the general settings. When HR switches the account off, the ' +
      'open session ends at its next request, and signing in again is refused with the same ' +
      'text as a wrong password. A switched-off account gets no password reset. Once no active ' +
      'user holds the role, HR can switch the role off, and the account cannot be switched on ' +
      'again while its role is off. HR then deletes the account and the role after confirming.',
  ),
  async ({ page, browser }, testInfo) => {
    test.slow();
    const password = randomBytes(18).toString('base64url');
    let person = '';
    let email = '';

    await step(`HR creates the role "${ACCESS_ROLE}" with Dashboard View only`, async () => {
      leftovers = true;
      await createDashboardRole(page, ACCESS_ROLE);
    });

    // SET-06
    await step('HR gives a current employee an account with that role', async () => {
      person = await createAccount(page, ACCESS_ROLE, password);
      email = (await readAccount(page, person)).email;
      const row = await findRow(page, USER_SEARCH, person);
      await expect(row).toContainText(ACCESS_ROLE);
      await expect(row).toContainText(/EMP\d+/);
      await expect(row).toContainText('Active');
    });

    // SET-51
    await step(
      'A linked account offers no "Link to employee", and the API refuses it',
      async () => {
        const row = await findRow(page, USER_SEARCH, person);
        await expectMenu(page, row, 'Edit', ['Link to employee']);
        const account = await readAccount(page, person);
        const xsrf = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value;
        const linked = await page.request.post(`/api/users/${account.id}/link-employee`, {
          data: { rowVersion: account.rowVersion },
          headers: { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') },
        });
        expect(linked.status()).toBe(409);
        expect(((await linked.json()) as { detail?: string }).detail).toBe(
          'This account is already linked to an employee.',
        );
      },
    );

    const second = await signInPage(browser, testInfo.project.use.baseURL!);
    const user = second.page;
    try {
      const settingsCalls: string[] = [];
      user.on('request', (r) => {
        if (new URL(r.url()).pathname.startsWith('/api/general-settings'))
          settingsCalls.push(r.url());
      });

      await step(`${person} signs in in a second browser and lands on the dashboard`, async () => {
        expect(await signIn(user, email, password)).toBe(200);
        await expect(user).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
        await loaded(user);
      });

      // SET-23, SET-42
      await step(
        'Settings is not offered: no ribbon entry, and its address says no access',
        async () => {
          await expect(moduleLink(user, 'Dashboard')).toBeVisible();
          await expect(moduleLink(user, 'Settings')).toHaveCount(0);
          await user.goto('/settings/general');
          await expect(user).toHaveURL(/\/forbidden$/);
          await expect(user.getByText('You do not have access to this page')).toBeVisible();
          expect(settingsCalls, 'no request for the general settings').toEqual([]);
        },
      );

      await step('The open session can read the dashboard (before HR acts)', async () => {
        expect((await user.request.get('/api/dashboard/summary')).status()).toBe(200);
      });

      await step(`HR switches the account of ${person} off`, async () => {
        await saveUserStatus(page, person, 'Inactive');
        await expect(page.getByText(`User "${person}" updated successfully.`)).toBeVisible();
        await expect(await findRow(page, USER_SEARCH, person)).toContainText('Inactive');
      });

      // AUTH-27
      await step('The open session ends at its next request and returns to sign-in', async () => {
        expect((await user.request.get('/api/dashboard/summary')).status()).toBe(401);
        await user
          .getByRole('navigation', { name: 'Main navigation' })
          .getByRole('link', { name: 'Dashboard', exact: true })
          .click();
        await expect(user).toHaveURL(/\/login\?returnUrl=/, { timeout: 15_000 });
      });

      // AUTH-16
      await step(
        'Signing in again with the right password is refused, without a reason',
        async () => {
          await expectSignInRefused(user, email, password);
        },
      );
    } finally {
      await second.context.close();
    }

    // SET-31 (a)
    await step('A switched-off account gets no password reset', async () => {
      await sendPasswordReset(page, person);
      await expect(
        page.getByText('Activate the account before sending a password reset.'),
      ).toBeVisible();
    });

    // SET-27
    await step(
      `No active user holds "${ACCESS_ROLE}" any more, so HR switches it off`,
      async () => {
        await openList(page, '/settings/roles');
        await rowMenu(await findRow(page, ROLE_SEARCH, ACCESS_ROLE), 'Edit');
        await dialogFocused(page);
        await chooseInDialog(page, 'Status', 'Inactive');
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText(`Role "${ACCESS_ROLE}" updated successfully.`)).toBeVisible();
        await expect(await findRow(page, ROLE_SEARCH, ACCESS_ROLE)).toContainText('Inactive');
      },
    );

    // SET-27
    await step('The account cannot be switched on again while its role is off', async () => {
      const activate = page.waitForResponse(
        (r) => r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/activate'),
      );
      await saveUserStatus(page, person, 'Active');
      expect((await activate).status()).toBe(400);
      await expect(dialog(page).getByText('Choose an active role.').first()).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(await findRow(page, USER_SEARCH, person)).toContainText('Inactive');
    });

    await step(`HR deletes the account of ${person} after confirming, then the role`, async () => {
      await deleteRow(page, USER_SEARCH, person, `User "${person}" deleted.`);
      await openList(page, '/settings/roles');
      await deleteRow(page, ROLE_SEARCH, ACCESS_ROLE, `Role "${ACCESS_ROLE}" deleted.`);
      leftovers = false;
    });
  },
);

test(
  'SET-RS-05: five wrong passwords lock an account until HR unlocks it; password resets are limited',
  flow(
    'SET-RS-05',
    'Sign-in protects accounts against guessing: every refused sign-in shows the same text, and ' +
      'the fifth wrong password in a row locks the account for 15 minutes, so even the right ' +
      'password is refused. HR sees the account as Locked; a locked account gets no password ' +
      'reset until it is unlocked. HR unlocks it, and the user signs in at once. HR then sends ' +
      'the user a password reset email (the administrator never sees the link); a second one to ' +
      'the same user within a minute is refused. HR deletes the account and its role after ' +
      'confirming.',
  ),
  async ({ page, browser }, testInfo) => {
    test.slow();
    const password = randomBytes(18).toString('base64url');
    let person = '';
    let email = '';
    const resetAnswer = () =>
      page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' && new URL(r.url()).pathname.endsWith('/password-reset'),
      );

    await step(`HR creates the role "${RESET_ROLE}" and an account with it (set-up)`, async () => {
      leftovers = true;
      await createDashboardRole(page, RESET_ROLE);
      person = await createAccount(page, RESET_ROLE, password);
      email = (await readAccount(page, person)).email;
    });

    const second = await signInPage(browser, testInfo.project.use.baseURL!);
    const user = second.page;
    try {
      // AUTH-14
      await step('Five wrong passwords are refused with the same text', async () => {
        for (let attempt = 1; attempt <= 5; attempt++) {
          // A wrong password made for this run, never printed.
          await expectSignInRefused(user, email, randomBytes(12).toString('base64url'));
        }
      });

      // AUTH-14
      await step('The account is now locked: the right password is refused too', async () => {
        await expectSignInRefused(user, email, password);
      });

      // SET-12
      await step(`HR sees the account of ${person} as Locked`, async () => {
        await openList(page, '/settings/users');
        await expect(await findRow(page, USER_SEARCH, person)).toContainText('Locked');
      });

      // SET-31 (b)
      await step('A locked account gets no password reset', async () => {
        const answer = resetAnswer();
        await sendPasswordReset(page, person);
        expect((await answer).status()).toBe(409);
        await expect(
          page.getByText('Unlock the account before sending a password reset.'),
        ).toBeVisible();
      });

      // SET-12
      await step(`HR unlocks the account of ${person}`, async () => {
        await rowMenu(await findRow(page, USER_SEARCH, person), 'Unlock account');
        await expect(page.getByText(`${person} unlocked.`)).toBeVisible();
        await expect(await findRow(page, USER_SEARCH, person)).toContainText('Active');
      });

      await step(`${person} signs in at once with the right password`, async () => {
        expect(await signIn(user, email, password)).toBe(200);
        await expect(user).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
      });
    } finally {
      await second.context.close();
    }

    // SET-29, SET-30
    await step(`HR sends ${person} a password reset email`, async () => {
      const answer = resetAnswer();
      await sendPasswordReset(page, person);
      const sent = await answer;
      expect(sent.status()).toBe(202);
      expect(await sent.text(), 'the administrator never sees the link').toBe('');
      await expect(page.getByText('Password reset email sent.')).toBeVisible();
    });

    // SET-32
    await step('A second reset to the same user within a minute is refused', async () => {
      const answer = resetAnswer();
      await sendPasswordReset(page, person);
      const refused = await answer;
      expect(refused.status()).toBe(429);
      expect(Number(refused.headers()['retry-after'])).toBeGreaterThan(0);
      await expect(
        page.getByText(
          'A password reset email was just sent to this user. Wait a minute before sending another.',
        ),
      ).toBeVisible();
    });

    await step(`HR deletes the account of ${person} after confirming, then the role`, async () => {
      await deleteRow(page, USER_SEARCH, person, `User "${person}" deleted.`);
      await openList(page, '/settings/roles');
      await deleteRow(page, ROLE_SEARCH, RESET_ROLE, `Role "${RESET_ROLE}" deleted.`);
      leftovers = false;
    });
  },
);

test(
  'SET-RS-06: unsaved general settings ask before leaving; a saved date format shows at once',
  flow(
    'SET-RS-06',
    'Leaving General settings with unsaved changes asks first: Keep editing stays with the ' +
      'changes, Discard leaves without saving anything. The date format chosen in General ' +
      'settings applies to the dates of every list at once, without a reload, for example the ' +
      'last sign-in in the Users list. The test then puts the date format back to the one it ' +
      'found.',
  ),
  async ({ page }) => {
    const name = page.getByLabel('Organization name');
    const dateFormat = page.getByRole('combobox', { name: 'Date format' });
    const save = page.getByRole('button', { name: 'Save settings' });
    let original = '';
    let target = '';

    const readSettings = async () =>
      (await (await page.request.get('/api/general-settings')).json()) as GeneralSettings;
    const chooseFormat = async (format: string) => {
      await openSelect(dateFormat);
      await page.getByRole('option', { name: format, exact: true }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
    };
    /** The last sign-in of Su Myat Noe in the Users list, opened from the sidebar (no reload). */
    const expectLastSignIn = async (format: string) => {
      await openMenuLink(page, 'Settings', 'Users');
      await expect(page).toHaveURL(/\/settings\/users$/);
      await listLoaded(page);
      const own = await findRow(page, USER_SEARCH, ME);
      await expect(own).toContainText(DATE_PATTERN[format]);
      for (const [other, pattern] of Object.entries(DATE_PATTERN)) {
        if (pattern.source !== DATE_PATTERN[format].source) {
          await expect(own, `no date in the ${other} format`).not.toContainText(pattern);
        }
      }
    };

    await step('HR opens General settings', async () => {
      await page.goto('/settings/general');
      await loaded(page);
      const now = await readSettings();
      originalSettings ??= now;
      original = now.dateFormat;
      target = original === 'dd MMM yyyy' ? 'dd/MM/yyyy' : 'dd MMM yyyy';
      await expect(dateFormat).toContainText(original);
    });

    await step('Leaving with an unsaved change asks first; Keep editing keeps it', async () => {
      await name.fill(`Unsaved ${RUN_ID}`);
      await openMenuLink(page, 'Settings', 'Users');
      await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
      await alertDialog(page).getByRole('button', { name: 'Keep editing' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(/\/settings\/general$/);
      await expect(name).toHaveValue(`Unsaved ${RUN_ID}`);
    });

    await step('Discard leaves the page, and nothing was saved', async () => {
      await openMenuLink(page, 'Settings', 'Users');
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).toHaveURL(/\/settings\/users$/);
      expect((await readSettings()).organizationName).toBe(originalSettings!.organizationName);
    });

    // SET-36
    await step(`HR saves the date format "${target}"`, async () => {
      await openMenuLink(page, 'Settings', 'General Settings');
      await loaded(page);
      leftovers = true;
      await chooseFormat(target);
      await save.click();
      await expect(page.getByText('General settings saved.')).toBeVisible();
      await expect(save).toBeDisabled();
    });

    // SET-36, SET-37
    await step(`Without a reload, the Users list shows dates as ${target}`, async () => {
      await expectLastSignIn(target);
    });

    await step(`HR puts the date format back to "${original}"`, async () => {
      await openMenuLink(page, 'Settings', 'General Settings');
      await loaded(page);
      await chooseFormat(original);
      await save.click();
      await expect(page.getByText('General settings saved.')).toBeVisible();
      expect((await readSettings()).dateFormat).toBe(original);
      leftovers = false;
      await expectLastSignIn(original);
    });
  },
);
