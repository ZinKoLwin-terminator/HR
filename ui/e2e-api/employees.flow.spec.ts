import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { closeFilters, openFilters } from '../e2e/filters';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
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
  await page.getByLabel('First name').fill(h.first);
  await page.getByLabel('Last name').fill(h.last);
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
  await page.getByRole('textbox', { name: 'Full name', exact: true }).fill('Htay Win');
  await choose(page, 'Relationship', 'Father');
  await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 987 654 321');
  await choose(page, 'Company', h.company ?? 'APEX Technologies');
  await choose(page, 'Branch', h.branch ?? 'Yangon Head Office');
  await choose(page, 'Department', h.department ?? 'Human Resources');
  await choose(page, 'Position', h.position ?? 'HR Executive');
  if (h.manager) await choose(page, 'Reports to', h.manager);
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
  await expect(page.getByLabel('First name')).toHaveValue(who.name.split(' ')[0], {
    timeout: 15_000,
  });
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

/** Safety net: deletes, through the API, what a failed test of this run left behind. */
async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const left: string[] = [];
  // Sign-in accounts of this run's hires (EMP-RS-14) go before their employees.
  const users = await api.get('/api/users/query', {
    params: { search: RUN_ID, pageIndex: 0, pageSize: 50 },
  });
  const accounts = (
    (await users.json()) as {
      items: { id: number; employeeId: number; displayName: string; rowVersion: string }[];
    }
  ).items.filter((u) => created.includes(u.employeeId));
  for (const account of accounts) {
    const deleted = await api.delete(`/api/users/${account.id}`, {
      data: { rowVersion: account.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`user ${account.displayName}`);
  }
  // Documents of this run (EMP-RS-05, EMP-RS-12): their titles carry the run id.
  const documents = await api.get('/api/employee-documents/query', {
    params: { search: RUN_ID, pageIndex: 0, pageSize: 50 },
  });
  const ownDocuments = (
    (await documents.json()) as { items: { id: number; title: string; rowVersion: string }[] }
  ).items.filter((d) => d.title.includes(RUN_ID));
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
      (await found.json()) as { items: { id: number; code: string; rowVersion: string }[] }
    ).items.filter((i) => i.code.includes(TAG));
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
      'required details missing, an applicant younger than 18, a probation that ends before the ' +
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
      await expect(page.getByText('First name is required.')).toBeVisible();
    });

    await step(
      'A 17-year-old, a phone "abc" and a probation ending too early are refused',
      async () => {
        const today = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        // One day short of 18 years: still too young.
        const young = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate() + 1);
        await page
          .getByLabel('Date of birth')
          .fill(`${young.getFullYear()}-${pad(young.getMonth() + 1)}-${pad(young.getDate())}`);
        await page.getByLabel('Mobile phone').fill('abc');
        await page.getByLabel('Probation end date').fill('2020-01-01');
        await page.getByLabel('Last name').click();
        await expect(page.getByText('Employee must be at least 18 years old.')).toBeVisible();
        await expect(page.getByText(/Enter a valid phone number/)).toBeVisible();
        await expect(page.getByText('End date must be on or after the start date.')).toBeVisible();
      },
    );

    await step('Exactly 18 years old is old enough', async () => {
      const today = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      await page
        .getByLabel('Date of birth')
        .fill(`${today.getFullYear() - 18}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`);
      await page.getByLabel('Last name').click();
      await expect(page.getByText('Employee must be at least 18 years old.')).toBeHidden();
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
      await page.getByLabel('Last name').click();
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
      await expect(page.getByLabel('First name')).toHaveValue(person.first);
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
      'department narrow the list, and "Clear filters" brings every employee back. A joining-date ' +
      'range finds the people who joined in 2014 and 2015. Sorting by name works both ways, and ' +
      'the pages move on in steps of the page size. The server does the searching, filtering, ' +
      'sorting and paging; nothing is changed.',
  ),
  async ({ page }) => {
    const search = page.getByRole('searchbox', { name: /Search by employee code/ });
    const pager = page.getByText(/^Showing [\d–]+ of \d+ employees$/).first();
    const filters = page.getByRole('dialog', { name: 'Filters' });
    const names = () => rows(page).locator('.person__name').allInnerTexts();
    const statuses = () => rows(page).locator('td .status').allInnerTexts();
    let total = 0;

    // EMP-E03
    await step('HR comes from the dashboard through the menu and searches "carter"', async () => {
      await page.goto('/dashboard');
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      const group = nav.getByRole('button', { name: 'Employees' });
      if ((await group.getAttribute('aria-expanded')) !== 'true') await group.click();
      await nav.getByRole('link', { name: 'Employee List' }).click();
      await expect(page).toHaveURL(/\/employees\/list/);
      await listLoaded(page);
      await expect(pager).toContainText('Showing 1–10 of');
      total = Number(/of (\d+) employees/.exec(await pager.innerText())![1]);
      expect(total, 'the seeded employees at least').toBeGreaterThanOrEqual(60);
      await search.fill('carter');
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(rows(page).first()).toContainText('Daniel Carter');
      await expect(rows(page).first()).toContainText('EMP005');
    });

    // EMP-E01
    await step('HR clears the search; every employee is back', async () => {
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await expect(search).toHaveValue('');
      await expect(pager).toHaveText(`Showing 1–10 of ${total} employees`, { timeout: 15_000 });
    });

    await step('Status "On probation" lists only people on probation', async () => {
      await openFilters(page);
      await filters.getByRole('button', { name: 'On probation' }).click();
      await closeFilters(page);
      await expect
        .poll(async () => [...new Set(await statuses())], { timeout: 15_000 })
        .toEqual(['Probation']);
    });

    await step('Adding the Engineering department narrows it to Engineering', async () => {
      await openFilters(page);
      await openSelect(filters.getByRole('combobox', { name: 'Department' }));
      await page.getByRole('option', { name: 'Engineering', exact: true }).click();
      await closeFilters(page);
      await expect(page.getByLabel('Active filters')).toContainText('Engineering');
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

    await step('"Clear filters" brings every employee back', async () => {
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await expect(pager).toHaveText(`Showing 1–10 of ${total} employees`, { timeout: 15_000 });
      await expect(page.getByLabel('Active filters')).toHaveCount(0);
    });

    // EMP-E02
    await step('Joined from 2014-01-01 to 2015-12-31 finds the three earliest hires', async () => {
      await openFilters(page);
      await filters.getByLabel('Joined from').fill('2014-01-01');
      await filters.getByLabel('Joined to').fill('2015-12-31');
      await closeFilters(page);
      await expect(rows(page)).toHaveCount(3, { timeout: 15_000 });
      expect((await names()).sort()).toEqual(['Kyaw Zin Htet', 'Su Myat Noe', 'Thura Aung']);
      await page.getByRole('button', { name: 'Clear filters' }).click();
      await expect(pager).toHaveText(`Showing 1–10 of ${total} employees`, { timeout: 15_000 });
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
      await expect(pager).toHaveText(`Showing 11–20 of ${total} employees`, { timeout: 15_000 });
      await expect(rows(page)).toHaveCount(10);
      await expect(page.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.getByRole('button', { name: 'Previous page' }).click();
      await expect(pager).toHaveText(`Showing 1–10 of ${total} employees`, { timeout: 15_000 });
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
