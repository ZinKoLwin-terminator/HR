import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  flow,
  listLoaded,
  loaded,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Organization flows on the real system (UI → API → local database), signed in as an HR
 * Administrator. Every test builds its own companies, branches, departments, sections, grades and
 * positions with codes that carry a short form of the run id, and removes them again: the seeded
 * structure (AHT, AHL, AHV and everything under them) is only read, never changed. A safety net
 * after the suite removes whatever a failed test left behind.
 *
 * Records are added and edited on their own pages (`/organization/<records>/new` and
 * `/organization/<records>/<id>/edit`), not in dialogs; a saved record opens its detail page. The
 * lists keep their row menus (Edit, Deactivate, Delete).
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 2 where one exists. The business flows
 * are explained in docs/MODULE-HAPPY-PATHS.md section 2 and docs/MODULE-FORM-LOGIC.md section 2.
 */

/** Codes are short (a grade code has at most 6 characters): the last 5 characters of the run id. */
const TAG = RUN_ID.slice(-5);
/** The list search boxes: "Search by code, name or city", "Search code or name", ... */
const SEARCH = /^Search (by )?code/;

const SCREENS = {
  companies: '/organization/companies',
  branches: '/organization/branches',
  departments: '/organization/departments',
  sections: '/organization/sections',
  grades: '/organization/job-grades',
  positions: '/organization/positions',
} as const;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

// ---- Helpers for this module --------------------------------------------------------------

/** The add or edit form page of an organization record. */
const form = (page: Page) => page.locator('form.edit');
const field = (page: Page, label: string | RegExp) => form(page).getByLabel(label);
const toast = (page: Page, text: string | RegExp) => page.getByText(text).first();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const saveBar = (page: Page) => page.getByRole('region', { name: 'Save' });

/**
 * Searches the list and waits until exactly one row is left AND it is the record asked for. (The
 * shared findRow also accepts the single row that a previous search left on screen.)
 */
async function findOne(page: Page, text: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: SEARCH }).fill(text);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(text);
  return rows(page).first();
}

/** Opens a list and waits until it has loaded from the API. */
async function openList(page: Page, screen: string) {
  await page.goto(screen);
  await listLoaded(page);
}

/** Opens the add page from the list's button and waits until its form is ready. */
async function openAddPage(page: Page, screen: string, button: string) {
  await openList(page, screen);
  await page.getByRole('button', { name: button }).click();
  await expect(page).toHaveURL(new RegExp(`${screen}/new$`));
  await expect(saveBar(page)).toBeVisible({ timeout: 15_000 });
}

/** Opens the edit page of a list row through its row menu. */
async function openEditPage(page: Page, code: string) {
  await rowMenu(await findOne(page, code), 'Edit');
  await expect(page).toHaveURL(/\/\d+\/edit$/);
  await expect(saveBar(page)).toBeVisible({ timeout: 15_000 });
}

/** Picks an option of a select on the form page. */
async function choose(page: Page, name: string, option: string | RegExp) {
  await openSelect(form(page).getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

async function save(page: Page, button: string) {
  await saveBar(page).getByRole('button', { name: button }).click();
}

/** Saves the form page and waits for the success message and the record's detail page. */
async function saveAndExpect(page: Page, button: string, message: string | RegExp) {
  await save(page, button);
  await expect(toast(page, message)).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/organization\/[a-z-]+\/\d+$/);
}

/** Leaves a changed form page with Cancel and discards the changes when asked. */
async function discard(page: Page) {
  await saveBar(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(alertDialog(page)).toContainText('Discard unsaved changes?');
  await alertDialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(page).not.toHaveURL(/\/(new|edit)$/);
}

/** The options a select on the form page offers, closing it again with Escape. */
async function optionsOf(page: Page, combobox: Locator): Promise<string[]> {
  await openSelect(combobox);
  const options = page.getByRole('option');
  await expect(options.first()).toBeVisible();
  const texts = (await options.allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  return texts;
}

/** Deletes a row after the confirmation and waits until the list no longer shows it. */
async function deleteRow(page: Page, code: string, deletedMessage: string | RegExp) {
  const row = await findOne(page, code);
  await rowMenu(row, 'Delete');
  await expect(alertDialog(page)).toContainText('will be permanently removed');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(toast(page, deletedMessage)).toBeVisible({ timeout: 15_000 });
  await expect(rows(page).filter({ hasText: code })).toHaveCount(0);
}

/** Tries to delete a record that is still in use: the server refuses and the row stays. */
async function expectDeleteRefused(page: Page, code: string, usage: RegExp) {
  const row = await findOne(page, code);
  await rowMenu(row, 'Delete');
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
  const refusal = toast(page, /cannot be deleted because it is used by/);
  await expect(refusal).toBeVisible({ timeout: 15_000 });
  await expect(refusal).toContainText(usage);
  await expect(refusal).toContainText('Deactivate it instead');
  await expect(rows(page).filter({ hasText: code })).toHaveCount(1);
}

interface CompanyData {
  code: string;
  name: string;
}

async function fillCompany(page: Page, c: CompanyData) {
  await field(page, 'Company code').fill(c.code);
  await field(page, 'Company name').fill(c.name);
  await field(page, 'Legal name').fill(`${c.name} Co., Ltd.`);
  await field(page, 'Industry').fill('Software Testing');
  await field(page, 'Founded date').fill('2020-05-01');
  await field(page, 'Email').fill('hello@testco.example');
  await field(page, 'Phone').fill('+95 1 555 0999');
  await field(page, 'City').fill('Yangon');
}

async function createCompany(page: Page, c: CompanyData) {
  await openAddPage(page, SCREENS.companies, 'Add company');
  await fillCompany(page, c);
  await saveAndExpect(page, 'Create company', `Company "${c.name}" created successfully.`);
}

/** Fills the add-branch page; the company list may name each company with its code. */
async function fillBranch(page: Page, code: string, name: string, company: string) {
  await choose(page, 'Company', new RegExp(escape(company)));
  await field(page, 'Branch code').fill(code);
  await field(page, 'Branch name').fill(name);
  await field(page, 'City').fill('Yangon');
  await field(page, 'Opened date').fill('2024-01-15');
}

async function createBranch(page: Page, code: string, name: string, company: string) {
  await openAddPage(page, SCREENS.branches, 'Add branch');
  await fillBranch(page, code, name, company);
  await saveAndExpect(page, 'Create branch', `Branch "${name}" created successfully.`);
}

interface OrgRow {
  id: number;
  code: string;
  rowVersion: string;
}

/**
 * Safety net after a failed test: removes, through the API, every organization record whose code
 * carries this run's tag, children first (positions twice, for a position another one reports
 * to). Only records of this run are touched. Returns what could not be removed.
 */
async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const left: string[] = [];
  const order = ['positions', 'positions', 'sections', 'job-grades', 'departments', 'branches'];
  for (const [index, resource] of [...order, 'companies'].entries()) {
    const found = await api.get(`/api/${resource}/query`, {
      params: { search: TAG, pageIndex: 0, pageSize: 50 },
    });
    const items = ((await found.json()) as { items: OrgRow[] }).items.filter((i) =>
      i.code.includes(TAG),
    );
    for (const item of items) {
      const deleted = await api.delete(`/api/${resource}/${item.id}`, {
        data: { rowVersion: item.rowVersion },
        headers,
      });
      if (!deleted.ok() && index > 0) left.push(`${resource} ${item.code}`);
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
  if (left.length) console.warn(`Organization records of ${RUN_ID} left behind:`, left);
});

// ---- Tests --------------------------------------------------------------------------------

test(
  'ORG-RS-01: a company is validated, created, edited, deactivated and deleted',
  flow(
    'ORG-RS-01',
    'HR registers a new legal entity of the group. The form insists on a proper code (upper-case ' +
      'letters, numbers and dashes) and the server refuses a code or a name that another company ' +
      'already uses. After saving, HR may correct the details but never the code, because other ' +
      'records and reports refer to it. A company that is wound down is first deactivated: it then ' +
      'accepts no new branches. A company that nothing uses any more can be deleted, but only ' +
      'after HR confirms, because deleting is permanent.',
  ),
  async ({ page }) => {
    // ORG-E02, ORG-E03, ORG-E09, ORG-E04, ORG-E05, ORG-E06
    leftovers = true;
    const company = { code: `CA-${TAG}`, name: `Test Co ${RUN_ID} A` };

    await step('HR opens the add-company page and tries to save it empty', async () => {
      await openAddPage(page, SCREENS.companies, 'Add company');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('New company');
      await save(page, 'Create company');
      await expect(form(page).getByText('Company code is required.')).toBeVisible();
      await expect(saveBar(page)).toContainText(/\d+ fields need your attention/);
    });

    await step('A code with spaces and small letters is refused by the form', async () => {
      await field(page, 'Company code').fill('bad code');
      await field(page, 'Company name').click();
      await expect(
        form(page).getByText('Use upper-case letters, numbers and dashes only.'),
      ).toBeVisible();
    });

    await step(
      'HR reuses the code AHT of APEX Technologies, which the server refuses',
      async () => {
        await fillCompany(page, { ...company, code: 'AHT' });
        await save(page, 'Create company');
        await expect(
          form(page).getByText('Company code "AHT" already exists.').first(),
        ).toBeVisible({ timeout: 15_000 });
      },
    );

    await step(
      'HR reuses the name "APEX Technologies", which the server also refuses',
      async () => {
        await field(page, 'Company code').fill(company.code);
        await field(page, 'Company name').fill('APEX Technologies');
        await save(page, 'Create company');
        await expect(
          form(page).getByText('Company name "APEX Technologies" already exists.').first(),
        ).toBeVisible({ timeout: 15_000 });
      },
    );

    await step('HR gives the company its own code and name and saves it', async () => {
      await field(page, 'Company name').fill(company.name);
      await saveAndExpect(
        page,
        'Create company',
        `Company "${company.name}" created successfully.`,
      );
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(company.name);
      await openList(page, SCREENS.companies);
      const row = await findOne(page, company.code);
      await expect(row).toContainText(company.name);
      await expect(row).toContainText('Active');
    });

    await step('HR corrects the industry; the code can no longer be changed', async () => {
      await openEditPage(page, company.code);
      await expect(field(page, 'Company code')).toBeDisabled();
      await field(page, 'Industry').fill('E-commerce');
      await saveAndExpect(page, 'Save changes', `Company "${company.name}" updated successfully.`);
      await openList(page, SCREENS.companies);
      await expect(await findOne(page, company.code)).toContainText('E-commerce');
    });

    await step('HR deactivates the company', async () => {
      await rowMenu(await findOne(page, company.code), 'Deactivate');
      await expect(toast(page, `Company "${company.name}" deactivated.`)).toBeVisible();
      await expect(await findOne(page, company.code)).toContainText('Inactive');
    });

    await step('The inactive company accepts no new branch', async () => {
      await openAddPage(page, SCREENS.branches, 'Add branch');
      await fillBranch(page, `BA-${TAG}`, `Test Branch ${RUN_ID} A`, company.name);
      await save(page, 'Create branch');
      await expect(
        form(page)
          .getByText(`Company "${company.name}" is inactive and cannot receive new branches.`)
          .first(),
      ).toBeVisible({ timeout: 15_000 });
      await discard(page);
    });

    await step('HR deletes the company: Cancel keeps it, confirming removes it', async () => {
      await openList(page, SCREENS.companies);
      await rowMenu(await findOne(page, company.code), 'Delete');
      await expect(alertDialog(page)).toContainText(
        `"${company.name}" will be permanently removed`,
      );
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(rows(page).filter({ hasText: company.code })).toHaveCount(1);
      await deleteRow(page, company.code, `Company "${company.name}" deleted.`);
    });
    leftovers = false;
  },
);

test(
  'ORG-RS-02: HR builds a structure, records in use cannot be deleted, then it is taken down',
  flow(
    'ORG-RS-02',
    'HR sets up a new part of the organization from the top down: a company, a branch in it, a ' +
      'department in the branch, a section in the department, a job grade and two positions, the ' +
      'second reporting to the first. The department form offers only the branches of the chosen ' +
      'company, so a department can never sit in another company’s branch. Reporting lines may ' +
      'not go round in a circle. While a record is still used by another one (a company by its ' +
      'branch, a grade by its positions, a position by the position reporting to it) it cannot be ' +
      'deleted, and the message suggests deactivating instead. Taken down from the bottom up, ' +
      'every record can be deleted.',
  ),
  async ({ page }) => {
    // ORG-E10 (own data), ORG-E07 and X-05 (own data), ORG-E19 (as a loop); docs/MODULE-FORM-LOGIC.md § 2
    test.setTimeout(240_000);
    leftovers = true;
    const company = { code: `CB-${TAG}`, name: `Test Co ${RUN_ID} B` };
    const branch = { code: `BB-${TAG}`, name: `Test Branch ${RUN_ID} B` };
    const department = { code: `DB-${TAG}`, name: `Test Dept ${RUN_ID} B` };
    const section = { code: `SB-${TAG}`, name: `Test Section ${RUN_ID} B` };
    const grade = { code: `G${TAG}`, name: `Test Grade ${RUN_ID}` };
    const lead = { code: `PA-${TAG}`, title: `Test Team Lead ${RUN_ID}` };
    const member = { code: `PB-${TAG}`, title: `Test Team Member ${RUN_ID}` };
    const gradeLabel = `${grade.code} · ${grade.name}`;

    await step('HR registers a new company for the structure', async () => {
      await createCompany(page, company);
    });

    await step('HR opens a branch of the new company', async () => {
      await createBranch(page, branch.code, branch.name, company.name);
      await openList(page, SCREENS.branches);
      await expect(await findOne(page, branch.code)).toContainText(company.name);
    });

    await step('HR adds a department; only the new company’s branch is offered', async () => {
      await openAddPage(page, SCREENS.departments, 'Add department');
      await choose(page, 'Company', company.name);
      const branchSelect = form(page).getByRole('combobox', { name: 'Branch' });
      expect(await optionsOf(page, branchSelect)).toEqual([branch.name]);
      await choose(page, 'Branch', branch.name);
      await field(page, 'Department code').fill(department.code);
      await field(page, 'Department name').fill(department.name);
      await saveAndExpect(
        page,
        'Create department',
        `Department "${department.name}" created successfully.`,
      );
    });

    await step('HR adds a section (a team) to the department', async () => {
      await openAddPage(page, SCREENS.sections, 'Add section');
      await choose(page, 'Department', department.name);
      await field(page, 'Section code').fill(section.code);
      await field(page, 'Section name').fill(section.name);
      await saveAndExpect(
        page,
        'Create section',
        `Section "${section.name}" created successfully.`,
      );
    });

    await step('HR creates a job grade with its salary band', async () => {
      await openAddPage(page, SCREENS.grades, 'Add job grade');
      await field(page, 'Grade code').fill(grade.code);
      await field(page, 'Grade name').fill(grade.name);
      await field(page, 'Level').fill('3');
      await field(page, /Minimum monthly salary/).fill('900000');
      await field(page, /Maximum monthly salary/).fill('1500000');
      await saveAndExpect(
        page,
        'Create job grade',
        `Job grade "${grade.name}" created successfully.`,
      );
    });

    await step('HR creates the team lead position in the new section and grade', async () => {
      await openAddPage(page, SCREENS.positions, 'Add position');
      await choose(page, 'Department', department.name);
      await choose(page, 'Section', section.name);
      await field(page, 'Position code').fill(lead.code);
      await field(page, 'Position title').fill(lead.title);
      await choose(page, 'Job grade', gradeLabel);
      await saveAndExpect(
        page,
        'Create position',
        `Position "${lead.title}" created successfully.`,
      );
    });

    await step('HR creates a team member position that reports to the team lead', async () => {
      await openAddPage(page, SCREENS.positions, 'Add position');
      await choose(page, 'Department', department.name);
      await field(page, 'Position code').fill(member.code);
      await field(page, 'Position title').fill(member.title);
      await choose(page, 'Job grade', gradeLabel);
      await field(page, 'Approved headcount').fill('3');
      await choose(page, 'Reports to', `${lead.title} (${department.name})`);
      await saveAndExpect(
        page,
        'Create position',
        `Position "${member.title}" created successfully.`,
      );
      await openList(page, SCREENS.positions);
      const row = await findOne(page, member.code);
      await expect(row).toContainText(department.name);
      await expect(row).toContainText(gradeLabel);
    });

    await step('A reporting line cannot go round in a circle', async () => {
      await openList(page, SCREENS.positions);
      await openEditPage(page, lead.code);
      const reportsTo = form(page).getByRole('combobox', { name: 'Reports to' });
      const choices = await optionsOf(page, reportsTo);
      expect(choices, 'a position is never offered as its own manager').not.toContain(
        `${lead.title} (${department.name})`,
      );
      await choose(page, 'Reports to', `${member.title} (${department.name})`);
      await save(page, 'Save changes');
      await expect(
        form(page)
          .getByText(
            `Position "${lead.title}" cannot report to "${member.title}" because that would create a reporting loop.`,
          )
          .first(),
      ).toBeVisible({ timeout: 15_000 });
      await discard(page);
    });

    await step('Records still in use cannot be deleted', async () => {
      await step('the team lead position, while the member reports to it', async () => {
        await openList(page, SCREENS.positions);
        await expectDeleteRefused(page, lead.code, /position\(s\) reporting to it/);
      });
      await step('the job grade, while positions use it', async () => {
        await openList(page, SCREENS.grades);
        await expectDeleteRefused(page, grade.code, /position\(s\)/);
      });
      await step('the department, while it has a section and positions', async () => {
        await openList(page, SCREENS.departments);
        await expectDeleteRefused(page, department.code, /section\(s\)/);
      });
      await step('the company, while it has a branch and a department', async () => {
        await openList(page, SCREENS.companies);
        await expectDeleteRefused(page, company.code, /branch\(es\)/);
      });
    });

    await step('HR takes the structure down from the bottom up', async () => {
      await openList(page, SCREENS.positions);
      await deleteRow(page, member.code, `Position "${member.title}" deleted.`);
      await deleteRow(page, lead.code, `Position "${lead.title}" deleted.`);
      await openList(page, SCREENS.grades);
      await deleteRow(page, grade.code, `Job grade "${grade.code} ${grade.name}" deleted.`);
      await openList(page, SCREENS.sections);
      await deleteRow(page, section.code, `Section "${section.name}" deleted.`);
      await openList(page, SCREENS.departments);
      await deleteRow(page, department.code, `Department "${department.name}" deleted.`);
      await openList(page, SCREENS.branches);
      await deleteRow(page, branch.code, `Branch "${branch.name}" deleted.`);
      await openList(page, SCREENS.companies);
      await deleteRow(page, company.code, `Company "${company.name}" deleted.`);
    });
    leftovers = false;
  },
);

test(
  'ORG-RS-03: the department form offers only the branches of the chosen company',
  flow(
    'ORG-RS-03',
    'A department always belongs to a branch of its own company. When HR adds a department, the ' +
      'Branch list follows the Company choice: APEX Logistics shows only its two warehouses, and ' +
      'switching to APEX Technologies clears the branch and shows only that company’s offices. ' +
      'HR cancels, so nothing is saved.',
  ),
  async ({ page }) => {
    // ORG-E10, ORG-E11
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/') && r.method() !== 'GET')
        writes.push(`${r.method()} ${r.url()}`);
    });

    await step('HR opens the add-department form and picks APEX Logistics', async () => {
      await openAddPage(page, SCREENS.departments, 'Add department');
      await choose(page, 'Company', 'APEX Logistics');
    });

    const branchSelect = form(page).getByRole('combobox', { name: 'Branch' });

    await step('Only the APEX Logistics branches are offered', async () => {
      const choices = await optionsOf(page, branchSelect);
      expect(choices).toEqual(
        expect.arrayContaining(['Mandalay Distribution Center', 'Yangon Logistics Hub']),
      );
      expect(choices).not.toContain('Yangon Head Office');
      expect(choices).not.toContain('Mandalay Branch');
      await choose(page, 'Branch', 'Yangon Logistics Hub');
    });

    await step(
      'Switching to APEX Technologies clears the branch and offers its offices',
      async () => {
        await choose(page, 'Company', 'APEX Technologies');
        await expect(branchSelect).not.toContainText('Yangon Logistics Hub');
        const choices = await optionsOf(page, branchSelect);
        expect(choices).toEqual(
          expect.arrayContaining([
            'Mandalay Branch',
            'Nay Pyi Taw Office',
            'Singapore Regional Office',
            'Yangon Head Office',
          ]),
        );
        expect(choices).not.toContain('Yangon Logistics Hub');
        expect(choices).not.toContain('Mandalay Distribution Center');
      },
    );

    await step('HR cancels, discards the typing and nothing is saved', async () => {
      await discard(page);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

test(
  'ORG-RS-04: a job grade’s maximum salary may equal, but not be below, its minimum',
  flow(
    'ORG-RS-04',
    'Each job grade has a sample monthly salary band that payroll later checks salaries against. ' +
      'The band must make sense: the maximum can be equal to the minimum (a fixed-pay grade) but ' +
      'never below it. HR sees the mistake before saving, fixes it, and later deletes the unused ' +
      'grade.',
  ),
  async ({ page }) => {
    // ORG-E17, ORG-E18
    leftovers = true;
    const grade = { code: `F${TAG}`, name: `Fixed Pay ${RUN_ID}` };
    const max = field(page, /Maximum monthly salary/);
    const error = form(page).getByText('Maximum must be greater than or equal to minimum.');

    await step('HR enters a band whose maximum is one kyat below the minimum', async () => {
      await openAddPage(page, SCREENS.grades, 'Add job grade');
      await field(page, 'Grade code').fill(grade.code);
      await field(page, 'Grade name').fill(grade.name);
      await field(page, 'Level').fill('1');
      await field(page, /Minimum monthly salary/).fill('400000');
      await max.fill('399999');
      await field(page, 'Grade name').click();
      await expect(error).toBeVisible();
    });

    await step('The form refuses to save the impossible band', async () => {
      await save(page, 'Create job grade');
      await expect(page).toHaveURL(/\/job-grades\/new$/);
      await expect(error).toBeVisible();
    });

    await step('HR sets the maximum equal to the minimum and saves the grade', async () => {
      await max.fill('400000');
      await field(page, 'Grade name').click();
      await expect(error).toBeHidden();
      await saveAndExpect(
        page,
        'Create job grade',
        `Job grade "${grade.name}" created successfully.`,
      );
      await openList(page, SCREENS.grades);
      await expect(await findOne(page, grade.code)).toContainText('400,000');
    });

    await step('HR deletes the unused grade again', async () => {
      await deleteRow(page, grade.code, `Job grade "${grade.code} ${grade.name}" deleted.`);
    });
    leftovers = false;
  },
);

test(
  'ORG-RS-05: the org chart shows who reports to whom and finds a person',
  flow(
    'ORG-RS-05',
    'The reporting structure is drawn from each employee’s manager. HR opens the chart and ' +
      'searches for the CEO by name. Thura Aung is at the top and the directors, such as Su Myat ' +
      'Noe, report to him, so folding the chart leaves only the top of the tree on screen and ' +
      'unfolding it shows everyone again.',
  ),
  async ({ page }) => {
    // ORG-E21
    // APP BUG (real system only): the chart is flat. The screen builds the tree from
    // EmployeeDataService.getAll(), whose HTTP adapter (EmployeeHttpService.fromListItem) sets
    // managerId to null because GET /api/employees/query returns no manager; every employee
    // becomes a top-level node ("People managers 0", "Average span of control 0"), although
    // GET /api/employees/{id} has the manager (EMP005 Daniel Carter → managerId 3). Remove
    // test.fail() once the chart gets the managers.
    test.fail(true, 'Real-system org chart has no reporting lines (managerId missing)');
    const chart = page.getByRole('region', { name: 'Organization chart' });
    await step('HR opens the reporting structure', async () => {
      await page.goto('/organization/reporting-structure');
      await loaded(page);
      await expect(chart.getByText('Thura Aung')).toBeVisible({ timeout: 15_000 });
    });
    await step('HR searches for "Thura" and finds the CEO', async () => {
      const find = page.getByRole('searchbox', { name: 'Find a person' });
      await find.fill('Thura');
      await expect(chart.getByText('Thura Aung')).toBeVisible();
      await expect(chart.getByText('Zaw Lin Oo')).toBeHidden();
      await find.fill('');
    });
    await step('The CEO has people reporting to him', async () => {
      const card = page.locator('app-stat-card').filter({ hasText: 'People managers' });
      const managers = Number(/\d+/.exec(await card.innerText())?.[0]);
      expect(managers, 'people who have someone reporting to them').toBeGreaterThan(0);
    });
    await step('HR folds the chart: only the top of the tree stays visible', async () => {
      await page.getByRole('button', { name: 'Collapse all' }).click();
      await expect(chart.getByText('Thura Aung')).toBeVisible();
      await expect(chart.getByText('Su Myat Noe')).toBeHidden();
    });
    await step('HR unfolds the chart: the directors are visible again', async () => {
      await page.getByRole('button', { name: 'Expand all' }).click();
      await expect(chart.getByText('Su Myat Noe')).toBeVisible();
    });
  },
);
