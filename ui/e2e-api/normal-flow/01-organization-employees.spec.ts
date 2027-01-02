/**
 * Flow 1 on the real system: the company structure, then a new employee on top of it (normal
 * flow).
 *
 * Su Myat Noe (HR Administrator, the saved session) checks the structure an employee depends on:
 * company -> branch -> department -> position (with its job grade), and the reporting lines. She
 * adds a company and a branch, then hires Nilar Htay (HR Executive, grade G2 filled in from the
 * position), files her contract, switches her salary to cash, adds her background and photo, and
 * tries her first annual leave. She promotes her, prints an employment certificate, and looks at
 * the do-not-rehire list.
 *
 * Only Su Myat Noe acts in this flow, so no throwaway account is made.
 *
 * Differences from the guide and the mock flow on the real system:
 *  - Every record carries this run's tag: the company is "Brand New Co <tag>" (code BNC-<tag>),
 *    the branch "Bago Warehouse <tag>" (BGO-<tag>), the hire "Nilar Htay NF01 <tag>" with her own
 *    work email, the document "Employment contract NF01 <tag>". The employee code is the one the
 *    form suggests. Counts are compared with the number before the flow, not fixed numbers.
 *  - Nilar's leave: this year's annual leave is refused (she has not served three months), and a
 *    2027 day fits her 2027 balance. Submitted leave can never be deleted and would keep the hire
 *    in the database for good, so the 2027 request is saved as a draft and deleted from its
 *    details instead of submitted.
 *  - The promotion is Nilar's own (HR Executive G2 -> Payroll Officer G3), not EMP046 Hein Thant
 *    Zin's: a seed employee's history is never changed.
 *  - Do-not-rehire: entries can only be lifted, never deleted, and an employee with an entry can
 *    no longer be deleted. Nobody is added: the flow opens the Add prompt on former employee
 *    EMP044 Tun Tun Naing, cancels it, and shows the list.
 *
 * What it leaves in the database: the activity log and the temporal history of the rows it
 * created and deleted (employee, bank account, leave draft). Everything else is removed at the end
 * (and at the start, for an interrupted run): the leave draft, the document, the employee (with
 * her background, photo and bank account), the branch and the company.
 *
 * Guide: Flow 1
 */
import { Locator, Page } from '@playwright/test';
import { closeFilters, openFilters } from '../../e2e/filters';
import { alertDialog, dialogFocused, loaded, rows } from '../helpers';
import { call, Versioned } from '../payroll-support';
import { SESSION_FILE } from '../session';
import {
  dialog,
  expect as baseExpect,
  openMenu,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
// Set here, not with test.setTimeout() inside the test: the time after the test (saving the
// videos and the trace) then gets the same limit.
test.describe.configure({ timeout: 480_000 });
test.use({ actionTimeout: 15_000 });

/** Screens load from the API: the checks wait up to 15 s. */
const expect = baseExpect.configure({ timeout: 15_000 });

/** Marks the flow's records: "NF01" finds leftovers of earlier runs, the tag this run's. */
const MARK = 'NF01';
/** Five characters of the run id: organization codes are short. */
const TAG = RUN_ID.slice(-5);
const COMPANY = { code: `BNC-${TAG}`, name: `Brand New Co ${TAG}` };
const BRANCH = { code: `BGO-${TAG}`, name: `Bago Warehouse ${TAG}` };
const NILAR = {
  first: 'Nilar',
  last: `Htay ${MARK} ${TAG}`,
  name: `Nilar Htay ${MARK} ${TAG}`,
  email: `nilar.htay.${MARK.toLowerCase()}.${TAG.toLowerCase()}@apexhorizon.example`,
};
const DOCUMENT = `Employment contract ${MARK} ${TAG}`;
const LEAVE_REASON = `Family visit (${MARK} ${RUN_ID})`;

/** A 1 x 1 PNG, enough for the profile photo. */
const PHOTO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const section = (page: Page, id: string) => page.locator(`#sec-${id}`);
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const p2 = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

interface Coded extends Versioned {
  code: string;
  name: string;
  legalName?: string;
}
interface EmployeeRow extends Versioned {
  employeeCode: string;
  lastName: string;
  workEmail: string;
}

/**
 * Chooses an option of a Material select inside `scope`. It is opened by its arrow end (a centred
 * click can land on the floating label) and again until its list opens: a select does not open
 * while its options are still loading from the API.
 */
async function choose(page: Page, scope: Locator | Page, name: string, option: string | RegExp) {
  const select = scope.getByRole('combobox', { name, exact: true });
  await select.waitFor();
  const list = page.getByRole('listbox');
  await expect(async () => {
    if ((await list.count()) === 0) {
      const box = await select.boundingBox();
      if (!box) throw new Error(`${name} is not visible`);
      await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
    }
    await expect(list).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page
    .getByRole('option', { name: option, exact: typeof option === 'string' })
    .first()
    .click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Clicks a button that opens a dialog, again if the screen was not ready for the first click. */
async function openDialogBy(page: Page, button: Locator) {
  await expect(async () => {
    if (!(await dialog(page).isVisible())) await button.click();
    await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await dialogFocused(page);
}

/** Opens an employee's profile from the employee list (navigation inside the app). */
async function openProfile(page: Page, search: string, name: string) {
  await openMenu(page, 'Employees', 'Employee List');
  await expect(page).toHaveURL(/\/employees\/list/);
  await page.getByRole('searchbox', { name: /Search by employee code/ }).fill(search);
  const found = page.locator('tr.emp-row');
  await expect(found).toHaveCount(1);
  await found.first().getByRole('link', { name }).click();
  await expect(heading(page)).toHaveText(name);
  await loaded(page);
}

/** Opens the edit form of the profile on screen once its data has loaded. */
async function editProfile(page: Page, firstName: string) {
  await page.getByRole('link', { name: 'Edit profile' }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await expect(page.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
    new RegExp(`^${firstName} `),
  );
}

async function saveProfile(page: Page, name: string) {
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`Employee "${name}" updated successfully.`)).toBeVisible();
  await expect(page).toHaveURL(/\/employees\/\d+$/);
  await loaded(page);
}

/** Selects a profile tab and waits until it is the selected one. */
async function profileTab(page: Page, name: string) {
  const tab = page.getByRole('tab', { name: new RegExp(`^${name}`) });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await loaded(page);
}

/** The next weekday after today in this year that is not a holiday, or null (late December). */
async function nextWorkingDayThisYear(page: Page): Promise<string | null> {
  const holidays = (await call<{ date: string }[]>(page, 'GET', '/api/holidays')).json.map(
    (h) => h.date,
  );
  const d = new Date();
  const year = d.getFullYear();
  for (d.setDate(d.getDate() + 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    if (d.getDay() !== 0 && d.getDay() !== 6 && !holidays.includes(iso(d))) return iso(d);
  }
  return null;
}

/** The flow's hires (any run): the last name and the work email carry the mark. */
async function hires(page: Page): Promise<EmployeeRow[]> {
  const found = await call<{ items: EmployeeRow[] }>(
    page,
    'GET',
    `/api/employees/query?search=${MARK}&pageSize=50`,
  );
  return (found.json?.items ?? []).filter(
    (e) => e.lastName.startsWith(`Htay ${MARK} `) && e.workEmail.startsWith('nilar.htay.nf01.'),
  );
}

/** The flow's contracts (any run), by their title. */
async function documents(page: Page): Promise<(Versioned & { title: string })[]> {
  const found = await call<{ items: (Versioned & { title: string })[] }>(
    page,
    'GET',
    `/api/employee-documents/query?search=${MARK}&pageSize=50`,
  );
  return (found.json?.items ?? []).filter((d) =>
    d.title.startsWith(`Employment contract ${MARK} `),
  );
}

/** The flow's branches (any run): code BGO-<5 characters>, name "Bago Warehouse ...". */
async function branches(page: Page): Promise<Coded[]> {
  const found = await call<{ items: Coded[] }>(
    page,
    'GET',
    '/api/branches/query?search=BGO-&pageSize=50',
  );
  return (found.json?.items ?? []).filter(
    (b) => /^BGO-[A-Z0-9]{5}$/.test(b.code) && b.name.startsWith('Bago Warehouse '),
  );
}

/** The flow's companies (any run): code BNC-<5 characters>, name "Brand New Co ...". */
async function companies(page: Page): Promise<Coded[]> {
  const found = await call<Coded[]>(page, 'GET', '/api/companies');
  return (found.json ?? []).filter(
    (c) => /^BNC-[A-Z0-9]{5}$/.test(c.code) && c.name.startsWith('Brand New Co '),
  );
}

/**
 * Removes what this flow creates, by its marks, so leftovers of an interrupted run go too: leave
 * drafts of the hire, the contract, the hire, then the branch and the company. Seed records are
 * never touched (the codes and names are this flow's own patterns).
 */
async function cleanUp(page: Page) {
  const ours = await hires(page);
  for (const hire of ours) {
    const leave = await call<{ items: (Versioned & { status: string })[] }>(
      page,
      'GET',
      `/api/leave-applications/query?employeeId=${hire.id}&pageSize=50`,
    );
    for (const draft of (leave.json?.items ?? []).filter((a) => a.status === 'Draft')) {
      const gone = await call(page, 'DELETE', `/api/leave-applications/${draft.id}`, {
        rowVersion: draft.rowVersion,
      });
      expect(gone.status, `delete leave draft ${draft.id}: ${gone.text}`).toBeLessThan(300);
    }
  }
  for (const doc of await documents(page)) {
    const gone = await call(page, 'DELETE', `/api/employee-documents/${doc.id}`, {
      rowVersion: doc.rowVersion,
    });
    expect(gone.status, `delete document ${doc.title}: ${gone.text}`).toBeLessThan(300);
  }
  for (const hire of ours) {
    const fresh = await call<Versioned>(page, 'GET', `/api/employees/${hire.id}`);
    if (fresh.status !== 200) continue;
    const gone = await call(page, 'DELETE', `/api/employees/${hire.id}`, {
      rowVersion: fresh.json.rowVersion,
    });
    expect(gone.status, `delete employee ${hire.employeeCode}: ${gone.text}`).toBeLessThan(300);
  }
  for (const branch of await branches(page)) {
    const gone = await call(page, 'DELETE', `/api/branches/${branch.id}`, {
      rowVersion: branch.rowVersion,
    });
    expect(gone.status, `delete branch ${branch.code}: ${gone.text}`).toBeLessThan(300);
  }
  for (const company of await companies(page)) {
    const gone = await call(page, 'DELETE', `/api/companies/${company.id}`, {
      rowVersion: company.rowVersion,
    });
    expect(gone.status, `delete company ${company.code}: ${gone.text}`).toBeLessThan(300);
  }
}

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  const context = await browser.newContext({
    storageState: SESSION_FILE,
    baseURL: testInfo.project.use.baseURL,
  });
  const page = await context.newPage();
  try {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    await page.goto('/dashboard');
    await cleanUp(page);
  } finally {
    await context.close();
  }
});

test('Flow 1: organization structure and a new employee', async ({ page }) => {
  let companiesBefore = 0;
  let employeeCode = '';

  await test.step('Su Myat Noe opens the app (her saved session)', async () => {
    await page.goto('/dashboard');
    await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  });

  await test.step('Preconditions: leftovers of an interrupted run are removed', async () => {
    await cleanUp(page);
    companiesBefore = (await call<Coded[]>(page, 'GET', '/api/companies')).json.length;
  });

  await test.step(`She looks at the companies (AHT, AHL, AHV) and adds ${COMPANY.name}`, async () => {
    await openMenu(page, 'Organization', 'Companies');
    await loaded(page);
    await expect(rows(page)).toHaveCount(companiesBefore);
    for (const name of ['APEX Technologies', 'APEX Logistics', 'APEX Ventures']) {
      await expect(rows(page).filter({ hasText: name })).toHaveCount(1);
    }
    await page.getByRole('button', { name: 'Add company' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/new$/);
    await page.getByLabel('Company code').fill(COMPANY.code);
    await page.getByLabel('Company name').fill(COMPANY.name);
    // The form also needs these (the guide names only code and name; fictional values).
    await page.getByLabel('Legal name').fill(`${COMPANY.name} Ltd`);
    await page.getByLabel('Founded date').fill('2020-05-01');
    await page.getByLabel('Industry').fill('Retail');
    await page.getByLabel('Email').fill('hello@brandnew.example');
    await page.getByLabel('Phone').fill('+95 1 555 0999');
    await page.getByLabel('City').fill('Yangon');
    await page.getByRole('button', { name: 'Create company' }).click();
    await expect(page.getByText(`Company "${COMPANY.name}" created successfully.`)).toBeVisible();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
    await page.getByRole('link', { name: 'Back to companies' }).click();
    await loaded(page);
    await expect(rows(page)).toHaveCount(companiesBefore + 1);
  });

  await test.step('She opens APEX Logistics, adds a branch and opens the company edit page', async () => {
    await rows(page)
      .filter({ hasText: 'APEX Logistics' })
      .getByText('APEX Logistics')
      .first()
      .click();
    await expect(heading(page)).toHaveText('APEX Logistics');
    await page.getByRole('tab', { name: /Branches/ }).click();
    const branchRows = page.locator('app-data-table').locator(rows(page));
    await expect(branchRows.first()).toBeVisible();
    const before = await branchRows.count();

    await openDialogBy(page, page.getByRole('button', { name: 'Add branch' }));
    // The company is fixed to the one whose page is open.
    await expect(dialog(page)).toContainText('New branch for APEX Logistics');
    await dialog(page).getByLabel('Branch code').fill(BRANCH.code);
    await dialog(page).getByLabel('Branch name').fill(BRANCH.name);
    await dialog(page).getByLabel('City').fill('Bago');
    await dialog(page).getByRole('radio', { name: 'Warehouse' }).click();
    await dialog(page).getByLabel('Opened date').fill('2024-02-01');
    await dialog(page).getByRole('button', { name: 'Create branch' }).click();
    await expect(page.getByText(`Branch "${BRANCH.name}" was added.`)).toBeVisible();
    await expect(branchRows).toHaveCount(before + 1);
    await expect(branchRows.filter({ hasText: BRANCH.name })).toContainText('New');

    // Editing a company is a page of its own, with a save bar at the bottom.
    await page.getByRole('link', { name: 'Edit company' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+\/edit$/);
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
  });

  await test.step('She filters departments by company; a new department offers only that company’s branches', async () => {
    await openMenu(page, 'Organization', 'Departments');
    await loaded(page);
    await expect(rows(page).first()).toBeVisible();
    await openFilters(page);
    await choose(page, page.getByRole('dialog', { name: 'Filters' }), 'Company', 'APEX Logistics');
    await closeFilters(page);
    // APEX Logistics has two departments (Warehouse Operations, Fleet & Logistics).
    await expect(rows(page)).toHaveCount(2);
    await expect(
      rows(page).filter({ hasNotText: /Warehouse Operations|Fleet & Logistics/ }),
    ).toHaveCount(0);

    await page.getByRole('button', { name: 'Add department' }).click();
    await expect(page).toHaveURL(/\/organization\/departments\/new$/);
    await choose(page, page, 'Company', /APEX Technologies/);
    const branch = page.getByRole('combobox', { name: 'Branch', exact: true });
    await branch.click();
    await expect(page.getByRole('option')).toHaveText([
      /Mandalay Branch/,
      /Nay Pyi Taw Office/,
      /Singapore Regional Office/,
      /Yangon Head Office/,
    ]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
    const discard = alertDialog(page);
    if (await discard.isVisible()) {
      await discard.getByRole('button', { name: 'Discard changes' }).click();
    }
    await expect(page).toHaveURL(/\/organization\/departments$/);
  });

  await test.step('She looks at the job grades and the positions, each with its grade', async () => {
    await openMenu(page, 'Organization', 'Job Grades');
    await loaded(page);
    await expect(rows(page)).toHaveCount(9);
    await expect(rows(page).first()).toContainText('G1');
    await openMenu(page, 'Organization', 'Positions');
    await loaded(page);
    await expect(page.getByRole('columnheader', { name: 'Grade' })).toBeVisible();
    await expect(rows(page).first()).toBeVisible();
    // Every position on the page names its grade (G1–G9).
    await expect(rows(page).filter({ hasNotText: /\bG[1-9]\b/ })).toHaveCount(0);
  });

  await test.step('She reads the reporting structure by employee, department and position, and saves it as an image', async () => {
    await openMenu(page, 'Organization', 'Reporting Structure');
    await loaded(page);
    const chart = page.getByRole('region', { name: /^Organization chart/ });
    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(chart.getByText('Thura Aung').first()).toBeVisible();

    await choose(page, page, 'Show the structure', 'By department');
    await expect(
      page.getByRole('region', { name: 'Organization chart, department' }),
    ).toBeVisible();
    await choose(page, page, 'Show the structure', 'By position');
    await expect(page.getByRole('region', { name: 'Organization chart, position' })).toBeVisible();

    const layout = page.getByRole('radiogroup', { name: 'Layout' });
    await layout.getByRole('radio', { name: 'List' }).click();
    await expect(layout.getByRole('radio', { name: 'List' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await layout.getByRole('radio', { name: 'Chart' }).click();

    const downloading = page.waitForEvent('download', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Export image' }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(
      /^reporting-structure-position-\d{4}-\d{2}-\d{2}\.png$/,
    );
    await expect(page.getByText('The chart image is saved.')).toBeVisible();
  });

  await test.step('She adds Nilar Htay as HR Executive; grade G2 fills in and the history says she joined', async () => {
    await openMenu(page, 'Employees', 'Add Employee');
    await expect(heading(page)).toHaveText('Add employee');
    // The next free code is filled in.
    const code = page.getByLabel('Employee code');
    await expect(code).toHaveValue(/^EMP\d{3,}$/);
    employeeCode = await code.inputValue();

    const personal = section(page, 'personal');
    await personal.getByLabel('Full name').fill(`${NILAR.first} ${NILAR.last}`);
    await personal.getByRole('radio', { name: 'Female' }).click();
    await personal.getByLabel('Date of birth').fill('1996-04-12');
    await choose(page, personal, 'Marital status', 'Single');
    await personal.getByLabel(/National ID/).fill('12/KaMaYa(N)123456');

    // Contact, address and emergency contact are required too (fictional values).
    const contact = section(page, 'contact');
    await contact.getByLabel('Work email').fill(NILAR.email);
    await contact.getByLabel('Mobile phone').fill('+95 9 123 456 789');
    const address = section(page, 'address');
    await address.getByLabel('Address line 1').fill('No. 5, Sample Road');
    await address.getByLabel('City').fill('Yangon');
    const emergency = section(page, 'emergency');
    await emergency.getByLabel('Full name').fill('Htay Win');
    await choose(page, emergency, 'Relationship', 'Father');
    await emergency.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 987 654 321');

    const organization = section(page, 'organization');
    await choose(page, organization, 'Company', 'APEX Technologies');
    await choose(page, organization, 'Branch', 'Yangon Head Office');
    await choose(page, organization, 'Department', 'Human Resources');
    await choose(page, organization, 'Position', 'HR Executive');
    await expect(organization.getByRole('combobox', { name: 'Job grade' })).toContainText('G2');

    // Paid by bank transfer to start with (fictional account).
    const bank = section(page, 'bank');
    await bank.getByLabel('Bank name').fill('Sample Bank');
    await bank.getByLabel('Account holder name').fill('NILAR HTAY');
    await bank.getByLabel('Account number').fill('123456789012');

    await page.getByRole('button', { name: 'Create employee' }).click();
    await expect(page.getByText(`Employee "${NILAR.name}" created successfully.`)).toBeVisible();
    await expect(page).toHaveURL(/\/employees\/\d+$/);
    await expect(heading(page)).toHaveText(NILAR.name);
    await expect(page.getByText('HR Executive · Human Resources')).toBeVisible();
    await profileTab(page, 'History');
    await expect(page.getByText('Joined as HR Executive')).toBeVisible();
  });

  await test.step('She looks through Nilar’s profile tabs', async () => {
    for (const tab of ['Overview', 'Employment', 'Background', 'Documents', 'Leave', 'Salary']) {
      await profileTab(page, tab);
    }
  });

  await test.step('She uploads Nilar’s contract on Employee Documents', async () => {
    await openMenu(page, 'Employees', 'Employee Documents');
    await loaded(page);
    await openDialogBy(page, page.getByRole('button', { name: 'Add document' }));
    await choose(page, dialog(page), 'Employee', `${NILAR.name} (${employeeCode})`);
    await choose(page, dialog(page), 'Document type', 'Employment Contract');
    await dialog(page).getByLabel('Title').fill(DOCUMENT);
    await dialog(page)
      .locator('input[type=file]')
      .setInputFiles({
        name: 'nilar-contract.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 sample'),
      });
    await dialog(page).getByRole('button', { name: 'Create document' }).click();
    await expect(page.getByText(`Document "${DOCUMENT}" created successfully.`)).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by title/ }).fill(DOCUMENT);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText(`${NILAR.name} (${employeeCode})`);
  });

  await test.step('She switches Nilar’s salary payment to Cash; the account stays on file', async () => {
    await openProfile(page, employeeCode, NILAR.name);
    await editProfile(page, NILAR.first);
    const bank = section(page, 'bank');
    await bank.scrollIntoViewIfNeeded();
    await bank.getByRole('radio', { name: 'Cash' }).click();
    await expect(bank).toContainText('Salary is paid in cash; payslips show no bank account.');
    await expect(bank).toContainText('The account stays on file');
    await saveProfile(page, NILAR.name);
    await profileTab(page, 'Overview');
    await expect(page.getByRole('tabpanel')).toContainText(/Payment method\s*Cash/);
  });

  await test.step('She adds Nilar’s family member, work experience and qualification; the Background tab shows them', async () => {
    await editProfile(page, NILAR.first);

    await section(page, 'family').getByRole('button', { name: 'Add family member' }).click();
    const member = page.getByRole('group', { name: 'Family member 1', exact: true });
    await expect(member.getByLabel('Name')).toBeFocused();
    await member.getByLabel('Name').fill('Aye Aye Htay');
    await choose(page, member, 'Relationship', 'Mother');

    await section(page, 'work-experience')
      .getByRole('button', { name: 'Add work experience' })
      .click();
    const job = page.getByRole('group', { name: 'Work experience 1', exact: true });
    await job.getByLabel('Company').fill('Example Trading Co.');
    await job.getByLabel('Job title').fill('HR Assistant');
    await job.getByLabel('Start date').fill('2019-01-07');
    await job.getByLabel('End date').fill('2024-12-31');

    await section(page, 'qualifications')
      .getByRole('button', { name: 'Add qualification' })
      .click();
    const qualification = page.getByRole('group', { name: 'Qualification 1', exact: true });
    await choose(page, qualification, 'Type', 'Degree');
    await qualification.getByLabel('Qualification name').fill('B.A. Psychology (sample)');
    await qualification.getByLabel('Institution').fill('Sample State University');
    await qualification.getByLabel('Year completed').fill('2018');

    await saveProfile(page, NILAR.name);
    await profileTab(page, 'Background');
    await expect(page.getByRole('table', { name: 'Family members' })).toContainText('Aye Aye Htay');
    await expect(page.getByRole('table', { name: 'Work experience' })).toContainText(
      'Example Trading Co.',
    );
    await expect(page.getByRole('table', { name: 'Qualifications' })).toContainText(
      'B.A. Psychology (sample)',
    );
  });

  await test.step('She gives Nilar a profile photo; the profile shows it', async () => {
    await editProfile(page, NILAR.first);
    const photo = section(page, 'photo');
    await photo.scrollIntoViewIfNeeded();
    const choosing = page.waitForEvent('filechooser', { timeout: 15_000 });
    await photo.getByRole('button', { name: 'Choose a profile photo' }).click();
    await (
      await choosing
    ).setFiles({ name: 'nilar.png', mimeType: 'image/png', buffer: PHOTO_PNG });
    await expect(photo.getByRole('button', { name: 'Change' })).toBeVisible();
    await saveProfile(page, NILAR.name);
    await expect(
      page.getByRole('region', { name: 'Employee summary' }).getByRole('img', { name: NILAR.name }),
    ).toHaveJSProperty('tagName', 'IMG');
  });

  await test.step('This year’s annual leave is refused (under three months of service); a 2027 day fits her 2027 balance', async () => {
    const thisYearDay = await nextWorkingDayThisYear(page);
    await openMenu(page, 'Leave Management', 'Leave Applications');
    await loaded(page);
    await openDialogBy(page, page.getByRole('button', { name: 'Apply for leave' }));
    await choose(page, dialog(page), 'Employee', `${NILAR.name} (${employeeCode})`);
    await dialog(page).getByLabel('Reason').fill(LEAVE_REASON);
    const annual = dialog(page).getByRole('radio', { name: /^Annual leave/i });

    if (thisYearDay) {
      await dialog(page).getByLabel('First day').fill(thisYearDay);
      await dialog(page).getByLabel('Last day').fill(thisYearDay);
      // A hire with less than three months has no annual leave this year: the type is not
      // available, or it has no day left and the request is refused before it is sent.
      await expect(annual).toBeVisible();
      if (await annual.isEnabled()) {
        await annual.click();
        await dialog(page).getByRole('button', { name: 'Submit request' }).click();
        await expect(dialog(page).getByText(/Only 0 days? of Annual leave left/i)).toBeVisible();
      } else {
        await expect(annual).toBeDisabled();
      }
    }

    await dialog(page).getByLabel('First day').fill('2027-03-01');
    await dialog(page).getByLabel('Last day').fill('2027-03-01');
    await expect(annual).toBeEnabled();
    await annual.click();
    await expect(dialog(page).locator('.summary strong')).toHaveText('1');
    await expect(dialog(page).getByText(/Only .* left\. Shorten the dates/)).toHaveCount(0);
    // Submitted leave can never be deleted (and would keep the hire): it is saved as a draft.
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    const saved = page.getByText(/LV-\d{4}-\d{4} saved as a draft\./);
    await expect(saved).toBeVisible();
    const applicationNo = /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];

    // The list opens on today's leave for approvers: All dates shows the 2027 request.
    const leaveDates = page.getByRole('combobox', { name: 'Leave dates' });
    if ((await leaveDates.innerText()).trim() !== 'All dates') {
      await choose(page, page, 'Leave dates', 'All dates');
    }
    await page.getByRole('searchbox', { name: /Search by name/ }).fill(applicationNo);
    const row = page.locator('tr.app-row');
    await expect(row).toHaveCount(1);
    await expect(row.first()).toContainText('Draft');
    await row.first().click();
    await expect(dialog(page)).toContainText(applicationNo);
    await dialogFocused(page);
    await dialog(page).getByRole('button', { name: 'Delete draft' }).click();
    await alertDialog(page)
      .getByRole('button', { name: /Delete/ })
      .click();
    await expect(page.getByText(new RegExp(`${applicationNo}.*deleted`))).toBeVisible();
    await expect(page.locator('tr.app-row')).toHaveCount(0);
  });

  await test.step('She promotes Nilar to Payroll Officer (G3); the history shows a Promotion', async () => {
    await openProfile(page, employeeCode, NILAR.name);
    await editProfile(page, NILAR.first);
    const organization = section(page, 'organization');
    await choose(page, organization, 'Position', 'Payroll Officer');
    await expect(organization.getByRole('combobox', { name: 'Job grade' })).toContainText('G3');
    await saveProfile(page, NILAR.name);
    await profileTab(page, 'History');
    await expect(page.getByRole('tabpanel')).toContainText('Promotion');
    await expect(page.getByRole('tabpanel')).toContainText(/Promoted: .* → Payroll Officer/);
  });

  await test.step('She opens Thura Aung’s employment certificate, filled in from his record', async () => {
    await openProfile(page, 'EMP001', 'Thura Aung');
    await page.getByRole('link', { name: 'Letters and certificates for Thura Aung' }).click();
    await choose(page, page, 'Letter', 'Employment certificate');
    const preview = page.getByRole('article', { name: 'Letter preview' });
    await expect(preview).toContainText('Certificate of employment');
    await expect(preview).toContainText('Thura Aung');
  });

  await test.step('She opens the do-not-rehire prompt for former employee Tun Tun Naing, cancels it, and looks at the list', async () => {
    await openProfile(page, 'EMP044', 'Tun Tun Naing');
    const block = page.getByRole('region', { name: 'Do-not-rehire list' });
    const status = block.getByText(/Not on the do-not-rehire list|On the do-not-rehire list since/);
    await expect(status).toBeVisible();
    // His sample entry may still be in force (then it is only shown) or lifted.
    if (/Not on the do-not-rehire list/.test(await status.innerText())) {
      await block
        .getByRole('button', { name: 'Add Tun Tun Naing to the do-not-rehire list' })
        .click();
      const prompt = alertDialog(page);
      await expect(prompt).toContainText('Add to do-not-rehire list?');
      await prompt.getByLabel('Reason').fill('Left without notice during a project (sample).');
      // Entries can only be lifted, never deleted: nobody is added by this flow.
      await prompt.getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toHaveCount(0);
      await expect(block).toContainText('Not on the do-not-rehire list.');
    }

    await openMenu(page, 'Employees', 'Do-not-rehire list');
    await loaded(page);
    await expect(rows(page).filter({ hasText: 'Tun Tun Naing' }).first()).toBeVisible();
  });

  await test.step('Clean-up: the document, employee, branch and company are removed', async () => {
    // The clean-up finds this run's records by their marks...
    expect((await hires(page)).map((e) => e.employeeCode)).toEqual([employeeCode]);
    expect((await documents(page)).map((d) => d.title)).toEqual([DOCUMENT]);
    expect((await branches(page)).map((b) => b.code)).toEqual([BRANCH.code]);
    expect((await companies(page)).map((c) => c.code)).toEqual([COMPANY.code]);
    // ...and removes them.
    await cleanUp(page);
    expect(await hires(page)).toHaveLength(0);
    expect(await documents(page)).toHaveLength(0);
    expect(await branches(page)).toHaveLength(0);
    expect(await companies(page)).toHaveLength(0);
    expect((await call<Coded[]>(page, 'GET', '/api/companies')).json).toHaveLength(companiesBefore);
  });
});
