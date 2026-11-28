import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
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
 * Settings flows on the real system (UI → API → local database), signed in as Su Myat Noe (EMP002,
 * HR Administrator). Settings decide who may do what, so these tests only ever change records they
 * create themselves: a custom role named with the run id (RS-...), its permissions, and one user
 * account for that role. The built-in roles, the HR Administrator permissions and Su Myat Noe's own
 * account are only read: a refused change to them is checked on the screen (the action is not
 * offered or the matrix is locked) and never sent, because a server that accepted it would lock
 * the administrator out. General settings are changed and put back to the values the test found.
 *
 * Nothing stays in the database apart from app.ActivityLog entries: the user and the roles are
 * deleted, and the general settings get their old values back (a new row version). A safety net
 * (afterAll) does the same through the API when a test stopped half-way.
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
const ROLE_SEARCH = /Search roles/;
const USER_SEARCH = /Search by name or email/;
const STILL_HELD = '1 active user(s) still have this role. Move them to another role first.';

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
    if (now.organizationName !== originalSettings.organizationName) {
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
      // The app shows the new name at once (sidebar or footer), outside the form field.
      await expect(page.getByText(changed).first()).toBeVisible();
    });

    await step('The name is kept on the server: a reload shows it again', async () => {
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
