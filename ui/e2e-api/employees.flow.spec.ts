import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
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
  await page.getByLabel('Account number').fill('123456789012');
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

/** The account number every hire of these tests gets (fictional). */
const ACCOUNT_NUMBER = '123456789012';

/**
 * Opens the edit form. Workaround for the bug that EMP-RS-02 reports: the form loads the masked
 * account number ("********9012") and refuses to save it ("Account number has an invalid
 * format."), so HR has to type the full number again before any other change can be saved.
 * Pass `retypeAccount: false` to see the form as it loads.
 */
async function openEdit(page: Page, who: Hired, { retypeAccount = true } = {}) {
  await page.goto(`/employees/${who.id}/edit`);
  await expect(page.getByRole('heading', { level: 1, name: 'Edit employee' })).toBeVisible();
  await expect(page.getByLabel('First name')).toHaveValue(who.name.split(' ')[0], {
    timeout: 15_000,
  });
  if (retypeAccount) await page.getByLabel('Account number').fill(ACCOUNT_NUMBER);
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

/** Safety net: deletes, through the API, what a failed test of this run left behind. */
async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const left: string[] = [];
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
    // APP BUG (real system only): the edit form cannot be saved. It loads the masked account
    // number ("********9012") into "Account number", whose digits-only rule (pattern 'digits' in
    // shared/forms/form-builder.ts) refuses it: "Account number has an invalid format." and
    // "1 field needs your attention". The HTTP adapter would accept the masked value
    // (EmployeeHttpService.saveBank reads the full number again when isMasked), but the request
    // is never sent. Every edit in API mode (EMP-E18, exits, EMP-E24) needs the full account
    // number typed again. Remove test.fail() once an unchanged masked number can be saved.
    test.fail(true, 'Edit employee refuses the masked bank account number it loaded itself');
    await step('HR opens the employee’s record for editing', async () => {
      await openEdit(page, hired, { retypeAccount: false });
      await expect(page.getByLabel('Account number')).toHaveValue(/^\*+\d{4}$/);
    });
    await step('HR changes only the mobile phone and saves', async () => {
      await page.getByLabel('Mobile phone').fill('+95 9 555 000 111');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText('Account number has an invalid format.')).toBeHidden();
      await expect(toast(page, `Employee "${hired.name}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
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
