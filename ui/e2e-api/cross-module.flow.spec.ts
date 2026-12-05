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
 * X-RS-03: row scoping of employees. A role with Employees View only, given to a manager without
 * an account, shows that manager their own record and direct reports and nobody else; a profile
 * outside the team is "not found" and the personal data and documents are refused. When HR adds
 * Payroll View the list covers every employee, but another employee's salary stays hidden. Same
 * pattern as X-RS-02 (one more sign-in, a throwaway password, account and role deleted).
 *
 * X-RS-04: the do-not-rehire list stops a hire in Recruitment. The test hires its own fictional
 * employee, records the termination and lists them, then takes a candidate with that person's
 * e-mail through a new vacancy up to Selected, which needs an HR Administrator's approval with a
 * reason. The list keeps its history and recruitment records past Applied cannot be deleted, so
 * each run leaves ONE terminated employee ("Thiha Gate <run id>") with one lifted entry, and one
 * Closed vacancy with its candidate, rejected application and completed interview.
 *
 * Apart from the X-RS-04 records above, nothing stays in the database but app.ActivityLog entries
 * (and the last sign-in times, which go with the deleted accounts). A safety net (afterAll) removes
 * this run's holiday, users and roles through the API when a test stopped half-way, lifts an entry
 * still in force and rejects, closes or deletes the X-RS-04 recruitment records.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 5 (X-..).
 */

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

const HOLIDAY = `RS Holiday ${RUN_ID}`;
const ROLE = `RS Viewer ${RUN_ID}`;
const TEAM_ROLE = `RS Team Viewer ${RUN_ID}`;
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
  for (const role of ((await (await api.get('/api/roles')).json()) as Row[]).filter((r) =>
    [ROLE, TEAM_ROLE].includes(r.name),
  )) {
    const found = await api.get('/api/users/query', {
      params: { roleId: role.id, pageIndex: 0, pageSize: 50 },
    });
    for (const user of ((await found.json()) as { items: Row[] }).items) {
      await del(`/api/users/${user.id}`, user, `user #${user.id}`);
    }
    await del(`/api/roles/${role.id}`, role, `role ${role.name}`);
  }
  await removeGateLeftovers(api, headers, left);
  return left;
}

interface Former {
  id: number;
  code: string;
  name: string;
  email: string;
}

/** What X-RS-04 has made so far, for the safety net. */
const gate: { former?: Former; listed: boolean; opening?: string; candidate?: string } = {
  listed: false,
};

/**
 * X-RS-04 after a stop half-way: lifts the entry still in force (so no candidate stays flagged),
 * rejects or removes the applications of the run's vacancy, closes or deletes the vacancy, deletes
 * the candidate when it has no application left, and deletes the employee if never listed.
 */
async function removeGateLeftovers(
  api: APIRequestContext,
  headers: Record<string, string>,
  left: string[],
) {
  interface Versioned {
    id: number;
    rowVersion: string;
  }
  type Entry = Versioned & { employeeId: number };
  type Job = Versioned & { title: string; status: string };
  type Application = Versioned & { jobOpeningId: number; candidateId: number; stage: string };
  type Candidate = Versioned & { lastName: string };
  const json = async <T>(path: string, params?: Record<string, string | number>) =>
    (await (await api.get(path, { params })).json()) as T;

  const former = gate.former;
  if (former) {
    const found = await json<{ items: Entry[] }>('/api/employee-blacklist/query', {
      search: former.code,
      active: 'true',
      pageIndex: 0,
      pageSize: 10,
    });
    for (const e of found.items.filter((e) => e.employeeId === former.id)) {
      const lifted = await api.post(`/api/employee-blacklist/${e.id}/lift`, {
        data: { rowVersion: e.rowVersion, reason: `${RUN_ID} clean-up after a stopped test` },
        headers,
      });
      if (!lifted.ok()) left.push(`do-not-rehire entry in force for ${former.code}`);
    }
  }
  if (gate.opening) {
    const jobs = async () =>
      (await json<Job[]>('/api/job-openings')).filter((j) => j.title === gate.opening);
    const ids = new Set((await jobs()).map((j) => j.id));
    const applications = async () =>
      (await json<Application[]>('/api/applications')).filter((a) => ids.has(a.jobOpeningId));
    for (const a of await applications()) {
      if (a.stage === 'Applied') {
        await api.delete(`/api/applications/${a.id}`, {
          data: { rowVersion: a.rowVersion },
          headers,
        });
      } else if (a.stage !== 'Rejected') {
        // Rejecting also cancels the interviews still booked for the application.
        await api.post(`/api/applications/${a.id}/stage`, {
          data: { rowVersion: a.rowVersion, stage: 'Rejected', reason: `${RUN_ID} clean-up` },
          headers,
        });
      }
    }
    const kept = await applications();
    for (const j of await jobs()) {
      const used = kept.some((a) => a.jobOpeningId === j.id);
      if (used && j.status === 'Closed') continue;
      const r = used
        ? await api.post(`/api/job-openings/${j.id}/close`, {
            data: { rowVersion: j.rowVersion },
            headers,
          })
        : await api.delete(`/api/job-openings/${j.id}`, {
            data: { rowVersion: j.rowVersion },
            headers,
          });
      if (!r.ok()) left.push(`vacancy ${j.title} (${j.status})`);
    }
    for (const c of (await json<Candidate[]>('/api/candidates')).filter(
      (c) => c.lastName === gate.candidate && !kept.some((a) => a.candidateId === c.id),
    )) {
      const r = await api.delete(`/api/candidates/${c.id}`, {
        data: { rowVersion: c.rowVersion },
        headers,
      });
      if (!r.ok()) left.push(`candidate #${c.id}`);
    }
  }
  if (former && !gate.listed) {
    const employee = await api.get(`/api/employees/${former.id}`);
    if (employee.ok()) {
      const { rowVersion } = (await employee.json()) as { rowVersion: string };
      const r = await api.delete(`/api/employees/${former.id}`, { data: { rowVersion }, headers });
      if (!r.ok()) left.push(`employee ${former.code}`);
    }
  }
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

/** Grants a role more permissions on the permission screen, as HR. */
async function grant(page: Page, role: string, permissions: string[]) {
  await page.goto('/settings/roles');
  await listLoaded(page);
  await rowMenu(await findRow(page, ROLE_SEARCH, role), 'Edit permissions');
  await loaded(page);
  for (const label of permissions) {
    await page.getByRole('checkbox', { name: label, exact: true }).check();
  }
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText(`Permissions of ${role} saved.`)).toBeVisible();
}

/** Deletes a user account, then a role, as HR (each after its confirmation). */
async function deleteUserAndRole(page: Page, person: string, role: string) {
  await page.goto('/settings/users');
  await listLoaded(page);
  await rowMenu(await findRow(page, USER_SEARCH, person), 'Delete');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(`User "${person}" deleted.`)).toBeVisible();
  await page.goto('/settings/roles');
  await listLoaded(page);
  await rowMenu(await findRow(page, ROLE_SEARCH, role), 'Delete');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(`Role "${role}" deleted.`)).toBeVisible();
}

/** Every item of a paged API list (pages of 200), read with the page's own session. */
async function allItems<T>(page: Page, path: string): Promise<T[]> {
  const items: T[] = [];
  for (let pageIndex = 0; ; pageIndex++) {
    const response = await page.request.get(path, { params: { pageIndex, pageSize: 200 } });
    expect(response.status(), `GET ${path}`).toBe(200);
    const body = (await response.json()) as { items: T[]; total: number };
    items.push(...body.items);
    if (body.items.length === 0 || items.length >= body.total) return items;
  }
}

/** Calls the API with the page's session cookie and its XSRF header (as the screens do). */
async function send(page: Page, method: 'POST' | 'PUT' | 'DELETE', path: string, data: unknown) {
  const xsrf = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value;
  return page.request.fetch(path, {
    method,
    data,
    headers: { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') },
  });
}

interface Person {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  managerId: number | null;
  exitDate: string | null;
}
const label = (p: Person) => `${p.firstName} ${p.lastName}`;

// ---- Helpers of X-RS-04 (copied from do-not-rehire and recruitment flows) -------------------

const MATCH = 'Matches do-not-rehire list — contact HR';
const OPENING_SEARCH = /Search by code or title/;
const INTERVIEWER = 'Thura Aung (EMP001)';
const toast = (page: Page, text: string | RegExp) => page.getByText(text).first();
const blacklistSection = (page: Page) => page.getByRole('region', { name: 'Do-not-rehire list' });
const column = (page: Page, stage: string) =>
  page.getByRole('region', { name: new RegExp(`^${stage} \\d+$`) });
const card = (page: Page, stage: string, name: string) =>
  column(page, stage).getByRole('listitem').filter({ hasText: name });
const activityCard = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recent activity' }) });

/** Today in the browser's time zone, as yyyy-MM-dd (the form's default date). */
function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function choose(page: Page, name: string, option: string) {
  await openSelect(page.getByRole('combobox', { name: new RegExp(`^${name}`) }));
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

async function openProfile(page: Page, who: Former) {
  await page.goto(`/employees/${who.id}`);
  await expect(page.getByRole('heading', { level: 1, name: who.name })).toBeVisible({
    timeout: 15_000,
  });
  await loaded(page);
}

const ACCOUNT_NUMBER = '246813579024';

/** Hires a fictional employee through the add-employee form; returns them once saved. */
async function hireEmployee(page: Page, first: string, last: string): Promise<Former> {
  const runMail = RUN_ID.toLowerCase();
  const email = `${first}.${last.split(' ')[0]}.${runMail}@apexhorizon.example`.toLowerCase();
  await page.goto('/employees/new');
  const codeField = page.getByLabel('Employee code');
  await expect(codeField).toHaveValue(/^EMP\d{3,}$/, { timeout: 15_000 });
  const code = await codeField.inputValue();
  await page.getByLabel('First name').fill(first);
  await page.getByLabel('Last name').fill(last);
  await page
    .getByRole('radiogroup', { name: 'Gender' })
    .getByRole('radio', { name: 'Male', exact: true })
    .click();
  await page.getByLabel('Date of birth').fill('1991-05-14');
  await choose(page, 'Marital status', 'Single');
  await page.getByLabel('National ID').fill('12/KaMaYa(N)246813');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Mobile phone').fill('+95 9 450 000 654');
  await page.getByLabel('Address line 1').fill('No. 7, Fictional Street');
  await page.getByLabel('City').fill('Yangon');
  await page.getByRole('textbox', { name: 'Full name', exact: true }).fill('Daw Hla');
  await choose(page, 'Relationship', 'Mother');
  await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 450 000 655');
  await choose(page, 'Company', 'APEX Technologies');
  // Customer Support is a department of the Nay Pyi Taw Office (seed data).
  await choose(page, 'Branch', 'Nay Pyi Taw Office');
  await choose(page, 'Department', 'Customer Support');
  await choose(page, 'Position', 'Customer Support Agent');
  await page.getByLabel('Bank name').fill('AYA Bank');
  await page.getByLabel('Account holder name').fill(`${first} ${last}`.toUpperCase());
  await page.getByLabel('Account number').fill(ACCOUNT_NUMBER);
  const name = `${first} ${last}`;
  await page.getByRole('button', { name: 'Create employee' }).click();
  await expect(toast(page, `Employee "${name}" created successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page).toHaveURL(/\/employees\/\d+$/);
  const id = Number(/\/employees\/(\d+)$/.exec(page.url())![1]);
  return { id, code, name, email };
}

/**
 * Records the termination with the joining date (today) as the exit date. The full account number
 * is typed again, as in do-not-rehire.flow.spec.ts (the edit form refused the masked number).
 */
async function terminate(page: Page, who: Former) {
  await page.goto(`/employees/${who.id}/edit`);
  await expect(page.getByLabel('First name')).toHaveValue(who.name.split(' ')[0], {
    timeout: 15_000,
  });
  await page.getByLabel('Account number').fill(ACCOUNT_NUMBER);
  await choose(page, 'Employment status', 'Terminated');
  await page.getByLabel('Exit date').fill(await page.getByLabel('Joining date').inputValue());
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(toast(page, `Employee "${who.name}" updated successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByLabel('Employee summary')).toContainText('Terminated');
}

/** Opens the pipeline narrowed to one vacancy. */
async function openPipeline(page: Page, opening: string) {
  await page.goto('/recruitment/pipeline');
  await loaded(page);
  await expect(column(page, 'Applied')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Toggle filters' }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await openSelect(filters.getByRole('combobox', { name: 'Job opening' }));
  await page.getByRole('option', { name: opening }).click();
  await filters.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toHaveCount(0);
}

async function cardAction(page: Page, stage: string, name: string, action: string | RegExp) {
  await card(page, stage, name)
    .getByRole('button', { name: `Actions for ${name}` })
    .click();
  await page.getByRole('menuitem', { name: action }).click();
}

/** Books a 30-minute interview with Thura Aung today, at the first slot free in his diary. */
async function bookInterview(page: Page, application: string) {
  await page.goto('/recruitment/interviews');
  await openDialog(page, 'Add interview');
  await chooseInDialog(page, 'Application', application);
  await chooseInDialog(page, 'Round', 'Technical');
  await chooseInDialog(page, 'Interviewer', INTERVIEWER);
  await dialog(page).getByLabel('Date').fill(today());
  await dialog(page).getByLabel('Duration (minutes)').fill('30');
  await dialog(page).getByLabel('Room or link').fill(`Fictional room ${RUN_ID}`);
  const created = page.getByText(/Interview ".*" created successfully\./);
  const clash = dialog(page)
    .getByText(/already has an interview/)
    .first();
  const start = 8 * 60 + 15 * Math.floor(Math.random() * 30);
  for (let i = 0; i < 12; i++) {
    const minutes = (start + i * 35) % (9 * 60);
    const time = `${String(8 + Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    await dialog(page).getByLabel('Start time').fill(time);
    await dialog(page).getByRole('button', { name: 'Create interview' }).click();
    await expect(created.or(clash)).toBeVisible({ timeout: 15_000 });
    if (await created.isVisible()) return;
  }
  throw new Error('No free interview slot for the interviewer.');
}

/** The run's one interview row on the Interviews screen (its room carries the run id). */
async function interviewRow(page: Page): Promise<Locator> {
  await page.goto('/recruitment/interviews');
  await listLoaded(page);
  await page
    .getByRole('searchbox', { name: /Search location or feedback/ })
    .fill(`Fictional room ${RUN_ID}`);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  return rows(page).first();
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

test(
  'X-RS-03: a team viewer sees only their team; Payroll View widens the list but not the salaries',
  flow(
    'X-RS-03',
    'Who sees which employee is decided per request on the server (EMP-E26, EMP-E32, EMP-E28). ' +
      'A role with Employees View only, given to a manager, shows that manager their own record ' +
      'and their direct reports, nobody else: another employee is not found by search or by ' +
      'link, and their history answers "not found" too. The role holds no sensitive permission, ' +
      'so personal data and employee documents are refused and the documents screen says there ' +
      'is no access (EMP-E31, X-14). When HR adds Payroll View, the list covers every employee, ' +
      'yet the salary of another employee stays hidden, because a salary is shown only to payroll ' +
      'approvers and to its own employee. HR then deletes the account and the role.',
  ),
  async ({ page, browser }, testInfo) => {
    test.slow();
    const password = randomBytes(18).toString('base64url');
    let manager!: Person;
    let team: Person[] = [];
    let report!: Person;
    let outsider!: Person;
    let everyone = 0;
    let email = '';

    await step(
      'HR picks a manager without an account who has one to eight direct reports',
      async () => {
        const people = await allItems<Person>(page, '/api/employees/query');
        everyone = people.length;
        const accounts = await allItems<{ employeeId: number | null }>(page, '/api/users/query');
        const taken = new Set(accounts.map((u) => u.employeeId));
        outsider = people.find((p) => p.employeeCode === 'EMP002')!;
        expect(outsider, 'EMP002 Su Myat Noe in the list').toBeTruthy();
        const choice = people
          .filter((p) => !p.exitDate && !taken.has(p.id) && p.id !== outsider.id)
          .filter((p) => outsider.managerId !== p.id)
          .map((p) => ({ p, reports: people.filter((r) => r.managerId === p.id) }))
          .find((c) => c.reports.length >= 1 && c.reports.length <= 8);
        expect(choice, 'a manager with one to eight direct reports and no account').toBeTruthy();
        manager = choice!.p;
        team = [manager, ...choice!.reports];
        report = choice!.reports[0];
      },
    );

    await step(
      `HR creates the role "${TEAM_ROLE}" with Employees View and Dashboard View`,
      async () => {
        leftovers = true;
        await page.goto('/settings/roles');
        await listLoaded(page);
        await openDialog(page, 'Add role');
        await dialog(page).getByLabel('Role name').fill(TEAM_ROLE);
        await dialog(page).getByRole('button', { name: 'Create role' }).click();
        await expect(page.getByText(`Role "${TEAM_ROLE}" created successfully.`)).toBeVisible();
        await grant(page, TEAM_ROLE, ['Employees View', 'Dashboard View']);
      },
    );

    await step(`HR gives ${label(manager)} an account with that role`, async () => {
      await page.goto('/settings/users');
      await listLoaded(page);
      await openDialog(page, 'Add user');
      await chooseInDialog(page, 'Employee', `${label(manager)} (${manager.employeeCode})`);
      await chooseInDialog(page, 'Role', TEAM_ROLE);
      // A throwaway password, generated for this run and never printed; the account is deleted below.
      await dialog(page).getByLabel('Initial password').fill(password);
      await dialog(page).getByRole('button', { name: 'Create user' }).click();
      await expect(page.getByText(`User "${label(manager)}" created successfully.`)).toBeVisible();
      const found = await page.request.get('/api/users/query', {
        params: { search: label(manager), pageIndex: 0, pageSize: 5 },
      });
      email = (
        (await found.json()) as { items: { email: string; employeeId: number }[] }
      ).items.find((u) => u.employeeId === manager.id)!.email;
    });

    const signedIn = await signInAs(browser, testInfo.project.use.baseURL!, email, password);
    const user = signedIn.page;
    try {
      // EMP-E26
      await step(`${label(manager)} sees only their own record and direct reports`, async () => {
        await user.goto('/employees/list');
        await listLoaded(user);
        await expect(rows(user)).toHaveCount(team.length, { timeout: 15_000 });
        for (const p of team) {
          await expect(rows(user).filter({ hasText: p.employeeCode })).toHaveCount(1);
        }
        const seen = await allItems<Person>(user, '/api/employees/query');
        expect(seen.map((p) => p.id).sort()).toEqual(team.map((p) => p.id).sort());
      });

      // EMP-E26: searching for someone outside the team
      await step('A search for EMP002 finds nobody', async () => {
        await user
          .getByRole('searchbox', { name: /Search by employee code/ })
          .fill(outsider.employeeCode);
        await expect(user.getByText('No employees found')).toBeVisible({ timeout: 15_000 });
        await expect(rows(user)).toHaveCount(0);
      });

      // EMP-E32
      await step('A direct report’s profile and history open', async () => {
        await user.goto(`/employees/${report.id}`);
        await expect(user.getByRole('heading', { level: 1, name: label(report) })).toBeVisible({
          timeout: 15_000,
        });
        // No employees:ViewSensitive: the key facts leave the phone out (X-14).
        await expect(user.getByLabel('Key facts').locator('[title="Phone"]')).toHaveCount(0);
        expect((await user.request.get(`/api/employees/${report.id}/history`)).status()).toBe(200);
      });

      // EMP-E32
      await step(
        'The profile and history of EMP002, outside the team, are "not found"',
        async () => {
          await user.goto(`/employees/${outsider.id}`);
          await expect(user.getByText('Employee not found')).toBeVisible({ timeout: 15_000 });
          expect((await user.request.get(`/api/employees/${outsider.id}`)).status()).toBe(404);
          expect((await user.request.get(`/api/employees/${outsider.id}/history`)).status()).toBe(
            404,
          );
        },
      );

      // EMP-E32 (/personal), EMP-E31, X-14 (Employee Documents)
      await step(
        'Personal data and employee documents are refused without the sensitive permission',
        async () => {
          expect((await user.request.get(`/api/employees/${report.id}/personal`)).status()).toBe(
            403,
          );
          const documents = await user.request.get('/api/employee-documents/query', {
            params: { pageIndex: 0, pageSize: 10 },
          });
          expect(documents.status()).toBe(403);
          await user.goto('/employees/documents');
          await expect(user).toHaveURL(/\/forbidden$/);
          await expect(user.getByText('You do not have access to this page')).toBeVisible();
        },
      );

      await step('HR adds Payroll View to the role', async () => {
        await grant(page, TEAM_ROLE, ['Payroll View']);
      });

      // EMP-E28
      await step(`After a reload ${label(manager)} sees every employee`, async () => {
        await user.goto('/employees/list');
        await listLoaded(user);
        await expect(
          user.getByRole('navigation', { name: 'Main navigation' }).getByText('Payroll', {
            exact: true,
          }),
        ).toBeVisible();
        await expect(user.getByText(`of ${everyone} employees`).first()).toBeVisible({
          timeout: 15_000,
        });
        expect((await allItems<Person>(user, '/api/employees/query')).length).toBe(everyone);
      });

      // EMP-E28
      await step('The salary of EMP002 stays hidden: the Salary tab says "not found"', async () => {
        await user.goto(`/employees/${outsider.id}`);
        await expect(user.getByRole('heading', { level: 1, name: label(outsider) })).toBeVisible({
          timeout: 15_000,
        });
        await user.getByRole('tab', { name: 'Salary' }).click();
        await expect(user.getByRole('alert')).toContainText(
          `Employee #${outsider.id} was not found.`,
          { timeout: 15_000 },
        );
        const salary = await user.request.get(`/api/employees/${outsider.id}/salary-summary`);
        expect(salary.status()).toBe(404);
      });

      // EMP-E28: the own salary is the exception
      await step(`${label(manager)} may read their own salary summary`, async () => {
        const own = await user.request.get(`/api/employees/${manager.id}/salary-summary`);
        if (own.status() === 404) {
          expect(await own.text()).toContain('has no salary assignment yet');
        } else {
          expect(own.status()).toBe(200);
        }
      });
    } finally {
      await signedIn.context.close();
    }

    await step(`HR deletes the account of ${label(manager)}, then the role`, async () => {
      await deleteUserAndRole(page, label(manager), TEAM_ROLE);
      leftovers = false;
    });
  },
);

test(
  'X-RS-04: selecting a candidate on the do-not-rehire list needs an HR Administrator’s approval',
  flow(
    'X-RS-04',
    'A former employee who must not be hired again applies for a new vacancy (X-19). HR has put ' +
      'the person on the do-not-rehire list. The recruiter records the candidate with the same ' +
      'e-mail; the pipeline card says "Matches do-not-rehire list — contact HR", without naming ' +
      'the person or the reason (BLK-12). The candidate passes the interview, but selecting them ' +
      '(the hiring decision) is stopped: the server refuses it without an approval (BLK-15), and ' +
      'an HR Administrator is asked to approve with a reason; Cancel changes nothing. A reason ' +
      'over 300 characters is refused, 300 is accepted (BLK-18), the candidate moves to Selected ' +
      'with HR approval and the activity feed records the approval by application number only ' +
      '(BLK-16). Clean-up: the selection is rejected, the vacancy closed and the entry lifted.',
  ),
  async ({ page }) => {
    test.setTimeout(480_000);
    leftovers = true;
    const listReason = `${RUN_ID} fictional reason: serious misconduct (cross-module test)`;
    const approval = `${RUN_ID} fictional approval: second chance agreed by HR. `.padEnd(300, '.');
    const opening = `RS Gate Analyst ${RUN_ID}`;
    const candidateLast = `Applicant ${RUN_ID}`;
    const candidate = `Returning ${candidateLast}`;
    let former!: Former;
    let openingOption = '';

    await step('HR hires a fictional employee and records their termination (set-up)', async () => {
      former = await hireEmployee(page, 'Thiha', `Gate ${RUN_ID}`);
      gate.former = former;
      await terminate(page, former);
    });

    await step('HR puts the former employee on the do-not-rehire list, with a reason', async () => {
      await openProfile(page, former);
      await page.getByRole('button', { name: /to the do-not-rehire list$/ }).click();
      await dialogFocused(page);
      await alertDialog(page).getByLabel('Reason').fill(listReason);
      await alertDialog(page).getByRole('button', { name: 'Add to list' }).click();
      await expect(toast(page, `${former.name} was added to the do-not-rehire list.`)).toBeVisible({
        timeout: 15_000,
      });
      gate.listed = true;
      await expect(blacklistSection(page)).toContainText('On the do-not-rehire list since');
    });

    await step(`The recruiter drafts and publishes the vacancy "${opening}"`, async () => {
      gate.opening = opening;
      await page.goto('/recruitment/job-openings');
      await openDialog(page, 'Add job opening');
      await dialog(page).getByLabel('Job title').fill(opening);
      await chooseInDialog(page, 'Department', 'Human Resources');
      await chooseInDialog(page, 'Hiring manager', 'Su Myat Noe (EMP002)');
      await dialog(page).getByLabel('Vacancies').fill('1');
      await dialog(page)
        .getByLabel('Closing date')
        .fill(`${new Date().getFullYear() + 1}-03-31`);
      await dialog(page)
        .getByLabel('Description')
        .fill(`Fictional vacancy for test run ${RUN_ID}.`);
      await dialog(page).getByRole('button', { name: 'Create job opening' }).click();
      await expect(toast(page, `Job opening "${opening}" created successfully.`)).toBeVisible();
      const row = await findRow(page, OPENING_SEARCH, opening);
      const code = /JOB-\d{4}-\d{3}/.exec(await row.innerText())?.[0];
      expect(code, 'the vacancy gets a JOB-yyyy-nnn code').toBeTruthy();
      openingOption = `${opening} (${code})`;
      await rowMenu(row, 'Publish');
      await expect(toast(page, `"${opening}" is now open.`)).toBeVisible();
    });

    await step(
      'The recruiter records the candidate with the former employee’s e-mail',
      async () => {
        gate.candidate = candidateLast;
        await page.goto('/recruitment/candidates');
        await openDialog(page, 'Add candidate');
        await dialog(page).getByLabel('First name').fill('Returning');
        await dialog(page).getByLabel('Last name').fill(candidateLast);
        await dialog(page).getByLabel('Email').fill(former.email.toUpperCase());
        await dialog(page).getByLabel('Phone').fill('+95 9 777 000 456');
        await dialog(page).getByRole('button', { name: 'Create candidate' }).click();
        await expect(toast(page, `Candidate "${candidate}" created successfully.`)).toBeVisible();
      },
    );

    await step(`${candidate} applies for the vacancy (recorded by the recruiter)`, async () => {
      await page.goto('/recruitment/pipeline');
      await loaded(page);
      await expect(async () => {
        if (!(await dialog(page).isVisible())) {
          await page.getByRole('button', { name: 'Add application' }).click();
        }
        await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 20_000 });
      await dialogFocused(page);
      await chooseInDialog(page, 'Job opening', openingOption);
      await chooseInDialog(page, 'Candidate', `${candidate} (${former.email})`);
      await dialog(page).getByRole('button', { name: 'Create application' }).click();
      await expect(toast(page, 'Application added.')).toBeVisible();
    });

    // BLK-12 (the pipeline card)
    await step(
      'The pipeline card is flagged, without the person’s name or the reason',
      async () => {
        await openPipeline(page, openingOption);
        const applied = card(page, 'Applied', candidate);
        await expect(applied).toContainText(MATCH);
        await expect(applied).not.toContainText(former.name);
        await expect(page.getByText(listReason)).toHaveCount(0);
      },
    );

    await step('The recruiter screens the candidate', async () => {
      await cardAction(page, 'Applied', candidate, 'Move to Screening');
      await expect(toast(page, `${candidate} moved to Screening.`)).toBeVisible();
      await expect(card(page, 'Screening', candidate)).toBeVisible();
    });

    await step('The recruiter books an interview today with Thura Aung', async () => {
      await bookInterview(page, `${candidate} — ${opening}`);
    });

    await step('The interviewer records the result: score 5, "Strong hire"', async () => {
      const row = await interviewRow(page);
      await rowMenu(row, 'Edit');
      await dialogFocused(page);
      await chooseInDialog(page, 'Status', 'Completed');
      await dialog(page).getByLabel('Score (1–5)').fill('5');
      await chooseInDialog(page, 'Recommendation', 'Strong hire');
      await dialog(page).getByLabel('Feedback').fill(`Fictional: strong candidate (${RUN_ID}).`);
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(toast(page, /Interview ".*" updated successfully\./)).toBeVisible();
      await expect(row).toContainText('Completed');
    });

    // BLK-15 as seen by an HR Administrator, BLK-16 (the prompt), Cancel
    await step(
      'Selecting asks HR to approve the hire; HR cancels and nothing changes',
      async () => {
        await openPipeline(page, openingOption);
        await cardAction(page, 'Interview', candidate, 'Move to Selected');
        await dialogFocused(page);
        await expect(alertDialog(page)).toContainText('Approve hire of a do-not-rehire match?');
        await expect(alertDialog(page)).toContainText(
          `${candidate} matches the do-not-rehire list.`,
        );
        await expect(alertDialog(page)).not.toContainText(former.name);
        await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(card(page, 'Interview', candidate)).toBeVisible();
        await expect(card(page, 'Selected', candidate)).toHaveCount(0);
      },
    );

    let applicationId = 0;
    // BLK-15, BLK-18 (301 characters)
    await step(
      'The server refuses the selection without a reason (409) and with 301 characters (400)',
      async () => {
        interface Application {
          id: number;
          candidateId: number;
          stage: string;
          rowVersion: string;
        }
        const candidates = (await (await page.request.get('/api/candidates')).json()) as {
          id: number;
          lastName: string;
        }[];
        const candidateId = candidates.find((c) => c.lastName === candidateLast)!.id;
        const application = async () =>
          ((await (await page.request.get('/api/applications')).json()) as Application[]).find(
            (a) => a.candidateId === candidateId,
          )!;
        const before = await application();
        applicationId = before.id;
        const path = `/api/applications/${before.id}/stage`;

        const refused = await send(page, 'POST', path, {
          rowVersion: before.rowVersion,
          stage: 'Selected',
        });
        expect(refused.status()).toBe(409);
        expect(await refused.text()).toContain(
          'This candidate matches the do-not-rehire list. An HR Administrator must approve the hire with a reason.',
        );

        const tooLong = await send(page, 'POST', path, {
          rowVersion: before.rowVersion,
          stage: 'Selected',
          blacklistOverrideReason: approval + '.',
        });
        expect(tooLong.status()).toBe(400);
        expect(await tooLong.text()).toContain('blacklistOverrideReason');
        expect((await application()).stage).toBe('Interview');
      },
    );

    // BLK-16, BLK-18 (300 characters)
    await step('HR approves the hire with a reason of 300 characters', async () => {
      await openPipeline(page, openingOption);
      await cardAction(page, 'Interview', candidate, 'Move to Selected');
      await dialogFocused(page);
      await alertDialog(page).getByLabel('Approval reason').fill(approval);
      await expect(alertDialog(page).getByLabel('Approval reason')).toHaveValue(approval);
      await alertDialog(page).getByRole('button', { name: 'Approve hire' }).click();
      await expect(toast(page, `${candidate} moved to Selected with HR approval.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(card(page, 'Selected', candidate)).toBeVisible();
      // The reason is stored on the application but never shown on the card.
      await expect(card(page, 'Selected', candidate)).not.toContainText('fictional approval');
    });

    // BLK-16 (activity)
    await step('The activity feed records the approval by application number only', async () => {
      await page.goto('/dashboard');
      await loaded(page);
      const line = activityCard(page)
        .locator('li')
        .filter({
          hasText: `Hire of application #${applicationId} approved despite a do-not-rehire match`,
        });
      await expect(line).toHaveCount(1, { timeout: 15_000 });
      await expect(line).not.toContainText(former.name);
      await expect(line).not.toContainText('fictional approval');
    });

    await step('Clean-up: the recruiter rejects the selection with a reason', async () => {
      await openPipeline(page, openingOption);
      await cardAction(page, 'Selected', candidate, /Reject/);
      await dialogFocused(page);
      await alertDialog(page).getByLabel('Reason').fill(`${RUN_ID} test clean-up`);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(toast(page, `${candidate} rejected.`)).toBeVisible();
      await expect(card(page, 'Rejected', candidate)).toBeVisible();
    });

    await step('Clean-up: the recruiter closes the vacancy after confirming', async () => {
      await page.goto('/recruitment/job-openings');
      const row = await findRow(page, OPENING_SEARCH, opening);
      await expect(row).toContainText('Open');
      await rowMenu(row, 'Close opening');
      await expect(alertDialog(page)).toContainText('will stop accepting applications');
      await alertDialog(page).getByRole('button', { name: 'Close opening' }).click();
      await expect(toast(page, `"${opening}" is now closed.`)).toBeVisible();
      await expect(row).toContainText('Closed');
    });

    await step('Clean-up: HR lifts the do-not-rehire entry with a reason', async () => {
      await openProfile(page, former);
      await blacklistSection(page).getByRole('button', { name: 'Lift entry' }).click();
      await expect(dialog(page)).toContainText('Lift do-not-rehire entry?');
      await dialog(page).getByLabel('Reason for lifting').fill(`${RUN_ID} test clean-up`);
      await dialog(page).getByRole('button', { name: 'Lift entry' }).click();
      await expect(
        toast(page, `The do-not-rehire entry for ${former.name} was lifted.`),
      ).toBeVisible({ timeout: 15_000 });
      await expect(blacklistSection(page)).toContainText('Not on the do-not-rehire list.');
    });
    leftovers = false;
  },
);
