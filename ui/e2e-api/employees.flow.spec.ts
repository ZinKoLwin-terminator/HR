import {
  APIRequestContext,
  APIResponse,
  Browser,
  expect,
  Locator,
  Page,
  Request,
  test,
} from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { closeFilters, openFilters } from '../e2e/filters';
import {
  activeFilters,
  alertDialog,
  blockWebFonts,
  chooseFilter,
  chooseInDialog,
  customRange,
  dialog,
  dialogFocused,
  flow,
  listLoaded,
  loaded,
  openDialog,
  openMenu,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { hireFictional } from './real-world-support';
import { SESSION_FILE } from './session';

/**
 * Employee flows on the real system (UI → API → local database), signed in as an HR
 * Administrator. The tests hire their own fictional employees (last names and work emails carry
 * the run id), take them through promotion, transfer, exit and reinstatement, attach a document
 * and delete them again. Seeded employees (EMP001 to EMP060) are only read: a duplicate code or
 * email is refused before anything is saved. A safety net after the suite deletes whatever a
 * failed test left behind.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 3 where one exists. The business flows
 * are explained in docs/MODULE-HAPPY-PATHS.md section 3 and docs/MODULE-FORM-LOGIC.md section 3.
 */

const TAG = RUN_ID.slice(-5);
const runMail = RUN_ID.toLowerCase();

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

// ---- Helpers for this module --------------------------------------------------------------

interface Hire {
  first: string;
  last: string;
  email: string;
  company?: string;
  branch?: string;
  department?: string;
  position?: string;
  manager?: string;
  /** Cash: the hire is paid in cash and gets no bank account (EMP-E35). Bank by default. */
  payment?: 'Cash';
}

interface Hired {
  id: number;
  code: string;
  name: string;
}

const toast = (page: Page, text: string | RegExp) => page.getByText(text).first();
const formBanner = (page: Page) => page.locator('.form-banner[role="alert"]');

/** Picks an option of a select on the employee form (not in a dialog). */
async function choose(page: Page, name: string, option: string | RegExp) {
  await openSelect(page.getByRole('combobox', { name: new RegExp(`^${name}`) }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Opens the add-employee form and returns the code the system suggests. */
async function openAddForm(page: Page): Promise<string> {
  await page.goto('/employees/new');
  await expect(page.getByRole('heading', { level: 1, name: 'Add employee' })).toBeVisible();
  const code = page.getByLabel('Employee code');
  await expect(code).toHaveValue(/^EMP\d{3,}$/, { timeout: 15_000 });
  return code.inputValue();
}

/** The account number every hire of these tests gets (fictional). */
const ACCOUNT_NUMBER = '123456789012';

/** Fills every required field of the add-employee form with fictional data. */
async function fillHire(page: Page, h: Hire) {
  await page.locator('#sec-personal').getByLabel('Full name').fill(`${h.first} ${h.last}`);
  await page
    .getByRole('radiogroup', { name: 'Gender' })
    .getByRole('radio', { name: 'Female' })
    .click();
  await page.getByLabel('Date of birth').fill('1996-04-12');
  await choose(page, 'Marital status', 'Single');
  await page.getByLabel('National ID').fill('12/KaMaYa(N)123456');
  await page.getByLabel('Work email').fill(h.email);
  await page.getByLabel('Mobile phone').fill('+95 9 123 456 789');
  await page.getByLabel('Address line 1').fill('No. 5, Parami Road');
  await page.getByLabel('City').fill('Yangon');
  // Emergency contact: "Full name" and "Phone" (exact, so not "Mobile phone").
  await page
    .locator('#sec-emergency')
    .getByRole('textbox', { name: 'Full name', exact: true })
    .fill('Htay Win');
  await choose(page, 'Relationship', 'Father');
  await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 987 654 321');
  await choose(page, 'Company', h.company ?? 'APEX Technologies');
  await choose(page, 'Branch', h.branch ?? 'Yangon Head Office');
  await choose(page, 'Department', h.department ?? 'Human Resources');
  await choose(page, 'Position', h.position ?? 'HR Executive');
  if (h.manager) await choose(page, 'Reports to', h.manager);
  if (h.payment === 'Cash') {
    await methodGroup(page).getByRole('radio', { name: 'Cash' }).click();
    return;
  }
  await page.getByLabel('Bank name').fill('KBZ Bank');
  await page.getByLabel('Account holder name').fill(`${h.first} ${h.last}`.toUpperCase());
  await page.getByLabel('Account number').fill(ACCOUNT_NUMBER);
}

const created: number[] = [];

/** Saves the add-employee form and returns the new employee once the profile has opened. */
async function saveHire(page: Page, h: Hire, code: string): Promise<Hired> {
  const name = `${h.first} ${h.last}`;
  await page.getByRole('button', { name: 'Create employee' }).click();
  await expect(toast(page, `Employee "${name}" created successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page).toHaveURL(/\/employees\/\d+$/);
  const id = Number(/\/employees\/(\d+)$/.exec(page.url())![1]);
  created.push(id);
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  return { id, code, name };
}

async function hire(page: Page, h: Hire): Promise<Hired> {
  const code = await openAddForm(page);
  await fillHire(page, h);
  return saveHire(page, h, code);
}

/**
 * Opens the edit form. The account number loads masked ("********9012"); left as it is, a save
 * keeps the stored number (EMP-RS-02), so the edits below never retype it.
 */
async function openEdit(page: Page, who: Hired) {
  await page.goto(`/employees/${who.id}/edit`);
  await expect(page.getByRole('heading', { level: 1, name: 'Edit employee' })).toBeVisible();
  await expect(page.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
    new RegExp(`^${who.name.split(' ')[0]} `),
    {
      timeout: 15_000,
    },
  );
}

async function saveEdit(page: Page, who: Hired) {
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(toast(page, `Employee "${who.name}" updated successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page).toHaveURL(new RegExp(`/employees/${who.id}$`));
}

/** Opens the History tab of the profile on screen and returns the entry with this title. */
async function historyEntry(page: Page, title: string | RegExp): Promise<Locator> {
  await page.getByRole('tab', { name: 'History' }).click();
  await loaded(page);
  const entry = page.locator('.timeline li').filter({ hasText: title });
  await expect(entry).toHaveCount(1, { timeout: 15_000 });
  return entry;
}

async function deleteFromProfile(page: Page, who: Hired) {
  await page.goto(`/employees/${who.id}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete employee' }).click();
  await expect(alertDialog(page)).toContainText(`${who.name} (${who.code})`);
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
}

/** Searches the generic list and waits until exactly the asked-for row is left. */
async function findOne(page: Page, search: RegExp, text: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: search }).fill(text);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(text);
  return rows(page).first();
}

/**
 * Sends a request from inside the signed-in app (the session cookie and the anti-forgery token
 * come from the browser). Used to look up ids and to show that the server itself refuses what
 * the screens never send; every business action of the tests goes through the screens.
 */
async function callApi(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; text: string }> {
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
      return { status: response.status, text: await response.text() };
    },
    { method, path, body },
  );
}

async function getJson<T>(page: Page, path: string): Promise<T> {
  const response = await callApi(page, 'GET', path);
  expect(response.status, `GET ${path}`).toBe(200);
  return JSON.parse(response.text) as T;
}

/** The database id of a seeded employee, looked up by employee code. */
async function employeeIdOf(page: Page, code: string): Promise<number> {
  const found = await getJson<{ items: { id: number; employeeCode: string }[] }>(
    page,
    `/api/employees/query?search=${code}&pageIndex=0&pageSize=5`,
  );
  const match = found.items.find((e) => e.employeeCode === code);
  expect(match, `employee ${code}`).toBeDefined();
  return match!.id;
}

/** The day `offset` days from today (0 = today), as yyyy-MM-dd in local time. */
function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ---- Helpers of the payment, background and photo tests (EMP-RS-15 to EMP-RS-22) -----------

/** The Bank transfer / Cash choice in the Salary payment section. */
const methodGroup = (page: Page) => page.getByRole('radiogroup', { name: /^Payment method/ });
/** A section card of the employee form (`#sec-bank`, `#sec-family`, `#sec-photo`, ...). */
const formSection = (page: Page, id: string) => page.locator(`#sec-${id}`);
/** The label above a field of the Salary payment section: "Bank name *" or "Bank name (optional)". */
const bankLabel = (page: Page, name: string) =>
  formSection(page, 'bank').locator('label.above').filter({ hasText: name });
const BANK_FIELDS = ['Bank name', 'Account holder name', 'Account number'] as const;
/** A background row: a fieldset whose legend reads "Family member 1" and the like. */
const bgRow = (page: Page, legend: string) =>
  page.getByRole('group', { name: legend, exact: true });
const bgTable = (page: Page, caption: string) => page.getByRole('table', { name: caption });
const bgRows = (page: Page, caption: string) => bgTable(page, caption).locator('tbody tr');
/** The Salary payment card of the profile's Overview tab. */
const payCard = (page: Page) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name: 'Salary payment' }) });

const CASH_BANK_HINT = 'Leave empty to pay salary in cash, or keep an account on file.';
const CASH_KEEPS_ACCOUNT_HINT =
  'The account stays on file; salary is paid in cash while the method is Cash.';
const ACCOUNT_KEPT_NOTE = 'A bank account is kept on file but not paid into.';
const NO_ACCOUNT_NOTE = 'No bank account yet: payslips are paid in cash until one is added.';
const OWN_METHOD = 'You cannot change your own payment method.';
const OWN_BANK = 'You cannot change your own bank account.';
const OWN_BACKGROUND = 'You cannot change your own family, work experience or qualifications.';
const METHOD_NEEDS_BANK_HINT =
  'Only a user with the bank account permission can change the payment method.';
const METHOD_NEEDS_BANK =
  'Changing the payment method needs the bank account permission (employees:EditBank).';
const ROLE_READONLY = 'Your role can view this but not change it.';

/** Two fictional 1 × 1 pictures (a white and a black pixel). */
const PNG_A = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_B = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
/** PNG_A with a header that claims 5000 × 1 pixels: a small file that would decode to a huge bitmap. */
const PNG_TOO_WIDE = (() => {
  const wide = Buffer.from(PNG_A);
  wide.writeUInt32BE(5000, 16);
  return wide;
})();
const png = (name: string, buffer: Buffer) => ({ name, mimeType: 'image/png', buffer });

/** Every request the page sends to the employees API, with its JSON body when it has one. */
function recordRequests(page: Page) {
  const sent: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
  const onRequest = (r: Request) => {
    const path = new URL(r.url()).pathname;
    if (!path.startsWith('/api/employees')) return;
    let body: Record<string, unknown> | null;
    try {
      body = r.postDataJSON() as Record<string, unknown> | null;
    } catch {
      body = null; // multipart (the photo)
    }
    sent.push({ method: r.method(), path, body });
  };
  page.on('request', onRequest);
  return {
    sent,
    clear: () => sent.splice(0),
    stop: () => page.off('request', onRequest),
  };
}

/** The newest activity messages (newest first), read as HR. */
async function activityMessages(page: Page): Promise<string[]> {
  const found = await getJson<{ items: { message: string }[] }>(
    page,
    '/api/activity/query?pageIndex=0&pageSize=100',
  );
  return found.items.map((i) => i.message);
}

/** The employee as the API gives it to the caller (`GET /api/employees/{id}`). */
interface EmployeeDto {
  id: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  gender: string;
  workEmail: string;
  photoUrl: string | null;
  companyId: number;
  branchId: number;
  departmentId: number;
  sectionId: number | null;
  positionId: number;
  jobGradeId: number;
  managerId: number | null;
  shiftId: number | null;
  employmentType: string;
  joiningDate: string;
  probationEndDate: string | null;
  bankAccountMasked: string | null;
  paymentMethod: 'Bank' | 'Cash';
  rowVersion: string;
}

/** The body of `PUT /api/employees/{id}` that keeps the record as it is, apart from `changes`. */
function employmentBody(e: EmployeeDto, changes: Partial<EmployeeDto> = {}) {
  const merged = { ...e, ...changes };
  return {
    employeeCode: merged.employeeCode,
    firstName: merged.firstName,
    lastName: merged.lastName,
    gender: merged.gender,
    workEmail: merged.workEmail,
    photoUrl: merged.photoUrl,
    companyId: merged.companyId,
    branchId: merged.branchId,
    departmentId: merged.departmentId,
    sectionId: merged.sectionId,
    positionId: merged.positionId,
    jobGradeId: merged.jobGradeId,
    managerId: merged.managerId,
    shiftId: merged.shiftId,
    employmentType: merged.employmentType,
    joiningDate: merged.joiningDate,
    probationEndDate: merged.probationEndDate,
    paymentMethod: merged.paymentMethod,
    rowVersion: merged.rowVersion,
  };
}

/** One family member for `PUT /api/employees/{id}/background` (fictional). */
const familyRow = (n: number) => ({
  id: null,
  name: `Sample Relative ${n}`,
  relationship: 'Sibling',
  dateOfBirth: null,
  occupation: null,
  phone: null,
  isDependent: false,
});

/** Uploads a photo the way the screen does (multipart `file` + `rowVersion`), from inside the app. */
async function uploadPhoto(
  page: Page,
  id: number,
  rowVersion: string,
  file: Buffer,
): Promise<{ status: number; text: string }> {
  return page.evaluate(
    async ({ id, rowVersion, bytes }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const body = new FormData();
      body.append('rowVersion', rowVersion);
      body.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'photo.png');
      const response = await fetch(`/api/employees/${id}/photo`, {
        method: 'POST',
        headers: { 'X-XSRF-TOKEN': xsrf },
        body,
      });
      return { status: response.status, text: await response.text() };
    },
    { id, rowVersion, bytes: [...file] },
  );
}

/** Deletes one of this run's hires from its profile, after the confirmation. */
async function deleteHire(page: Page, who: Hired) {
  await deleteFromProfile(page, who);
  await expect(toast(page, `Employee "${who.name}" deleted.`)).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/employees\/list$/);
}

/** The throwaway role of EMP-RS-20, deleted again by the test (or by the safety net). */
const EMP_ROLE = `RS Emp Editor ${RUN_ID}`;

/**
 * The items of a list answer. An answer that is not a JSON list (an expired session answers 401)
 * gives none and a note, so the safety net reports what it could not check instead of crashing.
 */
async function itemsOf<T>(response: APIResponse, what: string, left: string[]): Promise<T[]> {
  if (!response.ok()) {
    left.push(`${what}: HTTP ${response.status()}, not checked`);
    return [];
  }
  const body = (await response.json().catch(() => null)) as { items?: T[] } | null;
  if (!Array.isArray(body?.items)) {
    left.push(`${what}: not a JSON list, not checked`);
    return [];
  }
  return body.items;
}

/** Safety net: deletes, through the API, what a failed test of this run left behind. */
async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const left: string[] = [];
  // Sign-in accounts of this run's hires (EMP-RS-14, EMP-RS-20) go before their employees. The
  // users list is searched by name, and the hires' last names carry the run id.
  const users = await api.get('/api/users/query', {
    params: { search: RUN_ID, pageIndex: 0, pageSize: 50 },
  });
  const accounts = (
    await itemsOf<{ id: number; employeeId: number; displayName: string; rowVersion: string }>(
      users,
      'users',
      left,
    )
  ).filter((u) => created.includes(u.employeeId));
  for (const account of accounts) {
    const deleted = await api.delete(`/api/users/${account.id}`, {
      data: { rowVersion: account.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`user ${account.displayName}`);
  }
  // The throwaway role of EMP-RS-20 (its account is gone by now). Seeded roles are never touched.
  const roles = await api.get('/api/roles');
  const roleList = roles.ok()
    ? ((await roles.json().catch(() => [])) as { id: number; name: string; rowVersion: string }[])
    : [];
  if (!roles.ok()) left.push(`roles: HTTP ${roles.status()}, not checked`);
  for (const role of roleList.filter((r) => r.name === EMP_ROLE)) {
    const deleted = await api.delete(`/api/roles/${role.id}`, {
      data: { rowVersion: role.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`role ${role.name}`);
  }
  // Documents of this run (EMP-RS-05, EMP-RS-12): their titles carry the run id.
  const documents = await api.get('/api/employee-documents/query', {
    params: { search: RUN_ID, pageIndex: 0, pageSize: 50 },
  });
  const ownDocuments = (
    await itemsOf<{ id: number; title: string; rowVersion: string }>(documents, 'documents', left)
  ).filter((d) => d.title.includes(RUN_ID));
  for (const document of ownDocuments) {
    const deleted = await api.delete(`/api/employee-documents/${document.id}`, {
      data: { rowVersion: document.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`document ${document.title}`);
  }
  // Direct reports first (they were hired later), then their managers.
  for (const id of [...created].reverse()) {
    const found = await api.get(`/api/employees/${id}`);
    if (found.status() === 404) continue;
    if (!found.ok()) {
      left.push(`employee #${id}: HTTP ${found.status()}, not checked`);
      continue;
    }
    const { rowVersion, employeeCode } = (await found.json()) as {
      rowVersion: string;
      employeeCode: string;
    };
    const deleted = await api.delete(`/api/employees/${id}`, { data: { rowVersion }, headers });
    if (!deleted.ok()) left.push(`employee ${employeeCode}: ${await deleted.text()}`);
  }
  for (const resource of ['positions', 'departments']) {
    const found = await api.get(`/api/${resource}/query`, {
      params: { search: TAG, pageIndex: 0, pageSize: 50 },
    });
    const items = (
      await itemsOf<{ id: number; code: string; rowVersion: string }>(found, resource, left)
    ).filter((i) => i.code.includes(TAG));
    for (const item of items) {
      const deleted = await api.delete(`/api/${resource}/${item.id}`, {
        data: { rowVersion: item.rowVersion },
        headers,
      });
      if (!deleted.ok()) left.push(`${resource} ${item.code}`);
    }
  }
  return left;
}

let leftovers = false;

test.afterAll(async ({ playwright }, testInfo) => {
  if (!leftovers) return;
  const api = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: SESSION_FILE,
  });
  const left = await removeLeftovers(api);
  await api.dispose();
  if (left.length) console.warn(`Employee records of ${RUN_ID} left behind:`, left);
});

// ---- Tests --------------------------------------------------------------------------------

/** The fictional hire that the first tests take through their working life. */
const nilar: Hire = {
  first: 'Nilar',
  last: `Htay ${RUN_ID}`,
  email: `nilar.htay.${runMail}@apexhorizon.example`,
};
let hired: Hired;

test(
  'EMP-RS-01: HR registers a new hire, and the form checks the data first',
  flow(
    'EMP-RS-01',
    'A new person joins the company. HR opens the add-employee form, where the system has already ' +
      'suggested the next employee number. The form refuses an incomplete or impossible record: ' +
      'required details missing, an applicant younger than 16, a probation that ends before the ' +
      'person starts, a phone number that is not a number. Once the details are right HR saves; ' +
      'choosing the position fills in its job grade. The new employee’s profile opens with every ' +
      'tab, the history records that they joined, and no salary is assigned yet.',
  ),
  async ({ page }) => {
    // EMP-E08, EMP-E09, EMP-E10 (client side), EMP-E11, EMP-E12, EMP-E13, EMP-E04, EMP-E23
    leftovers = true;
    let code = '';

    await step('HR opens the add-employee form; the next employee code is suggested', async () => {
      code = await openAddForm(page);
      await expect(page.getByRole('combobox', { name: /^Employment status/ })).toContainText(
        'Probation',
      );
    });

    await step('HR presses Create on the empty form and is shown what is missing', async () => {
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(formBanner(page)).toContainText(/\d+ fields? needs? your attention/);
      await expect(page.locator('#sec-personal').getByText('Full name is required.')).toBeVisible();
    });

    await step(
      'A 15-year-old, a phone "abc" and a probation ending too early are refused',
      async () => {
        const today = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        // One day short of 16 years: still too young. The minimum age is 16 since 2026-12-06
        // (commit fdedd53, "Lower the minimum employee age from 18 to 16").
        const young = new Date(today.getFullYear() - 16, today.getMonth(), today.getDate() + 1);
        await page
          .getByLabel('Date of birth')
          .fill(`${young.getFullYear()}-${pad(young.getMonth() + 1)}-${pad(young.getDate())}`);
        await page.getByLabel('Mobile phone').fill('abc');
        await page.getByLabel('Probation end date').fill('2020-01-01');
        await page.getByLabel('Nationality').click();
        await expect(page.getByText('Employee must be at least 16 years old.')).toBeVisible();
        await expect(page.getByText(/Enter a valid phone number/)).toBeVisible();
        await expect(page.getByText('End date must be on or after the start date.')).toBeVisible();
      },
    );

    await step('Exactly 16 years old is old enough', async () => {
      const today = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      await page
        .getByLabel('Date of birth')
        .fill(`${today.getFullYear() - 16}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`);
      await page.getByLabel('Nationality').click();
      await expect(page.getByText('Employee must be at least 16 years old.')).toBeHidden();
    });

    await step('HR fills in the hire’s details; the position brings its job grade', async () => {
      await page.getByLabel('Probation end date').fill('');
      await fillHire(page, nilar);
      await expect(page.getByRole('combobox', { name: /^Job grade/ })).toContainText('G2');
    });

    await step('HR saves the new employee and the profile opens', async () => {
      hired = await saveHire(page, nilar, code);
      await expect(page.getByText('HR Executive · Human Resources')).toBeVisible();
      await expect(page.getByLabel('Employee summary')).toContainText('Probation');
      await expect(page.getByLabel('Employee summary').locator('.hero__code')).toContainText(code);
    });

    await step('The history records that the employee joined as HR Executive', async () => {
      const joined = await historyEntry(page, 'Joined as HR Executive');
      await expect(joined).toContainText('Joined');
      await expect(joined).toContainText(/recorded by Su Myat Noe/i);
    });

    await step('Every profile tab opens; no salary is assigned yet', async () => {
      for (const tab of ['Overview', 'Employment', 'Documents', 'Attendance', 'Leave']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.getByRole('tab', { name: tab, selected: true })).toBeVisible();
        await loaded(page);
      }
      await page.getByRole('tab', { name: 'Salary' }).click();
      await expect(page.getByRole('alert').filter({ hasText: /no salary assignment/ })).toBeVisible(
        { timeout: 15_000 },
      );
    });

    await step('HR finds the new hire in the employee list by name', async () => {
      await page.goto('/employees/list');
      const row = await findOne(page, /Search by employee code/, nilar.last);
      await expect(row).toContainText(code);
      await expect(row).toContainText('Probation');
    });
  },
);

test(
  'EMP-RS-02: HR corrects a phone number without having to retype the bank account',
  flow(
    'EMP-RS-02',
    'Employee records change all the time: a new phone number, a new position, a resignation. ' +
      'The bank account number is sensitive, so the edit form shows it masked (only the last four ' +
      'digits). HR must still be able to save any other correction without knowing or retyping ' +
      'the full account number; the system keeps the stored number as it is.',
  ),
  async ({ page }) => {
    // EMP-E33
    await step('HR opens the employee’s record for editing', async () => {
      await openEdit(page, hired);
      await expect(page.getByLabel('Account number')).toHaveValue(
        new RegExp(`^\\*+${ACCOUNT_NUMBER.slice(-4)}$`),
      );
    });
    await step('HR changes only the mobile phone and saves', async () => {
      await page.getByLabel('Mobile phone').fill('+95 9 555 000 111');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText('Account number has an invalid format.')).toBeHidden();
      await expect(toast(page, `Employee "${hired.name}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
    });
    await step('The phone is saved and the account number is still the stored one', async () => {
      await openEdit(page, hired);
      await expect(page.getByLabel('Mobile phone')).toHaveValue('+95 9 555 000 111');
      await expect(page.getByLabel('Account number')).toHaveValue(
        new RegExp(`^\\*{${ACCOUNT_NUMBER.length - 4}}${ACCOUNT_NUMBER.slice(-4)}$`),
      );
    });
    await step('A changed account number is still checked: letters are refused', async () => {
      await page.getByLabel('Account number').fill('1234abcd5678');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText('Account number has an invalid format.')).toBeVisible();
    });
  },
);

test(
  'EMP-RS-03: a move to a higher grade is a promotion, a move at the same level a transfer',
  flow(
    'EMP-RS-03',
    'An employee changes job. When the new position’s grade is higher than the old one, the ' +
      'system records a promotion; when the grade level stays the same, it records a transfer. ' +
      'Both are written into the employee’s history automatically, so HR never has to keep a ' +
      'separate record of career moves.',
  ),
  async ({ page }) => {
    // EMP-E18 (with our own employee instead of EMP046)
    await step('HR moves the employee from HR Executive (G2) to Payroll Officer (G3)', async () => {
      await openEdit(page, hired);
      await expect(page.getByLabel('Employee code')).toBeDisabled();
      await choose(page, 'Position', 'Payroll Officer');
      await expect(page.getByRole('combobox', { name: /^Job grade/ })).toContainText('G3');
      await saveEdit(page, hired);
      await expect(page.getByText('Payroll Officer · Human Resources')).toBeVisible();
    });

    await step('The history records a promotion', async () => {
      const entry = await historyEntry(page, 'Promoted: HR Executive → Payroll Officer');
      await expect(entry).toContainText('Promotion');
    });

    await step('HR moves the employee to Talent Acquisition Specialist (also G3)', async () => {
      await openEdit(page, hired);
      await choose(page, 'Position', 'Talent Acquisition Specialist');
      await saveEdit(page, hired);
    });

    await step('The history records a transfer, not a promotion', async () => {
      const entry = await historyEntry(
        page,
        'Moved: Payroll Officer → Talent Acquisition Specialist',
      );
      await expect(entry).toContainText('Transfer');
    });
  },
);

test(
  'EMP-RS-04: HR records a resignation, then takes the employee back',
  flow(
    'EMP-RS-04',
    'When someone leaves, HR sets the status to Resigned and gives the last working day. The exit ' +
      'date is required and cannot be before the joining date. The exit is written to the history. ' +
      'If the person comes back, HR sets a current status again: the system clears the exit date ' +
      'and records the reinstatement.',
  ),
  async ({ page }) => {
    // Exit and reinstate rules, docs/MODULE-FORM-LOGIC.md § 3 "Exit"; EMP-E17 (client side)
    const exitDate = page.getByLabel('Exit date');

    await step(
      'HR marks the employee as Resigned without an exit date and is stopped',
      async () => {
        await openEdit(page, hired);
        await choose(page, 'Employment status', 'Resigned');
        await page.getByRole('button', { name: 'Save changes' }).click();
        await expect(formBanner(page)).toContainText(/1 field needs your attention/);
        await expect(page.getByText('Exit date is required.')).toBeVisible();
      },
    );

    await step('An exit date before the joining date is refused', async () => {
      await exitDate.fill('2020-01-01');
      await page.getByLabel('Nationality').click();
      await expect(page.getByText('End date must be on or after the start date.')).toBeVisible();
    });

    await step('HR gives today as the last working day and saves', async () => {
      const joining = await page.getByLabel('Joining date').inputValue();
      await exitDate.fill(joining);
      await saveEdit(page, hired);
      await expect(page.getByLabel('Employee summary')).toContainText('Resigned');
    });

    await step('The history records the exit', async () => {
      const entry = await historyEntry(page, 'Status changed to Resigned');
      await expect(entry).toContainText('Exit');
    });

    await step('HR takes the employee back as Active', async () => {
      await openEdit(page, hired);
      await choose(page, 'Employment status', 'Active');
      await saveEdit(page, hired);
      await expect(page.getByLabel('Employee summary')).toContainText('Active');
    });

    await step('The history records the reinstatement and the exit date is cleared', async () => {
      await historyEntry(page, 'Reinstated as Active');
      await openEdit(page, hired);
      await expect(exitDate).toHaveValue('');
    });
  },
);

test(
  'EMP-RS-05: HR files a document for the employee, filters, updates and deletes it',
  flow(
    'EMP-RS-05',
    'HR keeps a register of each employee’s papers, such as the signed employment contract. Only ' +
      'PDF, Word or image files are accepted. In this demo the system keeps the file’s name and ' +
      'dates, not the file itself. HR can find a document by type, record its expiry date later ' +
      'and delete it after confirming.',
  ),
  async ({ page }) => {
    // EMP-E20, EMP-E21, EMP-E29 (with our own employee instead of EMP002)
    const title = `Contract ${RUN_ID}`;
    const search = /Search by title/;
    const file = dialog(page).locator('input[type=file]');

    await step('HR adds a document and first picks a program file, which is refused', async () => {
      await page.goto('/employees/documents');
      await openDialog(page, 'Add document');
      await chooseInDialog(page, 'Employee', `${hired.name} (${hired.code})`);
      await chooseInDialog(page, 'Document type', 'Employment Contract');
      await dialog(page).getByLabel('Title').fill(title);
      await file.setInputFiles({
        name: 'virus.exe',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('x'),
      });
      await expect(
        dialog(page).getByText('Allowed file types: PDF, Word, PNG or JPG.'),
      ).toBeVisible();
    });

    await step('HR attaches the signed contract as a PDF and saves it', async () => {
      await file.setInputFiles({
        name: 'contract-2026.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 fictional'),
      });
      await expect(dialog(page).getByRole('textbox', { name: 'File' })).toHaveValue(
        'contract-2026.pdf',
      );
      await dialog(page).getByRole('button', { name: 'Create document' }).click();
      await expect(toast(page, `Document "${title}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      const row = await findOne(page, search, title);
      await expect(row).toContainText(`${hired.name} (${hired.code})`);
      await expect(row).toContainText('contract-2026.pdf');
    });

    await step('Filtering by type shows the contract only under Employment Contract', async () => {
      const filterBy = async (type: string) => {
        await openFilters(page);
        await openSelect(page.getByRole('combobox', { name: /^Type/ }));
        await page.getByRole('option', { name: type, exact: true }).click();
        await closeFilters(page);
      };
      await filterBy('Certificate');
      await expect(rows(page).filter({ hasText: title })).toHaveCount(0, { timeout: 15_000 });
      await filterBy('Employment Contract');
      await expect(rows(page).filter({ hasText: title })).toHaveCount(1, { timeout: 15_000 });
    });

    await step('HR records the contract’s expiry date', async () => {
      await rowMenu(await findOne(page, search, title), 'Edit');
      await dialogFocused(page);
      await dialog(page).getByLabel('Expiry date').fill('2027-06-30');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(toast(page, `Document "${title}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(await findOne(page, search, title)).toContainText(/in \d+ days/);
    });

    await step('HR deletes the document after confirming', async () => {
      await rowMenu(await findOne(page, search, title), 'Delete');
      await expect(alertDialog(page)).toContainText(`"${title}" will be permanently removed`);
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `Document "${title}" deleted.`)).toBeVisible({ timeout: 15_000 });
      await expect(rows(page).filter({ hasText: title })).toHaveCount(0);
    });
  },
);

test(
  'EMP-RS-06: a manager cannot be deleted while people report to them',
  flow(
    'EMP-RS-06',
    'Deleting an employee removes the record for good, so the system only allows it when nothing ' +
      'depends on the person. While someone reports to them, the delete is refused and HR must ' +
      'move the team first (or record an exit). Once the direct report is gone, the manager can ' +
      'be deleted too, each time after HR confirms.',
  ),
  async ({ page }) => {
    // EMP-E07 (with our own employees instead of EMP001), EMP-E06
    let report: Hired | undefined;

    await step('HR hires a second person who reports to the first one', async () => {
      report = await hire(page, {
        first: 'Aung',
        last: `Min ${RUN_ID}`,
        email: `aung.min.${runMail}@apexhorizon.example`,
        manager: `${hired.name} (${hired.code})`,
      });
      await page.getByRole('tab', { name: 'Employment' }).click();
      await expect(page.getByRole('link', { name: hired.name })).toBeVisible();
    });

    await step('HR tries to delete the manager and is refused', async () => {
      await deleteFromProfile(page, hired);
      const refusal = toast(page, /cannot be deleted because it is used by/);
      await expect(refusal).toBeVisible({ timeout: 15_000 });
      await expect(refusal).toContainText('1 direct report(s)');
      await expect(page).toHaveURL(new RegExp(`/employees/${hired.id}$`));
    });

    await step('HR deletes the direct report after confirming', async () => {
      await deleteFromProfile(page, report!);
      await expect(toast(page, `Employee "${report!.name}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page).toHaveURL(/\/employees\/list$/);
    });

    await step('Now nobody reports to the manager, so HR can delete them too', async () => {
      await deleteFromProfile(page, hired);
      await expect(toast(page, `Employee "${hired.name}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      // Searched by name: other suites of the same run keep employees that carry the run id
      // (the do-not-rehire suite's former employee stays by design).
      for (const who of [hired, report!]) {
        await page.getByRole('searchbox', { name: /Search by employee code/ }).fill(who.name);
        await expect(page.getByText('No employees found')).toBeVisible({ timeout: 15_000 });
      }
      await page.goto(`/employees/${hired.id}`);
      await expect(page.getByText('Employee not found')).toBeVisible({ timeout: 15_000 });
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-07: a code or work email already in use is refused, and leaving asks first',
  flow(
    'EMP-RS-07',
    'Every employee has their own employee code and work email, because sign-in, payslips and ' +
      'reports depend on them. If HR types the code or email of somebody else, the server refuses ' +
      'and nothing is saved. When HR then walks away from the half-filled form, the system asks ' +
      'before throwing the typing away.',
  ),
  async ({ page }) => {
    // EMP-E14, EMP-E15, EMP-E19
    const saved: number[] = [];
    page.on('response', (r) => {
      if (r.request().method() === 'POST' && /\/api\/employees$/.test(r.url()) && r.ok())
        saved.push(r.status());
    });
    const person: Hire = {
      first: 'Thida',
      last: `Win ${RUN_ID}`,
      email: `thida.win.${runMail}@apexhorizon.example`,
    };
    let suggested = '';

    await step('HR fills in a new hire but types the code EMP005 of Daniel Carter', async () => {
      suggested = await openAddForm(page);
      await fillHire(page, person);
      await page.getByLabel('Employee code').fill('EMP005');
      await page.getByRole('button', { name: 'Create employee' }).click();
      // Two banners: the fields to fix, and the server's reason the employee was not saved.
      const refused = formBanner(page).filter({ hasText: 'could not be saved' });
      await expect(refused).toContainText(/EMP005.*already exists/, { timeout: 15_000 });
    });

    await step('HR restores the code but types Daniel Carter’s work email', async () => {
      await page.getByLabel('Employee code').fill(suggested);
      await page.getByLabel('Work email').fill('daniel.carter@apexhorizon.example');
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(
        page.getByText('Work email "daniel.carter@apexhorizon.example" already exists.').first(),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveURL(/\/employees\/new$/);
    });

    await step('HR walks away; the system asks, and "Keep editing" keeps the form', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
      await alertDialog(page).getByRole('button', { name: 'Keep editing' }).click();
      await expect(page).toHaveURL(/\/employees\/new$/);
      await expect(page.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
        new RegExp(`^${person.first} `),
      );
    });

    await step('HR walks away again and discards the form; nothing was saved', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).toHaveURL(/\/employees\/list$/);
      expect(saved, 'no employee was created').toEqual([]);
    });
  },
);

test(
  'EMP-RS-08: an inactive department takes no new hires',
  flow(
    'EMP-RS-08',
    'A department that is being closed down is deactivated rather than deleted: the people ' +
      'already in it stay, but nobody new may be placed there. HR sets up a small department with ' +
      'one position, deactivates the department, and then tries to hire someone into it. The ' +
      'department is still offered in the form, but the server refuses the hire. Afterwards HR ' +
      'removes the unused position and department again.',
  ),
  async ({ page }) => {
    // ORG-E16 and X-03 (with our own department instead of MKT)
    test.setTimeout(150_000);
    leftovers = true;
    const department = { code: `DE-${TAG}`, name: `Closing Dept ${RUN_ID}` };
    const position = { code: `PE-${TAG}`, title: `Closing Clerk ${RUN_ID}` };

    /** The add page of an organization record (its own page, not a dialog). */
    const orgForm = page.locator('form.edit');
    const orgChoose = async (name: string, option: string) => {
      await openSelect(orgForm.getByRole('combobox', { name }));
      await page.getByRole('option', { name: option, exact: true }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
    };
    const openOrgAddPage = async (route: string, button: string) => {
      await page.goto(route);
      await listLoaded(page);
      await page.getByRole('button', { name: button }).click();
      await expect(page).toHaveURL(new RegExp(`${route}/new$`));
      await expect(page.getByRole('region', { name: 'Save' })).toBeVisible({ timeout: 15_000 });
    };

    await step('HR adds a department to the Yangon Head Office of APEX Technologies', async () => {
      await openOrgAddPage('/organization/departments', 'Add department');
      await orgChoose('Company', 'APEX Technologies');
      await orgChoose('Branch', 'Yangon Head Office');
      await orgForm.getByLabel('Department code').fill(department.code);
      await orgForm.getByLabel('Department name').fill(department.name);
      await page.getByRole('button', { name: 'Create department' }).click();
      await expect(
        toast(page, `Department "${department.name}" created successfully.`),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page).toHaveURL(/\/organization\/departments\/\d+$/);
    });

    await step('HR adds a position to the department', async () => {
      await openOrgAddPage('/organization/positions', 'Add position');
      await orgChoose('Department', department.name);
      await orgForm.getByLabel('Position code').fill(position.code);
      await orgForm.getByLabel('Position title').fill(position.title);
      await orgChoose('Job grade', 'G2 · Associate');
      await page.getByRole('button', { name: 'Create position' }).click();
      await expect(toast(page, `Position "${position.title}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page).toHaveURL(/\/organization\/positions\/\d+$/);
    });

    await step('HR deactivates the department', async () => {
      await page.goto('/organization/departments');
      const row = await findOne(page, /^Search by/, department.code);
      await rowMenu(row, 'Deactivate');
      await expect(toast(page, `Department "${department.name}" deactivated.`)).toBeVisible();
      await expect(row).toContainText('Inactive');
    });

    await step('HR tries to hire someone into the inactive department and is refused', async () => {
      await openAddForm(page);
      await fillHire(page, {
        first: 'Moe',
        last: `Kyaw ${RUN_ID}`,
        email: `moe.kyaw.${runMail}@apexhorizon.example`,
        department: department.name,
        position: position.title,
      });
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(page.getByText('This department is inactive.').first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(page).toHaveURL(/\/employees\/new$/);
    });

    await step('HR abandons the hire', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).toHaveURL(/\/employees\/list$/);
    });

    await step('HR removes the unused position and department', async () => {
      for (const [route, code, message] of [
        ['/organization/positions', position.code, `Position "${position.title}" deleted.`],
        ['/organization/departments', department.code, `Department "${department.name}" deleted.`],
      ]) {
        await page.goto(route);
        await rowMenu(await findOne(page, /^Search by/, code), 'Delete');
        await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
        await expect(toast(page, message)).toBeVisible({ timeout: 15_000 });
        await expect(rows(page).filter({ hasText: code })).toHaveCount(0);
      }
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-09: a link to an employee who does not exist explains itself',
  flow(
    'EMP-RS-09',
    'A bookmark or an old e-mail may point to an employee record that was deleted. The profile ' +
      'then says so plainly and offers the way back to the employee list, instead of showing an ' +
      'empty or broken page.',
  ),
  async ({ page }) => {
    // EMP-E05
    await step('HR opens the profile link of an employee number that does not exist', async () => {
      await page.goto('/employees/999999');
      await expect(page.getByText('Employee not found')).toBeVisible({ timeout: 15_000 });
    });
    await step('HR follows the way back to the employee list', async () => {
      await page.getByRole('link', { name: 'Back to employees' }).click();
      await expect(page).toHaveURL(/\/employees\/list$/);
    });
  },
);

test(
  'EMP-RS-10: HR finds people in the employee list by search, filters, joining dates, sort and pages',
  flow(
    'EMP-RS-10',
    'HR looks people up in the employee list every day (EMP-E01, EMP-E02, EMP-E03). HR comes to ' +
      'the list from another page through the menu and searches by name; filters by status and ' +
      'department narrow the list, and "Clear all" brings every employee back. A joining-date ' +
      'range finds the people who joined in 2014 and 2015. Sorting by name works both ways, and ' +
      'the pages move on in steps of the page size. The server does the searching, filtering, ' +
      'sorting and paging; nothing is changed.',
  ),
  async ({ page }) => {
    const search = page.getByRole('searchbox', { name: /Search by employee code/ });
    const pager = page.locator('app-list-pager .pager__range');
    /** The pager's text: "Showing 1 – 10 of 60 employees". */
    const showing = (first: number, last: number, of: number) =>
      new RegExp(`^\\s*Showing\\s*${first}\\s*–\\s*${last}\\s*of\\s*${of}\\s*employees\\s*$`);
    const names = () => rows(page).locator('.person__name').allInnerTexts();
    const statuses = () => rows(page).locator('td .status').allInnerTexts();
    let total = 0;

    // EMP-E03
    await step('HR comes from the dashboard through the menu and searches "carter"', async () => {
      await page.goto('/dashboard');
      await openMenu(page, 'Employees', 'Employee List');
      await expect(page).toHaveURL(/\/employees\/list/);
      await listLoaded(page);
      await expect(pager).toHaveText(/^\s*Showing\s*1\s*–\s*10\s*of/, { timeout: 15_000 });
      total = Number(/of (\d+) employees/.exec(await pager.innerText())![1]);
      expect(total, 'the seeded employees at least').toBeGreaterThanOrEqual(60);
      await search.fill('carter');
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(rows(page).first()).toContainText('Daniel Carter');
      await expect(rows(page).first()).toContainText('EMP005');
    });

    // EMP-E01
    await step('HR clears the search; every employee is back', async () => {
      await page.getByRole('button', { name: 'Clear all filters' }).click();
      await expect(search).toHaveValue('');
      await expect(pager).toHaveText(showing(1, 10, total), { timeout: 15_000 });
    });

    await step('Status "On probation" lists only people on probation', async () => {
      await chooseFilter(page, 'Status', 'On probation');
      await expect
        .poll(async () => [...new Set(await statuses())], { timeout: 15_000 })
        .toEqual(['Probation']);
    });

    await step('Adding the Engineering department narrows it to Engineering', async () => {
      await chooseFilter(page, 'Department', 'Engineering');
      await expect(activeFilters(page)).toContainText('Engineering');
      await expect
        .poll(
          async () => [
            ...new Set(await rows(page).locator('td.hide-md .two__sub').allInnerTexts()),
          ],
          {
            timeout: 15_000,
          },
        )
        .toEqual(['Engineering']);
      expect([...new Set(await statuses())]).toEqual(['Probation']);
    });

    await step('"Clear all" brings every employee back', async () => {
      await page.getByRole('button', { name: 'Clear all filters' }).click();
      await expect(pager).toHaveText(showing(1, 10, total), { timeout: 15_000 });
      await expect(page.getByLabel('Active filters')).toHaveCount(0);
    });

    // EMP-E02
    await step('Joined from 2014-01-01 to 2015-12-31 finds the three earliest hires', async () => {
      // The joining dates are the toolbar's Joined period, set to a custom range.
      await customRange(page, 'Joined', 'Joined', '2014-01-01', '2015-12-31');
      await expect(rows(page)).toHaveCount(3, { timeout: 15_000 });
      expect((await names()).sort()).toEqual(['Kyaw Zin Htet', 'Su Myat Noe', 'Thura Aung']);
      await page.getByRole('button', { name: 'Clear all filters' }).click();
      await expect(pager).toHaveText(showing(1, 10, total), { timeout: 15_000 });
    });

    await step('Sorting by name works A to Z and Z to A', async () => {
      const header = page.getByRole('columnheader', { name: 'Employee', exact: true });
      // Letters and digits only: the database and the browser order spaces and dashes alike.
      const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
      await header.getByRole('button').click();
      await expect(header).toHaveAttribute('aria-sort', 'ascending');
      await expect(rows(page).first()).toContainText('Andrew Lim', { timeout: 15_000 });
      const up = (await names()).map(key);
      expect(up).toEqual([...up].sort());
      await header.getByRole('button').click();
      await expect(header).toHaveAttribute('aria-sort', 'descending');
      await expect(rows(page).first()).toContainText('Zin Mar Oo', { timeout: 15_000 });
      const down = (await names()).map(key);
      expect(down).toEqual([...down].sort().reverse());
    });

    await step('HR pages forward and back through the list', async () => {
      await page.getByRole('button', { name: 'Next page' }).click();
      await expect(pager).toHaveText(showing(11, 20, total), { timeout: 15_000 });
      await expect(rows(page)).toHaveCount(10);
      await expect(page.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.getByRole('button', { name: 'Previous page' }).click();
      await expect(pager).toHaveText(showing(1, 10, total), { timeout: 15_000 });
      await expect(rows(page).first()).toContainText('Zin Mar Oo');
    });
  },
);

test(
  'EMP-RS-11: the Salary tab shows the server’s salary summary of the employee',
  flow(
    'EMP-RS-11',
    'The Salary tab of a profile shows what the employee earns in a month at the salary in force ' +
      'today: basic salary, allowances, gross, deductions and net, and where the basic salary ' +
      'sits in the job grade’s pay band (EMP-E22, EMP-E27). The server works the figures out from ' +
      'the salary assignment and structure; they are demonstration rules, not payroll. HR opens ' +
      'the tab of Thura Aung (EMP001) and sees exactly the server’s figures. Nothing is changed.',
  ),
  async ({ page }) => {
    interface SalarySummary {
      basic: number;
      allowances: number;
      gross: number;
      deductions: number;
      net: number;
      gradeCode: string;
      gradeName: string;
      bandPosition: number;
      assumptions: string[];
    }
    const money = (n: number) =>
      Math.round(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
    let id = 0;
    let summary: SalarySummary;

    await step('HR opens the profile of Thura Aung (EMP001) and its Salary tab', async () => {
      await page.goto('/employees/list');
      await listLoaded(page);
      id = await employeeIdOf(page, 'EMP001');
      summary = await getJson<SalarySummary>(page, `/api/employees/${id}/salary-summary`);
      await page.goto(`/employees/${id}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Thura Aung' })).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('tab', { name: 'Salary' }).click();
      await expect(page.getByText('sample data').first()).toBeVisible({ timeout: 15_000 });
    });

    await step('The monthly figures are the server’s, and net = gross − deductions', async () => {
      expect(summary.net).toBeCloseTo(summary.gross - summary.deductions, 2);
      expect(summary.gross).toBeCloseTo(summary.basic + summary.allowances, 2);
      const table = page.getByRole('table', { name: 'Monthly salary breakdown' });
      for (const [label, value] of [
        [/Basic salary/, summary.basic],
        [/^Allowances/, summary.allowances],
        [/^Gross salary/, summary.gross],
        [/^Deductions Tax/, summary.deductions],
        [/Net salary/, summary.net],
      ] as const) {
        await expect(table.getByRole('row', { name: label })).toContainText(money(value));
      }
      await expect(
        page.getByText(`Grade ${summary.gradeCode} · ${summary.gradeName}`),
      ).toBeVisible();
    });

    await step('The pay band and the rules behind the figures are shown', async () => {
      await expect(
        page.getByRole('img', {
          name: `Basic salary position in grade band: ${summary.bandPosition}%`,
        }),
      ).toBeVisible();
      await page.getByText('How these figures are worked out').click();
      for (const rule of summary.assumptions) {
        await expect(page.getByRole('listitem').filter({ hasText: rule })).toBeVisible();
      }
    });
  },
);

test(
  'EMP-RS-12: the server keeps document records honest, and a delete can be called off',
  flow(
    'EMP-RS-12',
    'HR files a certificate for Su Myat Noe (EMP002) in Employee Documents. The server checks every ' +
      'document request itself, whatever sends it (EMP-E30): a file name with folders in it, an ' +
      'upload date in the future, moving the document to another employee, or saving over a newer ' +
      'change (an old copy of the record) are all refused and change nothing. When HR deletes the ' +
      'document, the system asks first: Cancel keeps it, Delete removes it.',
  ),
  async ({ page }) => {
    interface DocumentRecord {
      id: number;
      employeeId: number;
      type: string;
      title: string;
      fileName: string;
      uploadedOn: string;
      expiryDate: string | null;
      rowVersion: string;
    }
    const title = `Certificate ${RUN_ID}`;
    const search = /Search by title/;
    const owner = 'Su Myat Noe (EMP002)';
    let doc: DocumentRecord;
    let ownerId = 0;
    const lookUp = async () => {
      const found = await getJson<{ items: DocumentRecord[] }>(
        page,
        `/api/employee-documents/query?search=${encodeURIComponent(RUN_ID)}&pageIndex=0&pageSize=10`,
      );
      return found.items.filter((d) => d.title.includes(RUN_ID));
    };
    const body = (d: DocumentRecord) => ({
      employeeId: d.employeeId,
      type: d.type,
      title: d.title,
      fileName: d.fileName,
      uploadedOn: d.uploadedOn,
      expiryDate: d.expiryDate,
    });

    await step(`HR files a certificate for ${owner}`, async () => {
      await page.goto('/employees/documents');
      await openDialog(page, 'Add document');
      leftovers = true;
      await chooseInDialog(page, 'Employee', owner);
      await chooseInDialog(page, 'Document type', 'Certificate');
      await dialog(page).getByLabel('Title').fill(title);
      await dialog(page)
        .locator('input[type=file]')
        .setInputFiles({
          name: 'certificate.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4 fictional'),
        });
      await dialog(page).getByRole('button', { name: 'Create document' }).click();
      await expect(toast(page, `Document "${title}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      const row = await findOne(page, search, title);
      await expect(row).toContainText(owner);
      [doc] = await lookUp();
      ownerId = doc.employeeId;
    });

    await step('A file name with folders in it is refused by the server', async () => {
      const refused = await callApi(page, 'POST', '/api/employee-documents', {
        ...body(doc),
        title: `Sneaky ${RUN_ID}`,
        fileName: '..\\secret.pdf',
      });
      expect(refused.status).toBe(400);
      expect(refused.text).toContain(
        'File name must be a plain file name without folders or control characters.',
      );
    });

    await step('An upload date in the future is refused by the server', async () => {
      // Two days ahead, so the server's "today" cannot catch up whatever its time zone.
      const refused = await callApi(page, 'POST', '/api/employee-documents', {
        ...body(doc),
        title: `Future ${RUN_ID}`,
        uploadedOn: isoDay(2),
      });
      expect(refused.status).toBe(400);
      expect(refused.text).toContain('Uploaded on cannot be in the future.');
    });

    await step('Moving the document to Daniel Carter (EMP005) is refused', async () => {
      const other = await employeeIdOf(page, 'EMP005');
      const refused = await callApi(page, 'PUT', `/api/employee-documents/${doc.id}`, {
        ...body(doc),
        employeeId: other,
        rowVersion: doc.rowVersion,
      });
      expect(refused.status).toBe(400);
      expect(refused.text).toContain('The employee of a document cannot be changed.');
    });

    await step('HR records an expiry date; an old copy of the record is then refused', async () => {
      const old = doc.rowVersion;
      await rowMenu(await findOne(page, search, title), 'Edit');
      await dialogFocused(page);
      await dialog(page).getByLabel('Expiry date').fill('2027-06-30');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(toast(page, `Document "${title}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      const stale = await callApi(page, 'PUT', `/api/employee-documents/${doc.id}`, {
        ...body(doc),
        title: `Overwritten ${RUN_ID}`,
        rowVersion: old,
      });
      expect(stale.status, 'a stale row version is a conflict').toBe(409);
    });

    await step('Nothing was changed by the refused requests', async () => {
      const mine = await lookUp();
      expect(mine.map((d) => d.title)).toEqual([title]);
      expect(mine[0].employeeId).toBe(ownerId);
      expect(mine[0].expiryDate).toBe('2027-06-30');
      const row = await findOne(page, search, RUN_ID);
      await expect(row).toContainText(title);
      await expect(row).toContainText(owner);
    });

    await step('HR starts to delete the document but cancels; it stays', async () => {
      await rowMenu(await findOne(page, search, title), 'Delete');
      await expect(alertDialog(page)).toContainText(`"${title}" will be permanently removed`);
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(await findOne(page, search, title)).toBeVisible();
      expect(await lookUp()).toHaveLength(1);
    });

    await step('HR deletes the document after confirming', async () => {
      await rowMenu(await findOne(page, search, title), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `Document "${title}" deleted.`)).toBeVisible({ timeout: 15_000 });
      await expect(rows(page).filter({ hasText: title })).toHaveCount(0);
      expect(await lookUp()).toEqual([]);
      leftovers = false;
    });
  },
);

/** The fictional hire of EMP-RS-13 and EMP-RS-14. */
const thandar: Hire = {
  first: 'Thandar',
  last: `Oo ${RUN_ID}`,
  email: `thandar.oo.${runMail}@apexhorizon.example`,
};
let leaver: Hired;

test(
  'EMP-RS-13: an employee’s branch must belong to their company',
  flow(
    'EMP-RS-13',
    'An employee sits in one company, in a branch of that company and a department of that ' +
      'branch (EMP-E16). On the form, choosing another company empties the branch and offers only ' +
      'the branches of the new company, so HR cannot pick a mismatch. The server checks it too: a ' +
      'save that puts the employee in APEX Logistics but keeps the Yangon Head Office of APEX ' +
      'Technologies is refused and nothing changes. The new hire stays for EMP-RS-14.',
  ),
  async ({ page }) => {
    interface EmployeeRecord {
      employeeCode: string;
      firstName: string;
      lastName: string;
      gender: string;
      workEmail: string;
      photoUrl: string | null;
      companyId: number;
      branchId: number;
      departmentId: number;
      sectionId: number | null;
      positionId: number;
      jobGradeId: number;
      managerId: number | null;
      shiftId: number | null;
      employmentType: string;
      joiningDate: string;
      probationEndDate: string | null;
      rowVersion: string;
    }

    await step(
      'HR hires a new employee into the Yangon Head Office of APEX Technologies',
      async () => {
        leftovers = true;
        leaver = await hire(page, thandar);
      },
    );

    await step('Switching the company to APEX Logistics empties the branch', async () => {
      await openEdit(page, leaver);
      const branch = page.getByRole('combobox', { name: /^Branch/ });
      await expect(branch).toContainText('Yangon Head Office');
      await choose(page, 'Company', 'APEX Logistics');
      await expect(branch).not.toContainText('Yangon Head Office');
      await openSelect(branch);
      const offered = page.getByRole('option');
      await expect(offered.first()).toBeVisible();
      expect(await offered.allInnerTexts()).not.toContain('Yangon Head Office');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
    });

    await step('HR walks away from the edit and discards it', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).not.toHaveURL(/\/edit$/);
    });

    await step(
      'A save with APEX Logistics and a Yangon Head Office branch is refused',
      async () => {
        const before = await getJson<EmployeeRecord>(page, `/api/employees/${leaver.id}`);
        const logistics = await getJson<{ items: { id: number; name: string }[] }>(
          page,
          '/api/companies/query?search=APEX%20Logistics&pageIndex=0&pageSize=5',
        );
        const companyId = logistics.items.find((c) => c.name === 'APEX Logistics')!.id;
        expect(companyId).not.toBe(before.companyId);
        const refused = await callApi(page, 'PUT', `/api/employees/${leaver.id}`, {
          employeeCode: before.employeeCode,
          firstName: before.firstName,
          lastName: before.lastName,
          gender: before.gender,
          workEmail: before.workEmail,
          photoUrl: before.photoUrl,
          companyId,
          branchId: before.branchId,
          departmentId: before.departmentId,
          sectionId: before.sectionId,
          positionId: before.positionId,
          jobGradeId: before.jobGradeId,
          managerId: before.managerId,
          shiftId: before.shiftId,
          employmentType: before.employmentType,
          joiningDate: before.joiningDate,
          probationEndDate: before.probationEndDate,
          rowVersion: before.rowVersion,
        });
        expect(refused.status).toBe(400);
        expect(refused.text).toContain('This branch does not belong to the chosen company.');
        const after = await getJson<EmployeeRecord>(page, `/api/employees/${leaver.id}`);
        expect(after.companyId).toBe(before.companyId);
        expect(after.rowVersion, 'nothing was saved').toBe(before.rowVersion);
      },
    );
  },
);

test(
  'EMP-RS-14: a leaver’s sign-in account is switched off with the exit',
  flow(
    'EMP-RS-14',
    'When an employee leaves, they must lose access at once (EMP-E24). HR gives the new hire a ' +
      'sign-in account with the Employee role. The server refuses an exit without a last working ' +
      'day or with one before the joining date (EMP-E17; the screen always sends a date). HR then ' +
      'records the resignation: in the same save the account becomes Inactive, and it cannot be ' +
      'switched on again while the person has left. The person stays in the employee list as ' +
      'Resigned, and a second exit is refused. Finally HR deletes the account and the employee, ' +
      'each after confirming.',
  ),
  async ({ page }) => {
    test.setTimeout(150_000);
    const userSearch = /Search by name or email/;
    const leaverText =
      "This user's employee has left the company, so the account cannot be activated.";
    const version = async () =>
      (await getJson<{ rowVersion: string }>(page, `/api/employees/${leaver.id}`)).rowVersion;
    const exit = async (body: Record<string, unknown>) =>
      callApi(page, 'POST', `/api/employees/${leaver.id}/exit`, {
        rowVersion: await version(),
        ...body,
      });

    await step(`HR gives the new hire an account with the Employee role`, async () => {
      await page.goto('/settings/users');
      await openDialog(page, 'Add user');
      await chooseInDialog(page, 'Employee', `${leaver.name} (${leaver.code})`);
      await chooseInDialog(page, 'Role', 'Employee');
      // A throwaway password, generated for this run and never printed; the account is deleted below.
      await dialog(page).getByLabel('Initial password').fill(randomBytes(18).toString('base64url'));
      await dialog(page).getByRole('button', { name: 'Create user' }).click();
      await expect(toast(page, `User "${leaver.name}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      const row = await findOne(page, userSearch, leaver.name);
      await expect(row).toContainText(leaver.code);
      await expect(row).toContainText('Active');
      await expect(row).not.toContainText('Inactive');
    });

    await step('The server refuses an exit without a last working day', async () => {
      const refused = await exit({ status: 'Resigned' });
      expect(refused.status).toBe(400);
      expect(refused.text).toContain('Exit date is required.');
    });

    await step('The server refuses an exit before the joining date', async () => {
      const refused = await exit({ status: 'Resigned', exitDate: '2020-01-01' });
      expect(refused.status).toBe(400);
      expect(refused.text).toContain('The exit date cannot be before the joining date.');
    });

    await step('HR records the resignation with today as the last working day', async () => {
      await openEdit(page, leaver);
      await choose(page, 'Employment status', 'Resigned');
      await page.getByLabel('Exit date').fill(await page.getByLabel('Joining date').inputValue());
      await saveEdit(page, leaver);
      await expect(page.getByLabel('Employee summary')).toContainText('Resigned');
      const entry = await historyEntry(page, 'Status changed to Resigned');
      await expect(entry).toContainText('Exit');
    });

    await step('The account is now Inactive', async () => {
      await page.goto('/settings/users');
      await listLoaded(page);
      await expect(await findOne(page, userSearch, leaver.name)).toContainText('Inactive');
    });

    await step('HR tries to switch the account on again and is refused', async () => {
      await rowMenu(await findOne(page, userSearch, leaver.name), 'Edit');
      await dialogFocused(page);
      await chooseInDialog(page, 'Status', 'Active');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(leaverText).first()).toBeVisible({ timeout: 15_000 });
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(await findOne(page, userSearch, leaver.name)).toContainText('Inactive');
    });

    await step('The leaver stays in the list as Resigned; a second exit is refused', async () => {
      await page.goto('/employees/list');
      const row = await findOne(page, /Search by employee code/, leaver.name);
      await expect(row).toContainText('Resigned');
      const again = await exit({ status: 'Terminated', exitDate: isoDay(0) });
      expect(again.status).toBe(409);
      expect(again.text).toContain('The employee has already left.');
    });

    await step('HR deletes the account after confirming', async () => {
      await page.goto('/settings/users');
      await rowMenu(await findOne(page, userSearch, leaver.name), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `User "${leaver.name}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('searchbox', { name: userSearch }).fill(leaver.name);
      await expect(rows(page).filter({ hasText: leaver.name })).toHaveCount(0, {
        timeout: 15_000,
      });
    });

    await step('HR deletes the former employee after confirming', async () => {
      await deleteFromProfile(page, leaver);
      await expect(toast(page, `Employee "${leaver.name}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      await page.goto(`/employees/${leaver.id}`);
      await expect(page.getByText('Employee not found')).toBeVisible({ timeout: 15_000 });
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-15: a hire paid in cash needs no bank account, and an account on file stays',
  flow(
    'EMP-RS-15',
    'Salary is paid by bank transfer unless HR chooses Cash (EMP-E34). With Cash the bank details ' +
      'become optional, but all or nothing: a bank name alone is refused, because a payslip cannot ' +
      'be paid into half an account (EMP-E36). HR hires a cashier paid in cash with no account; ' +
      'no bank account is sent (EMP-E35). Later HR records an account for the cashier, who is ' +
      'still paid in cash: the account stays on file and cannot be removed again, only replaced. ' +
      'When HR switches the cashier to bank transfer, the activity feed records the account and ' +
      'the method change by employee code only, never the bank or the number (EMP-E39). HR then ' +
      'deletes the cashier.',
  ),
  async ({ page }) => {
    // EMP-E34, EMP-E35, EMP-E36, EMP-E39 (another employee's account and method)
    test.setTimeout(240_000);
    const cashier: Hire = {
      first: 'Sample',
      last: `Cashier ${RUN_ID}`,
      email: `sample.cashier.${runMail}@apexhorizon.example`,
      payment: 'Cash',
    };
    const requests = recordRequests(page);
    let code = '';
    let who!: Hired;

    await step('HR opens the add form: salary goes by bank transfer by default', async () => {
      leftovers = true;
      code = await openAddForm(page);
      await expect(methodGroup(page).getByRole('radio', { name: 'Bank transfer' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      for (const field of BANK_FIELDS) {
        await expect(bankLabel(page, field).locator('.above__req')).toHaveCount(1);
      }
    });

    await step('With Cash the three bank fields become optional', async () => {
      await methodGroup(page).getByRole('radio', { name: 'Cash' }).click();
      await expect(methodGroup(page).getByRole('radio', { name: 'Cash' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      for (const field of BANK_FIELDS) {
        await expect(bankLabel(page, field)).toContainText('(optional)');
      }
      await expect(formSection(page, 'bank')).toContainText(CASH_BANK_HINT);
    });

    await step('A bank name alone is refused: holder and number are required again', async () => {
      await page.getByLabel('Bank name').fill('KBZ Bank');
      for (const field of BANK_FIELDS) {
        await expect(bankLabel(page, field).locator('.above__req')).toHaveCount(1);
      }
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(page.getByText('Account holder name is required.')).toBeVisible();
      await expect(page.getByText('Account number is required.')).toBeVisible();
      await expect(page).toHaveURL(/\/employees\/new$/);
    });

    await step('HR fills in the cashier and leaves the bank fields empty', async () => {
      await page.getByLabel('Bank name').fill('');
      await fillHire(page, cashier);
      await expect(page.getByText('Account holder name is required.')).toHaveCount(0);
      await expect(page.getByText('Account number is required.')).toHaveCount(0);
    });

    await step('Saved: paid in cash, and no bank account was sent', async () => {
      requests.clear();
      who = await saveHire(page, cashier, code);
      const posted = requests.sent.filter(
        (r) => r.method === 'POST' && r.path === '/api/employees',
      );
      expect(posted).toHaveLength(1);
      expect(posted[0].body?.['paymentMethod']).toBe('Cash');
      expect(
        requests.sent.filter((r) => r.path.endsWith('/bank-account') && r.method !== 'GET'),
      ).toEqual([]);
      await expect(payCard(page).locator('dd').first()).toHaveText('Cash');
      await expect(payCard(page)).not.toContainText('Account number');
      await expect(payCard(page)).not.toContainText(ACCOUNT_KEPT_NOTE);
      const saved = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
      expect(saved.paymentMethod).toBe('Cash');
      expect(saved.bankAccountMasked).toBeNull();
      expect((await callApi(page, 'GET', `/api/employees/${who.id}/bank-account`)).status).toBe(
        404,
      );
    });

    await step('HR records an account for the cashier, who is still paid in cash', async () => {
      await openEdit(page, who);
      await expect(formSection(page, 'bank')).toContainText(CASH_BANK_HINT);
      await page.getByLabel('Bank name').fill('KBZ Bank');
      await page.getByLabel('Account holder name').fill(who.name.toUpperCase());
      await page.getByLabel('Account number').fill(ACCOUNT_NUMBER);
      await saveEdit(page, who);
      await expect(payCard(page).locator('dd').first()).toContainText('Cash');
      await expect(payCard(page)).toContainText(ACCOUNT_KEPT_NOTE);
      await expect(payCard(page)).toContainText(`•••• •••• ${ACCOUNT_NUMBER.slice(-4)}`);
    });

    await step(
      'The account on file cannot be removed: cleared, the fields are required',
      async () => {
        await openEdit(page, who);
        await expect(formSection(page, 'bank')).toContainText(CASH_KEEPS_ACCOUNT_HINT);
        for (const field of BANK_FIELDS) {
          await expect(bankLabel(page, field).locator('.above__req')).toHaveCount(1);
          await page.getByLabel(field).fill('');
        }
        await page.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText('Bank name is required.')).toBeVisible();
        await expect(page.getByText('Account holder name is required.')).toBeVisible();
        await expect(page.getByText('Account number is required.')).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`/employees/${who.id}/edit$`));
        await page.getByRole('link', { name: 'Back' }).click();
        await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
        await expect(page).not.toHaveURL(/\/edit$/);
        const kept = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
        expect(kept.bankAccountMasked).toMatch(new RegExp(`${ACCOUNT_NUMBER.slice(-4)}$`));
      },
    );

    await step('HR switches the cashier to bank transfer', async () => {
      await openEdit(page, who);
      await methodGroup(page).getByRole('radio', { name: 'Bank transfer' }).click();
      await saveEdit(page, who);
      await expect(payCard(page).locator('dd').first()).toContainText('Bank transfer');
      await expect(payCard(page)).not.toContainText(ACCOUNT_KEPT_NOTE);
      await expect(payCard(page)).not.toContainText(NO_ACCOUNT_NOTE);
    });

    await step('The activity feed names the employee code, never the bank or number', async () => {
      const messages = await activityMessages(page);
      expect(messages).toContain(`Bank account of "${who.code}" updated`);
      expect(messages).toContain(`Payment method of "${who.code}" changed to Bank`);
      const mine = messages.filter((m) => m.includes(who.code));
      expect(mine.filter((m) => m.includes('KBZ') || m.includes(ACCOUNT_NUMBER.slice(-4)))).toEqual(
        [],
      );
    });

    await step('HR deletes the cashier after confirming', async () => {
      await deleteHire(page, who);
      requests.stop();
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-16: nobody changes their own payment method, bank account or background',
  flow(
    'EMP-RS-16',
    'Separation of duties: the person who pays salaries must not be able to redirect their own ' +
      'salary or rewrite their own personal history. Su Myat Noe (EMP002) is an HR Administrator ' +
      'with every employee permission, yet on her own record the payment method, the bank ' +
      'account and the family, work experience and qualifications are read-only, each saying why ' +
      '(EMP-E38, EMP-E39, EMP-E43). The server refuses the same changes sent to it directly, ' +
      'whatever the role, while a save that keeps her method is accepted. Afterwards nothing ' +
      'about her record has changed.',
  ),
  async ({ page }) => {
    // EMP-E38, EMP-E39, EMP-E43
    interface BankAccount {
      bankName: string;
      branchName: string | null;
      accountName: string;
      accountNumber: string;
      rowVersion: string;
    }
    interface Background {
      family: unknown[];
      workExperience: unknown[];
      qualifications: unknown[];
      version: string | null;
    }
    let id = 0;
    let before!: { employee: EmployeeDto; personal: unknown; bank: BankAccount; bg: Background };
    const snapshot = async () => {
      const strip = <T extends object>(o: T, ...keys: string[]) =>
        Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
      return {
        employee: strip(await getJson<EmployeeDto>(page, `/api/employees/${id}`), 'rowVersion'),
        personal: strip(await getJson<object>(page, `/api/employees/${id}/personal`), 'rowVersion'),
        bank: strip(
          await getJson<BankAccount>(page, `/api/employees/${id}/bank-account`),
          'rowVersion',
        ),
        bg: await getJson<Background>(page, `/api/employees/${id}/background`),
      };
    };

    await step('Su Myat Noe (EMP002) is the signed-in HR Administrator', async () => {
      await page.goto('/employees/list');
      await listLoaded(page);
      id = await employeeIdOf(page, 'EMP002');
      const me = await getJson<{ employeeId: number | null }>(page, '/api/auth/me');
      expect(me.employeeId, 'the saved session belongs to EMP002').toBe(id);
      before = {
        employee: await getJson<EmployeeDto>(page, `/api/employees/${id}`),
        personal: await getJson<object>(page, `/api/employees/${id}/personal`),
        bank: await getJson<BankAccount>(page, `/api/employees/${id}/bank-account`),
        bg: await getJson<Background>(page, `/api/employees/${id}/background`),
      };
    });
    const reference = { value: null as Awaited<ReturnType<typeof snapshot>> | null };

    await step(
      'Her own edit form shows the payment method and bank account read-only',
      async () => {
        reference.value = await snapshot();
        await page.goto(`/employees/${id}/edit`);
        await expect(page.getByRole('heading', { level: 1, name: 'Edit employee' })).toBeVisible();
        await expect(page.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
          new RegExp(`^${before.employee.firstName} `),
          {
            timeout: 15_000,
          },
        );
        const label = before.employee.paymentMethod === 'Cash' ? 'Cash' : 'Bank transfer';
        await expect(methodGroup(page).getByRole('radio', { name: label })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        for (const radio of await methodGroup(page).getByRole('radio').all()) {
          await expect(radio).toBeDisabled();
        }
        await expect(formSection(page, 'bank')).toContainText(OWN_METHOD);
        await expect(formSection(page, 'bank')).toContainText(OWN_BANK);
        for (const field of BANK_FIELDS) {
          await expect(page.getByLabel(field)).toBeDisabled();
        }
      },
    );

    await step('Her family, work experience and qualifications are read-only too', async () => {
      for (const [sectionId, add] of [
        ['family', 'Add family member'],
        ['work-experience', 'Add work experience'],
        ['qualifications', 'Add qualification'],
      ] as const) {
        const section = formSection(page, sectionId);
        await expect(section).toContainText(OWN_BACKGROUND);
        await expect(section.getByRole('button', { name: add })).toHaveCount(0);
        await expect(section.getByRole('button', { name: /^Remove / })).toHaveCount(0);
      }
      if (before.bg.family.length) {
        await expect(bgRow(page, 'Family member 1').getByLabel('Name')).toBeDisabled();
      }
    });

    await step('She leaves the untouched form; her Background tab has no Edit link', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`/employees/${id}(\\?.*)?$`));
      await page.getByRole('tab', { name: 'Background' }).click();
      await loaded(page);
      await expect(page.getByRole('heading', { level: 2, name: 'Family' })).toBeVisible();
      for (const link of ['Edit family members', 'Edit work experience', 'Edit qualifications']) {
        await expect(page.getByRole('link', { name: link })).toHaveCount(0);
      }
    });

    await step('The server refuses another payment method on her own record', async () => {
      const other = before.employee.paymentMethod === 'Cash' ? 'Bank' : 'Cash';
      const current = await getJson<EmployeeDto>(page, `/api/employees/${id}`);
      const refused = await callApi(
        page,
        'PUT',
        `/api/employees/${id}`,
        employmentBody(current, { paymentMethod: other }),
      );
      if (refused.status < 300) {
        // Never leave her record changed, even when the server wrongly accepts.
        const changed = JSON.parse(refused.text) as EmployeeDto;
        await callApi(page, 'PUT', `/api/employees/${id}`, employmentBody(changed, current));
      }
      expect(refused.status).toBe(403);
      expect(refused.text).toContain(OWN_METHOD);
    });

    await step('The server refuses a change to her own bank account', async () => {
      const current = await getJson<BankAccount>(page, `/api/employees/${id}/bank-account`);
      const refused = await callApi(page, 'PUT', `/api/employees/${id}/bank-account`, {
        ...current,
        bankName: `Other Bank ${TAG}`,
      });
      if (refused.status < 300) {
        const changed = JSON.parse(refused.text) as BankAccount;
        await callApi(page, 'PUT', `/api/employees/${id}/bank-account`, {
          ...current,
          rowVersion: changed.rowVersion,
        });
      }
      expect(refused.status).toBe(403);
      expect(refused.text).toContain(OWN_BANK);
    });

    await step('The server refuses a save of her own background', async () => {
      const current = await getJson<Background>(page, `/api/employees/${id}/background`);
      // The same lists she has: even a wrongly accepted save would change nothing.
      const refused = await callApi(page, 'PUT', `/api/employees/${id}/background`, current);
      expect(refused.status).toBe(403);
      expect(refused.text).toContain(OWN_BACKGROUND);
    });

    await step('A save of her record that keeps her payment method is accepted', async () => {
      const current = await getJson<EmployeeDto>(page, `/api/employees/${id}`);
      const kept = await callApi(page, 'PUT', `/api/employees/${id}`, employmentBody(current));
      expect(kept.status).toBe(200);
      expect((JSON.parse(kept.text) as EmployeeDto).paymentMethod).toBe(
        before.employee.paymentMethod,
      );
    });

    await step('Nothing about Su Myat Noe has changed', async () => {
      const after = await snapshot();
      // Compared as text, so a difference never prints her personal or bank data.
      for (const part of ['employee', 'personal', 'bank', 'bg'] as const) {
        expect(
          JSON.stringify(after[part]) === JSON.stringify(reference.value![part]),
          `her ${part} data is unchanged`,
        ).toBe(true);
      }
    });
  },
);

test(
  'EMP-RS-17: HR records a new hire’s family, earlier jobs and qualifications',
  flow(
    'EMP-RS-17',
    'With a new hire HR records the background the company keeps on file: family members (for ' +
      'benefits and emergencies), earlier jobs and qualifications. The form checks the dates of ' +
      'an earlier job: it cannot end before it starts or start in the future, and nothing is ' +
      'saved until that is corrected (EMP-E42). The saved background shows on the profile’s ' +
      'Background tab, and HR can change the lists later from there (EMP-E41). A list holds at ' +
      'most 20 rows: the form stops at 20 and the server refuses a 21st (EMP-E45). HR then ' +
      'deletes the hire, and the background goes with it.',
  ),
  async ({ page }) => {
    // EMP-E41, EMP-E42, EMP-E45
    test.setTimeout(300_000);
    const person: Hire = {
      first: 'Thiri',
      last: `Samplewin ${RUN_ID}`,
      email: `thiri.samplewin.${runMail}@apexhorizon.example`,
    };
    const requests = recordRequests(page);
    let code = '';
    let who!: Hired;
    const pick = async (scope: Locator, name: string, option: string) => {
      await openSelect(scope.getByRole('combobox', { name, exact: true }));
      await page.getByRole('option', { name: option, exact: true }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
    };
    const job = () => bgRow(page, 'Work experience 1');

    await step('HR opens the add form; the family list is empty and holds up to 20', async () => {
      leftovers = true;
      code = await openAddForm(page);
      await expect(formSection(page, 'family')).toContainText('No family members added.');
      await expect(formSection(page, 'family')).toContainText('Up to 20 family members.');
      await fillHire(page, person);
    });

    await step('An earlier job that ends before it starts is refused', async () => {
      await formSection(page, 'work-experience')
        .getByRole('button', { name: 'Add work experience' })
        .click();
      await job().getByLabel('Company').fill('Example Logistics Ltd.');
      await job().getByLabel('Job title').fill('Accounts Assistant');
      await job().getByLabel('Start date').fill('2020-06-01');
      await job().getByLabel('End date').fill('2019-01-31');
      await job().getByLabel('Job title').click();
      await expect(job().getByText('End date must be on or after the start date.')).toBeVisible();
      requests.clear();
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(formBanner(page)).toContainText('1 field needs your attention');
      await expect(page.getByText('1 field to fix before saving')).toBeVisible();
      await expect(formSection(page, 'work-experience')).toContainText('1 field to fix');
      await expect(page).toHaveURL(/\/employees\/new$/);
    });

    await step('A start date in the future is refused; nothing has been saved', async () => {
      await job().getByLabel('Start date').fill('2099-01-01');
      await job().getByLabel('Job title').click();
      await expect(job().getByText('Start date cannot be in the future.')).toBeVisible();
      await page.getByRole('button', { name: 'Create employee' }).click();
      await expect(page).toHaveURL(/\/employees\/new$/);
      expect(requests.sent.filter((r) => r.method === 'POST')).toEqual([]);
    });

    await step('HR corrects the dates and adds a spouse and a degree', async () => {
      await job().getByLabel('Start date').fill('2015-01-05');
      await job().getByLabel('End date').fill('2018-03-31');
      await job().getByLabel('Job title').click();
      await expect(job().getByText('End date must be on or after the start date.')).toHaveCount(0);
      await expect(job().getByText('Start date cannot be in the future.')).toHaveCount(0);

      await formSection(page, 'family').getByRole('button', { name: 'Add family member' }).click();
      const member = bgRow(page, 'Family member 1');
      await expect(member.getByLabel('Name')).toBeFocused();
      await member.getByLabel('Name').fill('Sample Spouse Thiri');
      await pick(member, 'Relationship', 'Spouse');
      await member.getByLabel('Occupation').fill('Teacher');
      await member.getByRole('switch', { name: 'Dependent' }).click();
      await expect(member.getByRole('switch', { name: 'Dependent' })).toBeChecked();

      await formSection(page, 'qualifications')
        .getByRole('button', { name: 'Add qualification' })
        .click();
      const degree = bgRow(page, 'Qualification 1');
      await pick(degree, 'Type', 'Degree');
      await degree.getByLabel('Qualification name').fill('B.Com. (sample)');
      await degree.getByLabel('Institution').fill('Sample State University');
      await degree.getByLabel('Year completed').fill('2016');

      await expect(
        page.getByRole('button', { name: 'Remove family member 1: Sample Spouse Thiri' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Remove work experience 1: Example Logistics Ltd.' }),
      ).toBeVisible();
    });

    await step('HR creates the employee; the Background tab shows the three lists', async () => {
      who = await saveHire(page, person, code);
      await page.getByRole('tab', { name: 'Background' }).click();
      await expect(page).toHaveURL(/tab=background/);
      await expect(bgRows(page, 'Family members')).toHaveCount(1, { timeout: 15_000 });
      const member = bgRows(page, 'Family members').first();
      await expect(member).toContainText('Sample Spouse Thiri');
      await expect(member).toContainText('Spouse');
      await expect(member.getByRole('cell').last()).toHaveText('Yes');
      await expect(bgRows(page, 'Work experience')).toHaveCount(1);
      await expect(bgRows(page, 'Work experience').first()).toContainText('Example Logistics Ltd.');
      await expect(bgRows(page, 'Qualifications')).toHaveCount(1);
      await expect(bgRows(page, 'Qualifications').first()).toContainText('B.Com. (sample)');
      const saved = await getJson<{ family: unknown[]; workExperience: unknown[] }>(
        page,
        `/api/employees/${who.id}/background`,
      );
      expect(saved.family).toHaveLength(1);
      expect(saved.workExperience).toHaveLength(1);
    });

    await step('From the tab HR drops the earlier job and adds a certificate', async () => {
      await page.getByRole('link', { name: 'Edit work experience' }).click();
      await expect(page).toHaveURL(new RegExp(`/employees/${who.id}/edit$`));
      await expect(job().getByLabel('Company')).toHaveValue('Example Logistics Ltd.', {
        timeout: 15_000,
      });
      await page
        .getByRole('button', { name: 'Remove work experience 1: Example Logistics Ltd.' })
        .click();
      await expect(formSection(page, 'work-experience')).toContainText('No work experience added.');
      await formSection(page, 'qualifications')
        .getByRole('button', { name: 'Add qualification' })
        .click();
      const certificate = bgRow(page, 'Qualification 2');
      await pick(certificate, 'Type', 'Certificate');
      await certificate.getByLabel('Qualification name').fill('Payroll Basics (sample)');
      await certificate.getByLabel('Institution').fill('Sample Training Centre');
      await certificate.getByLabel('Year completed').fill('2019');
      await saveEdit(page, who);
    });

    await step('The tab shows no earlier job and two qualifications', async () => {
      await page.getByRole('tab', { name: 'Background' }).click();
      await expect(bgRows(page, 'Qualifications')).toHaveCount(2, { timeout: 15_000 });
      await expect(bgTable(page, 'Qualifications')).toContainText('Payroll Basics (sample)');
      await expect(bgTable(page, 'Work experience')).toHaveCount(0);
      await expect(page.getByText('No work experience recorded.')).toBeVisible();
      await expect(bgRows(page, 'Family members')).toHaveCount(1);
    });

    await step('The form stops at 20 family members', async () => {
      await openEdit(page, who);
      const family = formSection(page, 'family');
      const add = family.getByRole('button', { name: 'Add family member' });
      await expect(bgRow(page, 'Family member 1')).toBeVisible();
      for (let n = 2; n <= 20; n++) {
        await add.click();
        await expect(bgRow(page, `Family member ${n}`)).toBeVisible();
      }
      await expect(add).toBeDisabled();
      await expect(family).toContainText('Limit reached: up to 20 family members.');
      await page.getByRole('link', { name: 'Back' }).click();
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).not.toHaveURL(/\/edit$/);
    });

    await step('The server refuses 21 family members and keeps the list', async () => {
      const current = await getJson<{
        family: unknown[];
        workExperience: unknown[];
        qualifications: unknown[];
        version: string | null;
      }>(page, `/api/employees/${who.id}/background`);
      const refused = await callApi(page, 'PUT', `/api/employees/${who.id}/background`, {
        ...current,
        family: Array.from({ length: 21 }, (_, i) => familyRow(i + 1)),
      });
      expect(refused.status).toBe(400);
      expect(refused.text).toContain('Add at most 20 family members.');
      const after = await getJson<{ family: { name: string }[] }>(
        page,
        `/api/employees/${who.id}/background`,
      );
      expect(after.family.map((f) => f.name)).toEqual(['Sample Spouse Thiri']);
    });

    await step('HR deletes the hire after confirming; the background goes with it', async () => {
      await deleteHire(page, who);
      expect((await callApi(page, 'GET', `/api/employees/${who.id}/background`)).status).toBe(404);
      requests.stop();
    });
    leftovers = false;
  },
);

/** The profile photo controls of the edit form. */
const photoInput = (page: Page) => formSection(page, 'photo').locator('input[type=file]');
/** The picture (or the initials) at the top of the profile. */
const heroPicture = (page: Page, name: string) =>
  page.getByLabel('Employee summary').getByRole('img', { name, exact: true });

test(
  'EMP-RS-18: HR adds a profile photo, changes it and removes it again',
  flow(
    'EMP-RS-18',
    'A profile photo helps people recognise a colleague. HR picks one on the edit form: only a ' +
      'PNG or JPG of at most 1 MB is taken, anything else is refused before it is sent (EMP-E46). ' +
      'The save stores the employee first and then uploads the picture as a file; the server ' +
      'keeps it under a new address and serves it from there, and the activity feed records the ' +
      'change. A new photo replaces the old one, whose address stops working. A save that does ' +
      'not touch the photo sends nothing for it. When HR removes the photo, the profile shows ' +
      'the initials again (EMP-E47). HR then deletes the hire, and the photo file goes with it.',
  ),
  async ({ page }) => {
    // EMP-E46, EMP-E47
    test.setTimeout(240_000);
    const person: Hire = {
      first: 'Hla',
      last: `Photo ${RUN_ID}`,
      email: `hla.photo.${runMail}@apexhorizon.example`,
    };
    const requests = recordRequests(page);
    const photoAddress = (id: number) => new RegExp(`^/api/employees/${id}/photo/[0-9a-f]{32}$`);
    const saveWithPhoto = async (who: Hired) => {
      requests.clear();
      const uploaded = page.waitForResponse(
        (r) =>
          r.request().method() === 'POST' && r.url().endsWith(`/api/employees/${who.id}/photo`),
      );
      await saveEdit(page, who);
      const response = await uploaded;
      expect(response.status()).toBe(200);
      const body = response.request().postData() ?? '';
      expect(body).toContain('name="rowVersion"');
      expect(body).toContain('name="file"');
      // The save opens the profile, and the browser may then have dropped the upload's body: read
      // the stored address from the record.
      return (await getJson<EmployeeDto>(page, `/api/employees/${who.id}`)).photoUrl!;
    };
    const pictureLoads = async (address: string) => {
      const picture = heroPicture(page, `${person.first} ${person.last}`);
      await expect(picture).toHaveAttribute('src', address);
      await expect
        .poll(() => picture.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    };
    let who!: Hired;
    let first = '';
    let second = '';

    await step('HR hires a new employee and opens the record for editing', async () => {
      leftovers = true;
      who = await hire(page, person);
      await expect(heroPicture(page, who.name)).toHaveText(/^[A-Z]{1,2}$/);
      await openEdit(page, who);
      await expect(
        formSection(page, 'photo').getByRole('button', { name: 'Choose a profile photo' }),
      ).toBeVisible();
    });

    await step('A GIF and a JPG over 1 MB are refused on the form', async () => {
      await photoInput(page).setInputFiles({
        name: 'animation.gif',
        mimeType: 'image/gif',
        buffer: Buffer.from('GIF89a fictional'),
      });
      await expect(formSection(page, 'photo').getByRole('alert')).toHaveText(
        'Choose a PNG or JPG image.',
      );
      await photoInput(page).setInputFiles({
        name: 'large.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2 * 1024 * 1024)]),
      });
      await expect(formSection(page, 'photo').getByRole('alert')).toHaveText(
        'The image is larger than 1 MB.',
      );
      await expect(formSection(page, 'photo').getByRole('button', { name: 'Remove' })).toHaveCount(
        0,
      );
    });

    await step(
      'HR picks a PNG and saves: the employee first, then the photo as a file',
      async () => {
        await photoInput(page).setInputFiles(png('portrait.png', PNG_A));
        await expect(formSection(page, 'photo').getByRole('alert')).toHaveCount(0);
        await expect(
          formSection(page, 'photo').getByRole('button', { name: 'Change' }),
        ).toBeVisible();
        first = await saveWithPhoto(who);
        expect(first).toMatch(photoAddress(who.id));
        // Only the photo changed: no employee PUT, and the JSON never carries the picture.
        expect(requests.sent.filter((r) => r.method === 'PUT')).toEqual([]);
        await pictureLoads(first);
        const served = await page.request.get(first);
        expect(served.status()).toBe(200);
        expect(served.headers()['content-type']).toContain('image/png');
        expect(await activityMessages(page)).toContain(`Employee "${who.code}" photo changed`);
      },
    );

    await step('HR changes the photo; the old address stops working', async () => {
      await openEdit(page, who);
      await expect(
        formSection(page, 'photo').getByRole('button', { name: 'Change' }),
      ).toBeVisible();
      await photoInput(page).setInputFiles(png('portrait-2.png', PNG_B));
      second = await saveWithPhoto(who);
      expect(second).toMatch(photoAddress(who.id));
      expect(second).not.toBe(first);
      await pictureLoads(second);
      expect((await page.request.get(first)).status()).toBe(404);
    });

    await step('A save that does not touch the photo sends nothing for it', async () => {
      await openEdit(page, who);
      requests.clear();
      await page.getByLabel('Mobile phone').fill('+95 9 555 000 222');
      await saveEdit(page, who);
      expect(requests.sent.filter((r) => r.path.includes('/photo'))).toEqual([]);
      await pictureLoads(second);
    });

    await step('HR removes the photo; the initials come back', async () => {
      await openEdit(page, who);
      await formSection(page, 'photo').getByRole('button', { name: 'Remove' }).click();
      await expect(
        formSection(page, 'photo').getByRole('button', { name: 'Choose a profile photo' }),
      ).toBeVisible();
      requests.clear();
      await saveEdit(page, who);
      expect(
        requests.sent.filter((r) => r.method === 'DELETE' && r.path.endsWith('/photo')),
      ).toHaveLength(1);
      await expect(heroPicture(page, who.name)).toHaveText(/^[A-Z]{1,2}$/);
      const saved = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
      expect(saved.photoUrl).toBeNull();
      expect((await page.request.get(second)).status()).toBe(404);
      expect(await activityMessages(page)).toContain(`Employee "${who.code}" photo removed`);
    });

    await step('HR deletes the hire after confirming', async () => {
      await deleteHire(page, who);
      requests.stop();
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-19: a photo the server refuses leaves the rest of the record saved',
  flow(
    'EMP-RS-19',
    'The server checks every photo itself, whatever the screen allowed (EMP-E48). A small file ' +
      'whose header claims a picture wider than 4096 pixels is refused, because it would take ' +
      'huge memory to show; the other change of the same save (a new work email) is kept. When ' +
      'someone else changed the record after HR opened it, the photo is refused as out of date ' +
      'and HR is told to reload. Neither refusal stores a photo. HR then deletes the hire.',
  ),
  async ({ page }) => {
    // EMP-E48 (pixel limit, stale row version; the role without employees:Edit is in EMP-RS-20,
    // the 11th upload within a minute is skipped: see docs/REAL-SYSTEM-TEST-FLOWS.md section 3)
    test.setTimeout(150_000);
    const person: Hire = {
      first: 'Kyaw',
      last: `Pixel ${RUN_ID}`,
      email: `kyaw.pixel.${runMail}@apexhorizon.example`,
    };
    const newEmail = `kyaw.pixel.new.${runMail}@apexhorizon.example`;
    let who!: Hired;

    await step('HR hires a new employee', async () => {
      leftovers = true;
      who = await hire(page, person);
    });

    await step('A picture wider than 4096 pixels is refused; the new email is kept', async () => {
      await openEdit(page, who);
      await page.getByLabel('Work email').fill(newEmail);
      await photoInput(page).setInputFiles(png('too-wide.png', PNG_TOO_WIDE));
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(formBanner(page).filter({ hasText: 'could not be saved' })).toContainText(
        'Photo not saved. The image must be at most 4096 × 4096 pixels.',
        {
          timeout: 15_000,
        },
      );
      await expect(page).toHaveURL(new RegExp(`/employees/${who.id}/edit$`));
      const saved = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
      expect(saved.workEmail).toBe(newEmail);
      expect(saved.photoUrl).toBeNull();
    });

    await step('HR leaves the form without saving again', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).not.toHaveURL(/\/edit$/);
    });

    await step('Someone else changes the record while HR has it open', async () => {
      await openEdit(page, who);
      const current = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
      const changed = await callApi(
        page,
        'PUT',
        `/api/employees/${who.id}`,
        employmentBody(current, { workEmail: person.email }),
      );
      expect(changed.status).toBe(200);
    });

    await step('HR picks a photo and saves: it is refused as out of date', async () => {
      await photoInput(page).setInputFiles(png('portrait.png', PNG_A));
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(formBanner(page).filter({ hasText: 'could not be saved' })).toContainText(
        // The server's conflict text (docs/E2E-TEST-SCENARIOS.md EMP-E48 words it shorter).
        'Photo not saved. The record was changed or deleted by someone else. Reload it and try again.',
        {
          timeout: 15_000,
        },
      );
      const saved = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
      expect(saved.photoUrl).toBeNull();
      expect(saved.workEmail).toBe(person.email);
    });

    await step('HR leaves the form and deletes the hire after confirming', async () => {
      await page.getByRole('link', { name: 'Back' }).click();
      await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
      await expect(page).not.toHaveURL(/\/edit$/);
      await deleteHire(page, who);
    });
    leftovers = false;
  },
);

/** Signs in as another user in a fresh browser context (never with HR's saved session). */
async function signInAs(browser: Browser, baseURL: string, email: string, password: string) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1440, height: 900 },
    storageState: { cookies: [], origins: [] },
  });
  const user = await context.newPage();
  await blockWebFonts(user);
  await user.goto('/login');
  await user.getByLabel('Email, employee ID or phone').fill(email);
  await user.getByLabel('Password', { exact: true }).fill(password);
  await user.getByRole('button', { name: 'Sign in' }).click();
  await expect(user).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  return { context, user };
}

/** Ticks and unticks permissions of this run's own role on the permission screen, as HR. */
async function setGrants(page: Page, role: string, check: string[], uncheck: string[] = []) {
  await page.goto('/settings/roles');
  await listLoaded(page);
  await rowMenu(await findOne(page, /Search roles/, role), 'Edit permissions');
  await loaded(page);
  for (const label of check) {
    await page.getByRole('checkbox', { name: label, exact: true }).check();
  }
  for (const label of uncheck) {
    await page.getByRole('checkbox', { name: label, exact: true }).uncheck();
  }
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText(`Permissions of ${role} saved.`)).toBeVisible({ timeout: 15_000 });
}

test(
  'EMP-RS-20: what a role without the bank or sensitive keys may see and change',
  flow(
    'EMP-RS-20',
    'Employee data comes in layers, each with its own permission: the record (View, Edit), ' +
      'personal data and background (View / Edit sensitive) and the salary bank account (View / ' +
      'Edit bank, which also decides the payment method). HR gives a new colleague an account ' +
      'with a role of its own and changes the role step by step. Without the bank keys the ' +
      'payment method is read-only and says why, a save never touches it, and nothing tells ' +
      'whether an account exists, not even the printed profile (EMP-E37, EMP-E40). With View ' +
      'bank the account shows masked but stays read-only. Without Edit sensitive the background ' +
      'is read-only; without View sensitive it is not shown at all (EMP-E44). Without Edit the ' +
      'photo cannot be uploaded or removed (EMP-E48). The server refuses each of these when ' +
      'they are sent to it directly. HR then deletes the account, the role and both hires.',
  ),
  async ({ page, browser }, testInfo) => {
    // EMP-E37, EMP-E40, EMP-E44, EMP-E48 (a role without employees:Edit)
    test.setTimeout(600_000);
    const password = randomBytes(18).toString('base64url');
    let target!: Hired;
    let tester!: Hired;
    let email = '';

    await step(
      'HR hires a cashier (Cash, no account) and a colleague with an account',
      async () => {
        leftovers = true;
        target = await hire(page, {
          first: 'Cash',
          last: `Target ${RUN_ID}`,
          email: `cash.target.${runMail}@apexhorizon.example`,
          payment: 'Cash',
        });
        tester = await hire(page, {
          first: 'Role',
          last: `Tester ${RUN_ID}`,
          email: `role.tester.${runMail}@apexhorizon.example`,
        });
      },
    );

    await step('HR records one family member for the cashier', async () => {
      const current = await getJson<{ version: string | null }>(
        page,
        `/api/employees/${target.id}/background`,
      );
      const saved = await callApi(page, 'PUT', `/api/employees/${target.id}/background`, {
        family: [familyRow(1)],
        workExperience: [],
        qualifications: [],
        version: current.version,
      });
      expect(saved.status).toBe(200);
    });

    await step(`HR creates the role "${EMP_ROLE}" without the bank keys`, async () => {
      await page.goto('/settings/roles');
      await openDialog(page, 'Add role');
      await dialog(page).getByLabel('Role name').fill(EMP_ROLE);
      await dialog(page).getByRole('button', { name: 'Create role' }).click();
      await expect(toast(page, `Role "${EMP_ROLE}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await setGrants(page, EMP_ROLE, [
        'Dashboard View',
        'Employees View',
        'Employees Edit',
        'Employees View sensitive',
        'Employees Edit sensitive',
      ]);
    });

    await step(`HR gives ${tester.name} an account with that role`, async () => {
      await page.goto('/settings/users');
      await openDialog(page, 'Add user');
      await chooseInDialog(page, 'Employee', `${tester.name} (${tester.code})`);
      await chooseInDialog(page, 'Role', EMP_ROLE);
      // A throwaway password, generated for this run and never printed; the account is deleted below.
      await dialog(page).getByLabel('Initial password').fill(password);
      await dialog(page).getByRole('button', { name: 'Create user' }).click();
      await expect(toast(page, `User "${tester.name}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      const found = await getJson<{ items: { email: string; employeeId: number }[] }>(
        page,
        `/api/users/query?search=${encodeURIComponent(tester.name)}&pageIndex=0&pageSize=5`,
      );
      email = found.items.find((u) => u.employeeId === tester.id)!.email;
    });

    const signedIn = await signInAs(browser, testInfo.project.use.baseURL!, email, password);
    const user = signedIn.user;
    const openUserEdit = async (who: Hired) => {
      await user.goto(`/employees/${who.id}/edit`);
      await expect(user.getByRole('heading', { level: 1, name: 'Edit employee' })).toBeVisible();
      await expect(user.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
        new RegExp(`^${who.name.split(' ')[0]} `),
        {
          timeout: 15_000,
        },
      );
    };
    const saveUserEdit = async (who: Hired) => {
      await user.getByRole('button', { name: 'Save changes' }).click();
      await expect(toast(user, `Employee "${who.name}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
    };
    const methodIsCash = async () => {
      const radios = methodGroup(user).getByRole('radio');
      await expect(methodGroup(user).getByRole('radio', { name: 'Cash' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      for (const radio of await radios.all()) await expect(radio).toBeDisabled();
      await expect(formSection(user, 'bank')).toContainText(METHOD_NEEDS_BANK_HINT);
    };
    const requests = recordRequests(user);
    try {
      // EMP-E37 (first role: no bank key)
      await step(
        'Without the bank keys the method is read-only and the bank fields are left out',
        async () => {
          await openUserEdit(target);
          await methodIsCash();
          for (const field of BANK_FIELDS) {
            await expect(formSection(user, 'bank').getByLabel(field)).toHaveCount(0);
          }
        },
      );

      await step('A phone change saves, and nothing touches the method or the bank', async () => {
        requests.clear();
        await user.getByLabel('Mobile phone').fill('+95 9 555 000 333');
        await saveUserEdit(target);
        expect(
          requests.sent.filter((r) => r.path.endsWith('/bank-account') && r.method !== 'GET'),
        ).toEqual([]);
        for (const put of requests.sent.filter(
          (r) => r.method === 'PUT' && r.path === `/api/employees/${target.id}`,
        )) {
          expect(put.body?.['paymentMethod']).toBe('Cash');
        }
      });

      await step('The server refuses a change to Bank from this role', async () => {
        const current = (await user.request
          .get(`/api/employees/${target.id}`)
          .then((r) => r.json())) as EmployeeDto;
        const refused = await callApi(
          user,
          'PUT',
          `/api/employees/${target.id}`,
          employmentBody(current, { paymentMethod: 'Bank' }),
        );
        expect(refused.status).toBe(403);
        expect(refused.text).toContain(METHOD_NEEDS_BANK);
        const stored = await getJson<EmployeeDto>(page, `/api/employees/${target.id}`);
        expect(stored.paymentMethod).toBe('Cash');
      });

      // EMP-E40
      await step('Nothing tells this role whether an account exists', async () => {
        for (const who of [tester, target]) {
          const seen = (await user.request
            .get(`/api/employees/${who.id}`)
            .then((r) => r.json())) as EmployeeDto;
          expect(seen.bankAccountMasked, `${who.code}: no masked number`).toBeNull();
          await user.goto(`/employees/${who.id}`);
          await expect(payCard(user).locator('dd').first()).toHaveText(
            who === target ? 'Cash' : 'Bank transfer',
            { timeout: 15_000 },
          );
          await expect(payCard(user)).not.toContainText(ACCOUNT_KEPT_NOTE);
          await expect(payCard(user)).not.toContainText(NO_ACCOUNT_NOTE);
          await expect(payCard(user).getByRole('button', { name: /account number/ })).toHaveCount(
            0,
          );
        }
        // HR, with the bank keys, sees that the colleague has an account.
        const hrView = await getJson<EmployeeDto>(page, `/api/employees/${tester.id}`);
        expect(hrView.bankAccountMasked).not.toBeNull();
      });

      await step('The printed profile has no bank information either', async () => {
        await user.goto(`/employees/${tester.id}`);
        await expect(user.getByRole('heading', { level: 1, name: tester.name })).toBeVisible({
          timeout: 15_000,
        });
        await user.evaluate(() => {
          const w = window as unknown as { printed: number };
          w.printed = 0;
          window.print = () => {
            w.printed++;
          };
        });
        await user.getByRole('button', { name: `Print profile of ${tester.name}` }).click();
        await expect
          .poll(() => user.evaluate(() => (window as unknown as { printed: number }).printed))
          .toBeGreaterThan(0);
        const printout = user.locator('app-profile-print');
        await expect(printout).toContainText(tester.code);
        await expect(printout).not.toContainText('Bank information');
        await expect(printout).not.toContainText('No bank account on file.');
      });

      // EMP-E37 (second role: View bank, no Edit bank), EMP-E40 (with View bank)
      await step('HR adds View bank to the role', async () => {
        await setGrants(page, EMP_ROLE, ['Employees View bank']);
      });

      await step('With View bank the bank fields show read-only and are not required', async () => {
        await openUserEdit(target);
        await methodIsCash();
        for (const field of BANK_FIELDS) {
          await expect(formSection(user, 'bank').getByLabel(field)).toBeDisabled();
          await expect(bankLabel(user, field).locator('.above__req')).toHaveCount(0);
        }
        requests.clear();
        await user.getByLabel('Mobile phone').fill('+95 9 555 000 444');
        await saveUserEdit(target);
        expect(
          requests.sent.filter((r) => r.path.endsWith('/bank-account') && r.method !== 'GET'),
        ).toEqual([]);
        const stored = await getJson<EmployeeDto>(page, `/api/employees/${target.id}`);
        expect(stored.paymentMethod).toBe('Cash');
      });

      await step('With View bank the masked account number comes back', async () => {
        const seen = (await user.request
          .get(`/api/employees/${tester.id}`)
          .then((r) => r.json())) as EmployeeDto;
        expect(seen.bankAccountMasked).toMatch(new RegExp(`${ACCOUNT_NUMBER.slice(-4)}$`));
        await user.goto(`/employees/${tester.id}`);
        await expect(payCard(user)).toContainText(`•••• •••• ${ACCOUNT_NUMBER.slice(-4)}`, {
          timeout: 15_000,
        });
      });

      // EMP-E44
      await step('HR takes Edit sensitive away from the role', async () => {
        await setGrants(page, EMP_ROLE, [], ['Employees Edit sensitive']);
      });

      await step('The background is read-only, with no Add, Remove or Edit link', async () => {
        await openUserEdit(target);
        const family = formSection(user, 'family');
        await expect(family).toContainText(ROLE_READONLY);
        await expect(bgRow(user, 'Family member 1').getByLabel('Name')).toBeDisabled();
        await expect(family.getByRole('button', { name: 'Add family member' })).toHaveCount(0);
        await expect(family.getByRole('button', { name: /^Remove family member/ })).toHaveCount(0);
        await user.goto(`/employees/${target.id}?tab=background`);
        await expect(bgRows(user, 'Family members')).toHaveCount(1, { timeout: 15_000 });
        await expect(user.getByRole('link', { name: 'Edit family members' })).toHaveCount(0);
      });

      await step('The server refuses a background save without Edit sensitive', async () => {
        const current = await user.request.get(`/api/employees/${target.id}/background`);
        expect(current.status()).toBe(200);
        const refused = await callApi(
          user,
          'PUT',
          `/api/employees/${target.id}/background`,
          await current.json(),
        );
        expect(refused.status).toBe(403);
      });

      await step('HR takes View sensitive and View bank away as well', async () => {
        await setGrants(page, EMP_ROLE, [], ['Employees View sensitive', 'Employees View bank']);
      });

      await step(
        'The background is not shown at all, and the server refuses to read it',
        async () => {
          await user.goto(`/employees/${target.id}?tab=background`);
          await expect(user.getByRole('tabpanel').getByText('Not available')).toBeVisible({
            timeout: 15_000,
          });
          await expect(bgTable(user, 'Family members')).toHaveCount(0);
          await openUserEdit(target);
          await expect(formSection(user, 'employment')).toBeVisible();
          await expect(formSection(user, 'family')).toHaveCount(0);
          await expect(formSection(user, 'qualifications')).toHaveCount(0);
          const read = await user.request.get(`/api/employees/${target.id}/background`);
          expect(read.status()).toBe(403);
        },
      );

      // EMP-E48 (a role without employees:Edit)
      await step('HR takes Edit away; the photo can then not be uploaded or removed', async () => {
        await setGrants(page, EMP_ROLE, [], ['Employees Edit']);
        const { rowVersion } = await getJson<EmployeeDto>(page, `/api/employees/${target.id}`);
        await user.goto('/dashboard');
        const upload = await uploadPhoto(user, target.id, rowVersion, PNG_A);
        expect(upload.status).toBe(403);
        const remove = await callApi(user, 'DELETE', `/api/employees/${target.id}/photo`, {
          rowVersion,
        });
        expect(remove.status).toBe(403);
        const stored = await getJson<EmployeeDto>(page, `/api/employees/${target.id}`);
        expect(stored.photoUrl).toBeNull();
      });
    } finally {
      requests.stop();
      await signedIn.context.close();
    }

    await step(`HR deletes the account of ${tester.name}, then the role`, async () => {
      await page.goto('/settings/users');
      await listLoaded(page);
      await rowMenu(await findOne(page, /Search by name or email/, tester.name), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `User "${tester.name}" deleted.`)).toBeVisible({ timeout: 15_000 });
      await page.goto('/settings/roles');
      await listLoaded(page);
      await rowMenu(await findOne(page, /Search roles/, EMP_ROLE), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `Role "${EMP_ROLE}" deleted.`)).toBeVisible({ timeout: 15_000 });
    });

    await step('HR deletes both hires after confirming', async () => {
      await deleteHire(page, tester);
      await deleteHire(page, target);
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-21: one save may change the phone together with the photo',
  flow(
    'EMP-RS-21',
    'HR often corrects several things at once, here a new phone number and a new photo. The ' +
      'screen sends each part to its own address (personal details first, then the photo), and ' +
      'the photo must find the record as the personal details left it, so the whole save ' +
      'succeeds. HR then deletes the hire.',
  ),
  async ({ page }) => {
    // Regression check of the edit save order: personal details, then the photo
    test.setTimeout(150_000);
    const person: Hire = {
      first: 'Mya',
      last: `Combo ${RUN_ID}`,
      email: `mya.combo.${runMail}@apexhorizon.example`,
    };
    let who!: Hired;

    await step('HR hires a new employee', async () => {
      leftovers = true;
      who = await hire(page, person);
    });

    await step('HR changes the phone and picks a photo, then saves once', async () => {
      await openEdit(page, who);
      await page.getByLabel('Mobile phone').fill('+95 9 555 000 555');
      await photoInput(page).setInputFiles(png('portrait.png', PNG_A));
      await saveEdit(page, who);
      const saved = await getJson<EmployeeDto>(page, `/api/employees/${who.id}`);
      expect(saved.photoUrl).toMatch(new RegExp(`^/api/employees/${who.id}/photo/[0-9a-f]{32}$`));
      const personal = await getJson<{ phone: string }>(page, `/api/employees/${who.id}/personal`);
      expect(personal.phone).toBe('+95 9 555 000 555');
    });

    await step('HR deletes the hire after confirming', async () => {
      await deleteHire(page, who);
    });
    leftovers = false;
  },
);

test(
  'EMP-RS-22: one save may change the position together with the phone',
  flow(
    'EMP-RS-22',
    'HR moves an employee to another position and corrects the phone number in the same visit. ' +
      'The screen saves the employment details first, then the personal details, and the second ' +
      'part must find the record as the first left it, so the whole save succeeds and the ' +
      'history records the promotion. HR then deletes the hire.',
  ),
  async ({ page }) => {
    // Regression check of the edit save order: employment details, then personal details
    test.setTimeout(150_000);
    const person: Hire = {
      first: 'Nwe',
      last: `Combo ${RUN_ID}`,
      email: `nwe.combo.${runMail}@apexhorizon.example`,
    };
    let who!: Hired;

    await step('HR hires a new employee', async () => {
      leftovers = true;
      who = await hire(page, person);
    });

    await step('HR changes the position and the phone, then saves once', async () => {
      await openEdit(page, who);
      await choose(page, 'Position', 'Payroll Officer');
      await page.getByLabel('Mobile phone').fill('+95 9 555 000 666');
      await saveEdit(page, who);
      await expect(page.getByText('Payroll Officer · Human Resources')).toBeVisible();
      const personal = await getJson<{ phone: string }>(page, `/api/employees/${who.id}/personal`);
      expect(personal.phone).toBe('+95 9 555 000 666');
    });

    await step('HR deletes the hire after confirming', async () => {
      await deleteHire(page, who);
    });
    leftovers = false;
  },
);

// EMP-E06, EMP-E17 and the reporting line as one story
test(
  'EMP-RS-23: a team leader resigns and the team is handed over to a new leader',
  flow(
    'EMP-RS-23',
    'A (fictional) team leader with two people resigns. The resignation does not move the team: ' +
      'after the exit both people still show the former leader under "Reports to", so HR has to ' +
      'hand the team over. The senior member becomes the new leader and reports to Su Myat Noe; ' +
      'the other member now reports to the new leader. From then on nobody can be put under the ' +
      'person who left: the server refuses a manager who has left. The record of the leaver can ' +
      'be deleted only after the handover, because while people report to them it is still in ' +
      'use (a real company keeps the former employee; the test removes its own people).',
  ),
  async ({ page }) => {
    test.setTimeout(180_000);
    const boss = { name: 'Su Myat Noe', code: 'EMP002' };
    let leader!: Hired;
    let senior!: Hired;
    let member!: Hired;

    const reportsTo = (who: Hired) =>
      step(`${who.name}: Employment tab`, async () => {
        await page.goto(`/employees/${who.id}`);
        await page.getByRole('tab', { name: 'Employment' }).click();
        await loaded(page);
        return page.locator('.tile').filter({ hasText: 'Reports to' }).getByRole('link');
      });

    await step('A team: a leader and two people who report to the leader', async () => {
      leftovers = true;
      await page.goto('/employees/list');
      await loaded(page);
      const add = async (letter: string, last: string, managerId?: number) => {
        const who = await hireFictional(page, {
          code: `T${letter}-${TAG}`,
          first: 'Fictional',
          last: `${last} ${TAG}`,
          managerId,
        });
        created.push(who.id);
        return who;
      };
      leader = await add('L', 'Leader');
      senior = await add('S', 'Senior', leader.id);
      member = await add('M', 'Member', leader.id);
      await page.goto(`/employees/${leader.id}`);
      await page.getByRole('tab', { name: 'Employment' }).click();
      const team = page.getByRole('region', { name: 'Direct reports' });
      await expect(team).toContainText('2 direct reports', { timeout: 15_000 });
      await expect(team.getByRole('link')).toHaveText([member.name, senior.name]);
    });

    await step('The leader resigns; today is the last working day', async () => {
      await openEdit(page, leader);
      await choose(page, 'Employment status', 'Resigned');
      await page.getByLabel('Exit date').fill(isoDay(0));
      await saveEdit(page, leader);
      await expect(page.getByLabel('Employee summary')).toContainText('Resigned');
      await expect(await historyEntry(page, 'Status changed to Resigned')).toContainText('Exit');
    });

    await step('The exit does not move the team: both still report to the leaver', async () => {
      for (const who of [senior, member]) {
        await expect(await reportsTo(who)).toHaveText(leader.name);
      }
    });

    await step('The leaver’s record cannot be deleted while the team depends on it', async () => {
      await deleteFromProfile(page, leader);
      const refusal = toast(page, /cannot be deleted because it is used by/);
      await expect(refusal).toBeVisible({ timeout: 15_000 });
      await expect(refusal).toContainText('2 direct report(s)');
    });

    await step(
      'Handover: the senior member leads the team and reports to Su Myat Noe',
      async () => {
        await openEdit(page, senior);
        await choose(page, 'Reports to', `${boss.name} (${boss.code})`);
        await saveEdit(page, senior);
        await expect(await reportsTo(senior)).toHaveText(boss.name);
        await openEdit(page, member);
        await choose(page, 'Reports to', `${senior.name} (${senior.code})`);
        await saveEdit(page, member);
        await expect(await reportsTo(member)).toHaveText(senior.name);
      },
    );

    await step('Nobody can be put under the person who left', async () => {
      const current = await getJson<EmployeeDto>(page, `/api/employees/${member.id}`);
      const refused = await callApi(
        page,
        'PUT',
        `/api/employees/${member.id}`,
        employmentBody(current, { managerId: leader.id }),
      );
      expect(refused.status, refused.text).toBe(400);
      expect(refused.text).toContain('A manager cannot be an employee who has left.');
    });

    await step('Clean-up: the three fictional people are deleted', async () => {
      // The leaver first: nobody reports to them any more. Then the member before the new leader.
      for (const who of [leader, member, senior]) await deleteHire(page, who);
    });
    leftovers = false;
  },
);
