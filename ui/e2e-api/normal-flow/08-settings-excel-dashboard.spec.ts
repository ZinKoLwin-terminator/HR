import { Browser, Download, Locator, Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { closeFilters, openFilters } from '../../e2e/filters';
import { dialogFocused, loaded } from '../helpers';
import { call, employeesWithoutAccount, Versioned } from '../payroll-support';
import { SESSION_FILE } from '../session';
import { dialog, expect, openMenu, requireWritesForNormalFlow, RUN_ID, test } from './helpers';

/**
 * Users and permissions, Excel, dashboard and reports, normal flow on the real system (UI → API →
 * local database). Su Myat Noe (HR Administrator, the saved session) does every step:
 *   roles (creates "Test Coordinator <run id>"; a second one with the same name is refused) ->
 *   permissions (reads Recruiter, then changes, saves and resets the new role) -> a user account
 *   for EMP056 Sai Htoo Aung (name and email from the employee record) and the Locked filter ->
 *   general settings (organization name "APEX Group Test", date format dd MMM yyyy, then put
 *   back) -> Excel export of a filtered list and of the departments -> Excel import of two
 *   fictional employees from the template ("2 inserted"), a file with a blank required field and
 *   its error report, the import history -> the dashboard cards and recent activity -> printing
 *   a list.
 *
 * Where the real system differs from the demo: the starter roles' permissions are never changed
 * (the save and Reset are shown on this run's own role); EMP012 is not locked in the real seed and
 * locking an account takes five wrong sign-ins, which would use up the sign-in limit (10 a minute
 * from one address) that the other flows running at the same time need, so the Locked filter is
 * shown instead of an unlock; general settings are global, so they are put back at once.
 *
 * What stays in the database: app.ActivityLog entries (role, permissions, user, settings, exports,
 * import), the two import batches with their recorded problems (app.ImportBatch, app.ImportIssue:
 * the history keeps every batch by design) and the general settings' new row version (same
 * values). Removed at the end (afterAll, through the API): the role, Sai Htoo Aung's account and
 * the two imported employees (codes ZNF<tag>1 and ZNF<tag>2, joining date in 2027 so no payroll
 * of 2026 picks them up). The API also keeps the uploaded files on its disk for 30 minutes.
 *
 * Guide: Flow 8 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path steps 9-10).
 */

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

/** Codes of this run: an employee code has at most 12 capital letters, digits and dashes. */
const TAG = RUN_ID.slice(-5);
const ROLE = `Test Coordinator ${RUN_ID}`;
const PERSON = { id: 0, code: 'EMP056', name: 'Sai Htoo Aung' };
const ORG_NAME = 'APEX Group Test';
const DATE_FORMAT = 'dd MMM yyyy';
const IMPORT_FILE = `two-new-employees-${TAG}.xlsx`;
const ERROR_FILE = `blank-first-name-${TAG}.xlsx`;
const NEW_CODES = [`ZNF${TAG}1`, `ZNF${TAG}2`];
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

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

/** What the run changed or created, for the clean-up. */
const made = { settings: null as GeneralSettings | null, accountOfEmployee: 0 };

// ---- Clean-up --------------------------------------------------------------------------------

/**
 * Puts the general settings back to the recorded values and deletes what this run created: the
 * user account, the role and the imported employees. Only records of this run are touched.
 */
async function cleanUp(page: Page): Promise<string[]> {
  const left: string[] = [];
  if (made.settings) {
    const now = await call<GeneralSettings>(page, 'GET', '/api/general-settings');
    const values = (s: GeneralSettings) => JSON.stringify({ ...s, rowVersion: '' });
    if (now.status === 200 && values(now.json) !== values(made.settings)) {
      const put = await call(page, 'PUT', '/api/general-settings', {
        ...made.settings,
        rowVersion: now.json.rowVersion,
      });
      if (put.status !== 200) left.push(`general settings: ${put.text}`);
    }
  }
  if (made.accountOfEmployee) {
    // The account this run created (the API answered 201): an employee has one account at most.
    const users = await call<{ items: (Versioned & { employeeId: number })[] }>(
      page,
      'GET',
      '/api/users/query?pageIndex=0&pageSize=500',
    );
    for (const user of (users.json?.items ?? []).filter(
      (u) => u.employeeId === made.accountOfEmployee,
    )) {
      const gone = await call(page, 'DELETE', `/api/users/${user.id}`, {
        rowVersion: user.rowVersion,
      });
      if (gone.status >= 300) left.push(`user ${user.id}: ${gone.text}`);
    }
  }
  const roles = await call<(Versioned & { name: string })[]>(page, 'GET', '/api/roles');
  for (const role of (roles.json ?? []).filter((r) => r.name === ROLE)) {
    const gone = await call(page, 'DELETE', `/api/roles/${role.id}`, {
      rowVersion: role.rowVersion,
    });
    if (gone.status >= 300) left.push(`role ${role.name}: ${gone.text}`);
  }
  const found = await call<{ items: (Versioned & { employeeCode: string })[] }>(
    page,
    'GET',
    `/api/employees/query?search=${encodeURIComponent(`ZNF${TAG}`)}&pageSize=20`,
  );
  for (const employee of (found.json?.items ?? []).filter((e) =>
    NEW_CODES.includes(e.employeeCode),
  )) {
    const gone = await call(page, 'DELETE', `/api/employees/${employee.id}`, {
      rowVersion: employee.rowVersion,
    });
    if (gone.status >= 300) left.push(`employee ${employee.employeeCode}: ${gone.text}`);
  }
  return left;
}

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  const left = await withHrPage(browser, String(testInfo.project.use.baseURL), cleanUp);
  expect(left, `records of ${RUN_ID} left behind`).toEqual([]);
});

/** Runs `work` in a fresh window with HR's saved session (the test's own page is gone by now). */
async function withHrPage<T>(
  browser: Browser,
  baseURL: string,
  work: (page: Page) => Promise<T>,
): Promise<T> {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await page.goto('/dashboard');
    return await work(page);
  } finally {
    await context.close();
  }
}

// ---- Excel files -----------------------------------------------------------------------------

type ExcelJSModule = typeof import('exceljs');
async function excel(): Promise<ExcelJSModule> {
  const module = await import('exceljs');
  return ((module as { default?: ExcelJSModule }).default ?? module) as ExcelJSModule;
}

/** One worksheet of a downloaded workbook: its name and its rows of cell texts. */
interface Sheet {
  name: string;
  rows: string[][];
}

const unescapeXml = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');

const texts = (xml: string) =>
  [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)]
    .map((m) => unescapeXml(m[1]))
    .join('');

const columnOf = (ref: string) =>
  [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/**
 * Reads the sheets of an .xlsx file (names, rows, cell texts). The API writes some workbooks with
 * the Open XML SDK, which exceljs cannot read, so the parts are read directly (as in
 * excel.flow.spec.ts; jszip comes with exceljs).
 */
async function readSheets(file: Buffer): Promise<Sheet[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file);
  const part = async (name: string) => (await zip.file(name)?.async('string')) ?? '';
  const shared = [
    ...(await part('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g),
  ].map((m) => texts(m[1]));
  const targets = new Map(
    [...(await part('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(
      (m) => [/Id="([^"]+)"/.exec(m[0])![1], /Target="([^"]+)"/.exec(m[0])![1]] as const,
    ),
  );
  const sheets: Sheet[] = [];
  for (const m of (await part('xl/workbook.xml')).matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    const name = unescapeXml(/name="([^"]*)"/.exec(m[0])![1]);
    const target = targets.get(/r:id="([^"]+)"/.exec(m[0])![1])!;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const rows: string[][] = [];
    for (const row of (await part(path)).matchAll(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g)) {
      const cells: string[] = [];
      for (const cell of row[0].matchAll(
        /<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
      )) {
        const ref = /r="([A-Z]+\d+)"/.exec(cell[1])?.[1];
        const type = /t="(\w+)"/.exec(cell[1])?.[1];
        const value = /<(?:\w+:)?v>([^<]*)<\/(?:\w+:)?v>/.exec(cell[2] ?? '')?.[1] ?? '';
        const text =
          type === 's'
            ? shared[Number(value)]
            : type === 'inlineStr'
              ? texts(cell[2] ?? '')
              : unescapeXml(value);
        cells[ref ? columnOf(ref) : cells.length] = text ?? '';
      }
      rows.push(Array.from(cells, (c) => c ?? ''));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/** Clicks a button that starts a download and reads the downloaded workbook. */
async function downloadWorkbook(page: Page, click: () => Promise<void>) {
  const pending: Promise<Download> = page.waitForEvent('download');
  await click();
  const download = await pending;
  const sheets = await readSheets(await readFile(await download.path()));
  return { sheets, fileName: download.suggestedFilename() };
}

/** The sheet whose first row holds `header` (the data sheet of a template or an export). */
function sheetWith(sheets: Sheet[], header: string): Sheet {
  const sheet = sheets.find((s) => s.rows[0]?.includes(header));
  if (!sheet) throw new Error(`No worksheet has the column "${header}".`);
  return sheet;
}

/** The data rows of a sheet (no header, no empty rows). */
const dataRows = (sheet: Sheet) => sheet.rows.slice(1).filter((r) => r.some((c) => c !== ''));

/** A workbook with the template's columns and the given rows (by header), as .xlsx bytes. */
async function employeeBook(headers: string[], people: Record<string, string>[]) {
  const book = new (await excel()).Workbook();
  const sheet = book.addWorksheet('Employees');
  sheet.addRow(headers);
  for (const person of people) sheet.addRow(headers.map((h) => person[h] ?? null));
  return Buffer.from(await book.xlsx.writeBuffer());
}

// ---- Screen helpers --------------------------------------------------------------------------

/** Data rows of the screen's list (the print layout, once shown, is left out). */
const rows = (page: Page) =>
  page.locator('table:not(.print-table) > tbody > tr:has(> td):not(:has(> td[colspan]))');
const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
const printCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __printCalls: number }).__printCalls);

/** Opens a Material select at its arrow end (the floating label can sit over the centre). */
async function openSelect(select: Locator) {
  await select.waitFor();
  const box = await select.boundingBox();
  if (!box) throw new Error('Select is not visible');
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
}

async function choose(scope: Locator | Page, page: Page, name: string, option: string | RegExp) {
  await openSelect(scope.getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/**
 * Searches a list until exactly one row holding `text` is left. A list reloads after a save and
 * can drop a search typed meanwhile, so the search is typed again until it holds.
 */
async function findOne(page: Page, search: string | RegExp, text: string) {
  const box = page.getByRole('searchbox', { name: search });
  await expect(async () => {
    if ((await box.inputValue()) !== text) await box.fill(text);
    await expect(rows(page)).toHaveCount(1, { timeout: 3_000 });
    await expect(rows(page).first()).toContainText(text, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  return rows(page).first();
}

/** Opens the main Dashboard (the first "Dashboard" link; module groups have their own). */
async function openMainDashboard(page: Page) {
  await page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Dashboard', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('region', { name: 'Key figures' })).toBeVisible({ timeout: 15_000 });
  await loaded(page);
}

/** Opens Data Exchange > Import Data for employees and goes on to the upload step. */
async function openEmployeeImport(page: Page) {
  await openMenu(page, 'Data Exchange', 'Import Data');
  await expect(page.getByRole('heading', { name: 'Import data', level: 1 })).toBeVisible();
  await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
  await choose(page, page, 'Module', 'Employees');
  await expect(page.getByText('Existing records are matched by')).toContainText('Employee Code');
}

/** Uploads a file, has its columns checked and validates its rows. */
async function uploadAndValidate(page: Page, name: string, buffer: Buffer) {
  await page.getByRole('button', { name: 'Continue to upload' }).click();
  await expect(page.getByText('Upload your Excel file')).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: XLSX, buffer });
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText('All columns match the template')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Validate file' }).click();
  await expect(page.getByRole('heading', { name: 'Review before importing' })).toBeVisible({
    timeout: 15_000,
  });
}

// ---- The flow --------------------------------------------------------------------------------

test('settings, Excel and dashboard: users and permissions, export, import, dashboard, print', async ({
  page,
}) => {
  test.setTimeout(360_000);
  // The browser's print dialog would block the test: count the requests instead.
  await page.addInitScript(() => {
    const w = window as unknown as { __printCalls: number; print: () => void };
    w.__printCalls = 0;
    w.print = () => {
      w.__printCalls++;
    };
  });
  await page.goto('/dashboard');
  await loaded(page);

  // ---- Users and permissions --------------------------------------------------------------

  await test.step(`Su Myat Noe looks at the 7 starter roles and creates the role "${ROLE}"`, async () => {
    await openMenu(page, 'Settings', 'Roles');
    await expect(page.getByRole('heading', { name: 'Roles', level: 1 })).toBeVisible();
    for (const name of [
      'HR Administrator',
      'HR Officer',
      'Department Manager',
      'Payroll Officer',
      'Recruiter',
      'Employee',
      'Auditor',
    ]) {
      await expect(page.getByRole('cell', { name, exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Add role' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Role name').fill(ROLE);
    await dialog(page).getByLabel('Description').fill(`Fictional role of ${RUN_ID}.`);
    await dialog(page).getByRole('button', { name: 'Create role' }).click();
    await expect(toast(page, `Role "${ROLE}" created successfully.`)).toBeVisible();
    await expect(await findOne(page, /Search roles/, ROLE)).toContainText('Custom');
  });

  await test.step('A second role with the same name is refused', async () => {
    await page.getByRole('button', { name: 'Add role' }).click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Role name').fill(ROLE);
    await dialog(page).getByRole('button', { name: 'Create role' }).click();
    await expect(dialog(page).locator('.form-banner')).toContainText(
      `Role name "${ROLE}" already exists.`,
    );
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
  });

  const box = (label: string) => page.getByRole('checkbox', { name: label, exact: true });

  await test.step('In Permissions she reads Recruiter, then gives the new role "Employees View" and saves', async () => {
    await openMenu(page, 'Settings', 'Permissions');
    await expect(page.getByRole('heading', { name: 'Permissions', level: 1 })).toBeVisible();
    await loaded(page);
    // The starter roles are only read: a change to them would change real people's access.
    await choose(page, page, 'Role', 'Recruiter');
    await expect(box('Recruitment Create')).toBeChecked();
    await choose(page, page, 'Role', ROLE);
    await expect(box('Employees View')).not.toBeChecked();
    await box('Employees View').check();
    await page.getByRole('button', { name: 'Save permissions' }).click();
    await expect(toast(page, `Permissions of ${ROLE} saved.`)).toBeVisible();
    // Saved and read back: nothing left to save.
    await expect(page.getByRole('button', { name: 'Save permissions' })).toBeDisabled();
    await expect(box('Employees View')).toBeChecked();
  });

  await test.step('Reset brings back the last saved permissions', async () => {
    await box('Organization View').check();
    await expect(page.getByRole('button', { name: 'Save permissions' })).toBeEnabled();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(box('Organization View')).not.toBeChecked();
    await expect(box('Employees View')).toBeChecked();
    await expect(page.getByRole('button', { name: 'Save permissions' })).toBeDisabled();
  });

  let person = PERSON;
  await test.step(`In Users she creates an account for ${PERSON.code} ${PERSON.name} (role Employee)`, async () => {
    // Another flow may have given EMP056 a throwaway account: then a free employee stands in.
    const free = await employeesWithoutAccount(page, []);
    const chosen =
      free.find((e) => e.employeeCode === PERSON.code) ??
      free.filter((e) => /^EMP\d{3}$/.test(e.employeeCode)).at(-1);
    expect(chosen, 'a current employee without an account').toBeTruthy();
    const record = await call<{ fullName: string }>(page, 'GET', `/api/employees/${chosen!.id}`);
    person = { id: chosen!.id, code: chosen!.employeeCode, name: record.json.fullName };
    await openMenu(page, 'Settings', 'Users');
    await expect(page.getByRole('heading', { name: 'Users', level: 1 })).toBeVisible();
    await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Add user' }).click();
    await dialogFocused(page);
    await choose(dialog(page), page, 'Employee', new RegExp(`\\(${person.code}\\)$`));
    await choose(dialog(page), page, 'Role', 'Employee');
    // A throwaway password, generated for this run and never printed; the account is deleted.
    await dialog(page)
      .getByLabel('Initial password')
      .fill(`${randomBytes(18).toString('base64url')}aA1`);
    const created = page.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/users',
    );
    await dialog(page).getByRole('button', { name: 'Create user' }).click();
    expect((await created).status()).toBe(201);
    made.accountOfEmployee = person.id;
    await expect(toast(page, `User "${person.name}" created successfully.`)).toBeVisible();
    // The name and the email come from the employee record.
    const employee = await call<{ items: { workEmail: string; employeeCode: string }[] }>(
      page,
      'GET',
      `/api/employees/query?search=${person.code}&pageSize=5`,
    );
    const email = employee.json.items.find((e) => e.employeeCode === person.code)!.workEmail;
    await findOne(page, 'Search by name or email', person.name);
    await expect(rows(page).first()).toContainText(email);
    await expect(rows(page).first()).toContainText(person.code);
    await expect(rows(page).first()).toContainText('Employee');
    await expect(rows(page).first()).toContainText('Active');
  });

  await test.step('The Locked filter lists only locked accounts; an active one offers no unlock', async () => {
    // The real seed has no locked account, and locking one takes five wrong sign-ins (see above).
    await rows(page)
      .first()
      .getByRole('button', { name: /^Actions for/ })
      .click();
    await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Unlock account', exact: true })).toHaveCount(
      0,
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.getByRole('searchbox', { name: 'Search by name or email' }).fill('');
    await openFilters(page);
    await choose(page, page, 'Status', 'Locked');
    await closeFilters(page);
    await loaded(page);
    await expect(rows(page).filter({ hasText: person.name })).toHaveCount(0);
    const locked = await call<{ total: number }>(
      page,
      'GET',
      '/api/users/query?status=Locked&pageIndex=0&pageSize=1',
    );
    await expect(rows(page)).toHaveCount(Math.min(locked.json.total, 10));
    for (const row of await rows(page).all()) await expect(row).toContainText('Locked');
    await openFilters(page);
    await choose(page, page, 'Status', 'All');
    await closeFilters(page);
  });

  await test.step(`In General Settings she saves "${ORG_NAME}" and the date format ${DATE_FORMAT}`, async () => {
    await openMenu(page, 'Settings', 'General Settings');
    await loaded(page);
    const before = await call<GeneralSettings>(page, 'GET', '/api/general-settings');
    expect(before.status).toBe(200);
    made.settings = before.json;
    await expect(page.getByLabel('Organization name')).toHaveValue(before.json.organizationName);
    await page.getByLabel('Organization name').fill(ORG_NAME);
    await choose(page, page, 'Date format', DATE_FORMAT);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(toast(page, 'General settings saved.')).toBeVisible();
    // Lists show dates as "19 Dec 2026" at once.
    await openMenu(page, 'Settings', 'Users');
    const own = await findOne(page, 'Search by name or email', 'Su Myat Noe');
    await expect(own).toContainText(/\b\d{2} [A-Z][a-z]{2} \d{4}\b/);
    // The shell no longer shows the organization name (the sidebar and page footers lost it in the
    // list workspace redesign): printed pages carry it. Print the users list and read its header.
    const printsBefore = await printCalls(page);
    await page.getByRole('button', { name: /^Print / }).click();
    await page.getByRole('menuitem', { name: /Print current view/ }).click();
    await expect.poll(() => printCalls(page)).toBe(printsBefore + 1);
    await expect(page.locator('.print-only .print-header__org')).toHaveText(ORG_NAME);
  });

  await test.step('She puts the organization name and the date format back (they apply to everybody)', async () => {
    const original = made.settings!;
    await openMenu(page, 'Settings', 'General Settings');
    await loaded(page);
    await page.getByLabel('Organization name').fill(original.organizationName);
    await choose(page, page, 'Date format', original.dateFormat);
    const saved = page.waitForResponse(
      (r) =>
        r.request().method() === 'PUT' && new URL(r.url()).pathname === '/api/general-settings',
    );
    await page.getByRole('button', { name: 'Save settings' }).click();
    expect((await saved).status()).toBe(200);
    await expect(toast(page, 'General settings saved.').first()).toBeVisible();
    const after = await call<GeneralSettings>(page, 'GET', '/api/general-settings');
    expect({ ...after.json, rowVersion: '' }).toEqual({ ...original, rowVersion: '' });
    await expect(page.getByLabel('Organization name')).toHaveValue(original.organizationName);
  });

  // ---- Excel ------------------------------------------------------------------------------

  await test.step('She searches the Employee List for "Daniel" and exports: only the found rows', async () => {
    await openMenu(page, 'Employees', 'Employee List');
    await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('searchbox', { name: /Search by employee code/ }).fill('Daniel');
    await expect(rows(page).filter({ hasNotText: 'Daniel' })).toHaveCount(0, { timeout: 15_000 });
    await expect(rows(page).filter({ hasText: 'Daniel Carter' })).toHaveCount(1);
    const listed = await rows(page).count();

    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Export Employees to Excel' }),
    ).toBeVisible();
    const { sheets, fileName } = await downloadWorkbook(page, () =>
      dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
    );
    expect(fileName).toMatch(/^employees-export-\d{8}-\d{4}\.xlsx$/);
    const sheet = sheetWith(sheets, 'Employee Code');
    expect(dataRows(sheet)).toHaveLength(listed);
    for (const row of dataRows(sheet)) expect(row.join(' ')).toContain('Daniel');
  });

  await test.step('She exports the departments from Organization > Departments', async () => {
    await openMenu(page, 'Organization', 'Departments');
    await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Export Departments to Excel' }),
    ).toBeVisible();
    const { sheets, fileName } = await downloadWorkbook(page, () =>
      dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
    );
    expect(fileName).toMatch(/^departments-export-\d{8}-\d{4}\.xlsx$/);
    expect(dataRows(sheets[0]).length).toBeGreaterThan(1);
  });

  let headers: string[] = [];
  let reference = { company: '', branch: '', department: '', position: '' };

  await test.step('In Data Exchange > Import Data she picks Employees and downloads the template', async () => {
    await openEmployeeImport(page);
    const { sheets, fileName } = await downloadWorkbook(page, () =>
      page.getByRole('button', { name: 'Download template' }).click(),
    );
    expect(fileName).toMatch(/employees.*\.xlsx$/);
    // The template explains itself: instructions and a field guide next to the data sheet.
    expect(sheets.map((s) => s.name)).toEqual(
      expect.arrayContaining(['Instructions', 'Field guide', 'Organization codes']),
    );
    headers = sheetWith(sheets, 'Employee Code').rows[0].filter((h) => h !== '');
    const codes = sheets.find((s) => s.name === 'Organization codes')!.rows[1];
    reference = {
      company: codes[0],
      branch: codes[2],
      department: codes[4],
      position: codes[6],
    };
    expect(Object.values(reference).every(Boolean), 'organization codes in the template').toBe(
      true,
    );
  });

  /** A fictional person in the template's columns (codes and names carry this run's tag). */
  const fictional = (code: string, first: string, n: number): Record<string, string> => ({
    'Employee Code': code,
    'First Name': first,
    'Last Name': `Sample ${RUN_ID}`,
    Gender: 'Female',
    'Date of Birth': '1995-05-20',
    'Marital Status': 'Single',
    Nationality: 'Myanmar',
    'National ID': `NRC-TEST-${code}`,
    'Work Email': `${first.toLowerCase()}.${code.toLowerCase()}@apexhorizon.example`,
    'Mobile Phone': '+95 9 123 456 789',
    'Address Line 1': '1 Sample Street',
    City: 'Yangon',
    Country: 'Myanmar',
    'Emergency Contact Name': 'Sample Contact',
    'Emergency Contact Relationship': 'Spouse',
    'Emergency Contact Phone': '+95 9 987 654 321',
    'Employment Type': 'Full-time',
    'Employment Status': 'Active',
    // In 2027: no payroll of 2026 (being processed by other runs) picks the new people up.
    'Joining Date': '2027-02-01',
    'Company Code': reference.company,
    'Branch Code': reference.branch,
    'Department Code': reference.department,
    'Position Code': reference.position,
    'Payment Method': 'Bank',
    'Bank Name': 'Sample Bank',
    'Bank Account Holder': `${first} Sample`,
    'Bank Account Number': `90000000${n}`,
  });

  await test.step('She fills in two fictional employees and imports them: "2 inserted"', async () => {
    const buffer = await employeeBook(headers, [
      fictional(NEW_CODES[0], 'Aye', 1),
      fictional(NEW_CODES[1], 'Hla', 2),
    ]);
    await uploadAndValidate(page, IMPORT_FILE, buffer);

    // Review: both rows are valid.
    const summary = page.getByRole('region', { name: 'Validation summary' });
    await expect(summary.getByText('Total rows').locator('..')).toContainText('2');
    await expect(summary.getByText('Ready to import').locator('..')).toContainText('2');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    await expect(page.getByText('Confirm the import')).toBeVisible();
    await expect(page.getByText('2 record(s) will be added.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Import now' }).click();
    const result = page.getByRole('tabpanel', { name: 'Result' });
    await expect(result.getByText('Import completed', { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(result.getByText('2 inserted, 0 updated.')).toBeVisible();

    // Both are in the employee records now.
    const found = await call<{ items: { employeeCode: string }[] }>(
      page,
      'GET',
      `/api/employees/query?search=${encodeURIComponent(RUN_ID)}&pageSize=10`,
    );
    expect(found.json.items.map((e) => e.employeeCode).sort()).toEqual(NEW_CODES);
  });

  await test.step('A file with a blank required field is refused; the error report says why', async () => {
    // The page is opened afresh: "Start another import" leaves the wizard on an empty Result step
    // (product bug, reported), and the sidebar link does not reload the page it is already on.
    await page.goto('/data-exchange/import');
    await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
    await choose(page, page, 'Module', 'Employees');
    await expect(page.getByText('Existing records are matched by')).toContainText('Employee Code');
    const buffer = await employeeBook(headers, [
      { ...fictional(`ZNF${TAG}3`, 'Mya', 3), 'First Name': '' },
    ]);
    await uploadAndValidate(page, ERROR_FILE, buffer);
    await expect(page.getByText('1 row(s) have problems')).toBeVisible();
    const report = await downloadWorkbook(page, () =>
      page.getByRole('button', { name: 'Download report' }).first().click(),
    );
    const sheet = report.sheets.find((s) => s.name === 'Validation report')!;
    expect(sheet.rows[0]).toEqual(
      expect.arrayContaining(['Row', 'Field', 'Error', 'Suggested correction']),
    );
    const field = sheet.rows[0].indexOf('Field');
    expect(dataRows(sheet).map((r) => r[field])).toContain('First Name');
    // Nothing of this file was saved.
    const found = await call<{ total: number }>(
      page,
      'GET',
      `/api/employees/query?search=ZNF${TAG}3&pageSize=5`,
    );
    expect(found.json.total).toBe(0);
  });

  await test.step('She looks at the batch in Import History', async () => {
    await openMenu(page, 'Data Exchange', 'Import History');
    await expect(page.getByRole('heading', { name: 'Import history', level: 1 })).toBeVisible();
    const batch = rows(page).filter({ hasText: IMPORT_FILE });
    await expect(batch).toHaveCount(1, { timeout: 15_000 });
    await expect(batch).toContainText('Employees');
    await expect(batch).toContainText('Completed');
  });

  // ---- Dashboard and reports --------------------------------------------------------------

  await test.step('On the Dashboard she reads the cards; a card opens its screen', async () => {
    await openMainDashboard(page);
    const figures = page.getByRole('region', { name: 'Key figures' });
    for (const label of ['Employees', 'New joiners']) {
      await expect(figures.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(figures.getByText(/^Present, /)).toBeVisible();
    await expect(page.locator('app-pending-leaves-card')).toBeVisible();
    await expect(page.locator('app-payroll-summary-card')).toBeVisible();
    await expect(page.locator('app-recruitment-summary-card')).toBeVisible();

    await figures.getByRole('link', { name: /Employees/ }).click();
    await expect(page).toHaveURL(/\/employees\/list$/);
  });

  await test.step('Recent activity lists what she did today', async () => {
    await openMainDashboard(page);
    const activity = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Recent activity' }) });
    await expect(activity.locator('li').first()).toBeVisible();
    const entry = `Excel import of Employees (${IMPORT_FILE}): 2 inserted, 0 updated.`;
    const mine = await call<{ items: { id: number; message: string }[] }>(
      page,
      'GET',
      `/api/activity/query?search=${encodeURIComponent(IMPORT_FILE)}&pageIndex=0&pageSize=5`,
    );
    const own = mine.json.items.find((a) => a.message === entry);
    expect(own, 'the import is in the activity log').toBeTruthy();
    // The card shows the six newest entries of everybody. Other flows run at the same time, so the
    // import may already have been pushed out, but only by six or more newer entries.
    if ((await activity.locator('li', { hasText: entry }).count()) === 0) {
      const newest = await call<{ items: { id: number }[] }>(
        page,
        'GET',
        '/api/activity/query?pageIndex=0&pageSize=10',
      );
      expect(newest.json.items.filter((a) => a.id > own!.id).length).toBeGreaterThanOrEqual(6);
    }
  });

  await test.step('She prints a list: "Print current view" lays it out without the Actions column', async () => {
    await openMenu(page, 'Organization', 'Departments');
    await expect(page).toHaveURL(/\/organization\/departments$/);
    await expect(page.getByRole('heading', { name: 'Departments', level: 1 })).toBeVisible();
    await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
    const printsBefore = await printCalls(page);
    await page.getByRole('button', { name: /^Print / }).click();
    const current = page.getByRole('menuitem', { name: /Print current view \(\d+ rows\)/ });
    const count = Number(/\((\d+) rows\)/.exec(await current.innerText())![1]);
    // The menu counts the rows on the screen.
    await expect(rows(page)).toHaveCount(count);
    await current.click();
    await expect.poll(() => printCalls(page)).toBe(printsBefore + 1);
    const printTable = page.locator('.print-only table.print-table');
    await expect(printTable.locator('tbody tr')).toHaveCount(count);
    await expect(printTable).not.toContainText('Actions');
  });
});
