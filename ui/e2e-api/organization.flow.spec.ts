import { readFileSync } from 'node:fs';
import { APIRequestContext, expect, Locator, Page, test } from '@playwright/test';
import { closeFilters, openFilters } from '../e2e/filters';
import {
  activeFilters,
  alertDialog,
  blockWebFonts,
  chooseFilter,
  flow,
  listLoaded,
  loaded,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
  summaryCount,
} from './helpers';
import { call } from './payroll-support';
import { hireFictional, postFictional, removeFictional } from './real-world-support';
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

/** The employee code of the fictional employee whose team is closed (ORG-RS-14). */
const CLOSING_CODE = `OT-${TAG}`;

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
  // ORG-RS-14's fictional employee first: a department in use cannot be deleted.
  const people = await api.get('/api/employees/query', {
    params: { search: CLOSING_CODE, pageIndex: 0, pageSize: 10 },
  });
  const staff = people.ok()
    ? (
        (await people.json()) as {
          items: { id: number; employeeCode: string; rowVersion: string }[];
        }
      ).items
    : [];
  for (const e of staff.filter((p) => p.employeeCode === CLOSING_CODE)) {
    const gone = await api.delete(`/api/employees/${e.id}`, {
      data: { rowVersion: e.rowVersion },
      headers,
    });
    if (!gone.ok()) left.push(`employee ${e.employeeCode}`);
  }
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

/** A number of the reporting structure's summary, read from its label ("People managers: 15"). */
async function summaryValue(page: Page, label: string): Promise<number> {
  const item = page
    .getByRole('list', { name: 'Structure summary' })
    .getByRole('listitem', { name: new RegExp(`^${escape(label)}: \\d`) });
  await expect(item).toHaveCount(1, { timeout: 15_000 });
  return Number(/:\s*([\d.]+)$/.exec((await item.getAttribute('aria-label')) ?? '')?.[1]);
}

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

    await step('A code with a space is refused by the form', async () => {
      await field(page, 'Company code').fill('bad code');
      await field(page, 'Company name').click();
      await expect(form(page).getByText('Use letters, numbers and dashes only.')).toBeVisible();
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
      'searches for an engineer by name: her line of managers up to the CEO stays on screen. Thura Aung is at the top and the directors, such as Su Myat ' +
      'Noe, report to him, so folding the chart leaves only the top of the tree on screen and ' +
      'unfolding it shows everyone again.',
  ),
  async ({ page }) => {
    // ORG-E21. The managers come from the employee list (GET /api/employees/query, managerId).
    const chart = page.getByRole('region', { name: 'Organization chart' });
    await step('HR opens the reporting structure', async () => {
      await page.goto('/organization/reporting-structure');
      await loaded(page);
      await expect(chart.getByText('Thura Aung')).toBeVisible({ timeout: 15_000 });
    });
    await step(
      'HR searches for Ingyin Thwe: her managers stay on screen, others are hidden',
      async () => {
        // A match keeps its own reports and its line of managers, so searching the CEO would keep everyone.
        const find = page.getByRole('searchbox', { name: 'Find a person' });
        await find.fill('Ingyin');
        await expect(chart.getByText('Ingyin Thwe')).toBeVisible();
        await expect(chart.getByText('Thura Aung')).toBeVisible();
        await expect(chart.getByText('Zaw Lin Oo')).toBeHidden();
        await find.fill('');
      },
    );
    await step('The CEO has people reporting to him', async () => {
      // The chart's summary is a list ("15 managers"), each item labelled "People managers: 15".
      const managers = await summaryValue(page, 'People managers');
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

// ---- Lists, details and seeded records in use ---------------------------------------------

/**
 * Shows one status of the list with the Status select of the Filter drawer (it replaced the All /
 * Active / Inactive tabs, whose counts moved to the summary beside the title). Its chip shows
 * under the title; "All" removes it.
 */
async function showStatus(page: Page, status: 'All' | 'Active' | 'Inactive') {
  await chooseFilter(page, 'Status', status);
  if (status === 'All') {
    await expect(page.getByRole('button', { name: 'Remove Status filter' })).toHaveCount(0);
  } else {
    await expect(activeFilters(page)).toContainText(new RegExp(`Status:\\s*${status}`));
  }
}

/** The pager's total ("Showing 1–10 of 12 companies"): the records the search and filters leave. */
const pagerTotal = (page: Page, plural: string) =>
  page
    .getByRole('navigation', { name: /^Pagination for/ })
    .getByText(new RegExp(`of\\s*\\d+\\s*${plural}`));
async function totalIn(page: Page, plural: string): Promise<number> {
  await expect(pagerTotal(page, plural)).toBeVisible({ timeout: 15_000 });
  const text = await pagerTotal(page, plural).innerText();
  return Number(new RegExp(`of\\s*(\\d+)\\s*${plural}`).exec(text)![1]);
}
/** Waits until the pager counts `count` records. */
const expectTotal = (page: Page, plural: string, count: number) =>
  expect(pagerTotal(page, plural)).toHaveText(new RegExp(`of\\s*${count}\\s*${plural}`), {
    timeout: 15_000,
  });
/** The codes in the Code column of the rows on screen. */
const codesOnScreen = async (page: Page) =>
  (await rows(page).locator('.code-tag').allInnerTexts()).map((c) => c.trim());

/** Records every call that would change data, so a test can prove that nothing was saved. */
function watchWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/') && r.method() !== 'GET') writes.push(`${r.method()} ${r.url()}`);
  });
  return writes;
}

test(
  'ORG-RS-06: the company list counts by status, searches on the server and opens a company',
  flow(
    'ORG-RS-06',
    'HR looks over the legal entities of the group. The summary beside the title counts the ' +
      'companies in the database (total, active, inactive), and the Status filter and the pager ' +
      'agree with it. The Inactive status lists only dormant companies such as APEX Ventures. A ' +
      'search narrows the list and the pager count, while the summary keeps counting the whole ' +
      'group. Opening APEX ' +
      'Logistics shows its registration details; HR starts an edit, changes their mind and ' +
      'discards it, so nothing is saved (ORG-E01, ORG-E22, ORG-E23, ORG-E08).',
  ),
  async ({ page }) => {
    // ORG-E01, ORG-E22, ORG-E23, ORG-E08. Read-only. The database may hold more companies than the
    // mock build, so the counts are compared with each other rather than with fixed numbers.
    const writes = watchWrites(page);
    let total = 0;
    let inactive = 0;

    await step('HR opens the companies; summary, Status filter and pager agree', async () => {
      await openList(page, SCREENS.companies);
      total = await summaryCount(page, 'Total companies', 'Companies summary');
      const active = await summaryCount(page, 'Active', 'Companies summary');
      inactive = await summaryCount(page, 'Inactive', 'Companies summary');
      expect(total, 'every company is either active or inactive').toBe(active + inactive);
      expect(await totalIn(page, 'companies'), 'the pager counts all').toBe(total);
      await expect(page.getByRole('button', { name: 'Page 1' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      // The Status filter leaves as many companies as the summary counts.
      await showStatus(page, 'Active');
      await expectTotal(page, 'companies', active);
      await showStatus(page, 'Inactive');
      await expectTotal(page, 'companies', inactive);
    });

    await step(
      'The Inactive status lists only dormant companies, APEX Ventures among them',
      async () => {
        await expect(rows(page).filter({ hasText: 'APEX Ventures' })).toHaveCount(1, {
          timeout: 15_000,
        });
        await expect(rows(page).filter({ hasNotText: 'Inactive' })).toHaveCount(0);
        await expect(rows(page)).toHaveCount(Math.min(inactive, 10));
      },
    );

    await step('A search for "logistics" narrows the list and the pager count', async () => {
      await showStatus(page, 'All');
      await page.getByRole('searchbox', { name: SEARCH }).fill('logistics');
      await expect(rows(page).filter({ hasText: 'APEX Logistics' })).toHaveCount(1, {
        timeout: 15_000,
      });
      await expect(rows(page).filter({ hasNotText: /logistics/i })).toHaveCount(0);
      const shown = await rows(page).count();
      await expectTotal(page, 'companies', shown);
      expect(
        await summaryCount(page, 'Total companies', 'Companies summary'),
        'the summary counts all',
      ).toBe(total);
      // No inactive company matches the search.
      await showStatus(page, 'Inactive');
      await expect(rows(page)).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByText('No company records found')).toBeVisible();
      await showStatus(page, 'All');
      await expect(rows(page)).toHaveCount(shown, { timeout: 15_000 });
    });

    await step('HR opens APEX Logistics and sees its registration details', async () => {
      await rows(page)
        .filter({ hasText: 'APEX Logistics' })
        .getByText('APEX Logistics', { exact: true })
        .first()
        .click();
      await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('APEX Logistics');
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(
        'APEX Logistics',
      );
      await expect(page.getByText('REG-2018-004410')).toBeVisible({ timeout: 15_000 });
    });

    await step('HR starts an edit, then discards it; nothing is saved', async () => {
      await page.getByRole('link', { name: 'Edit company' }).click();
      await expect(page).toHaveURL(/\/organization\/companies\/\d+\/edit$/);
      await expect(saveBar(page)).toBeVisible({ timeout: 15_000 });
      await field(page, 'Industry').fill('Changed by a test');
      await discard(page);
      await expect(page).toHaveURL(/\/organization\/companies\/\d+$/);
      await expect(page.getByText('Logistics & Supply Chain').first()).toBeVisible();
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

test(
  'ORG-RS-07: the department list pages, sorts by code and filters by company on the server',
  flow(
    'ORG-RS-07',
    'HR browses the departments of the whole group, more than fit on one page. The pager moves ' +
      'to the next page, sorting by code puts the codes in order and the reverse order on a ' +
      'second click, and filtering by APEX Logistics leaves only the departments in its two ' +
      'warehouses (Warehouse Operations and Fleet & Logistics). Nothing is changed (ORG-E12, ' +
      'ORG-E13).',
  ),
  async ({ page }) => {
    // ORG-E12, ORG-E13. Only the seeded codes (letters only) are compared for the order: codes
    // with dashes may sort differently in SQL Server and in JavaScript.
    const writes = watchWrites(page);
    const seeded = ['CS', 'ENG', 'EXEC', 'FIN', 'HR', 'IT', 'LOG', 'MKT', 'OPS', 'PRD', 'SAL'];
    const seededOnScreen = async () =>
      (await codesOnScreen(page)).filter((code) => seeded.includes(code));
    const inOrder = (codes: string[], descending: boolean) => {
      const sorted = [...codes].sort();
      if (descending) sorted.reverse();
      return codes.length > 1 && codes.join() === sorted.join();
    };
    const range = page.getByText(/Showing\s*\d+\s*–\s*\d+\s*of\s*\d+\s*departments/);

    await step('HR opens the departments: more than one page of them', async () => {
      await openList(page, SCREENS.departments);
      await expect(range).toBeVisible({ timeout: 15_000 });
      const [, end, total] = /–\s*(\d+)\s*of\s*(\d+)/.exec(await range.innerText()) ?? [];
      expect(Number(total), 'at least the 11 seeded departments').toBeGreaterThanOrEqual(11);
      expect(Number(end)).toBeLessThan(Number(total));
    });

    await step('HR moves to the next page and back', async () => {
      await page.getByRole('button', { name: 'Next page' }).click();
      await expect(range).toHaveText(/Showing\s*11\s*–/, { timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Page 2' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.getByRole('button', { name: 'Previous page' }).click();
      await expect(range).toHaveText(/Showing\s*1\s*–/, { timeout: 15_000 });
    });

    await step('Sorting by code puts the codes in order, a second click reverses it', async () => {
      const code = page.getByRole('columnheader', { name: 'Code' });
      await code.click();
      await expect
        .poll(async () => inOrder(await seededOnScreen(), false), { timeout: 15_000 })
        .toBe(true);
      expect((await seededOnScreen())[0], 'the first seeded code comes first').toBe('CS');
      await code.click();
      await expect
        .poll(async () => inOrder(await seededOnScreen(), true), { timeout: 15_000 })
        .toBe(true);
      expect((await seededOnScreen())[0], 'the last seeded code comes first').toBe('SAL');
    });

    await step(
      'HR filters by APEX Logistics: only its warehouse departments are left',
      async () => {
        await openFilters(page);
        await openSelect(
          page.getByRole('dialog', { name: 'Filters' }).getByRole('combobox', { name: 'Company' }),
        );
        await page.getByRole('option', { name: 'APEX Logistics', exact: true }).click();
        await expect(page.getByRole('listbox')).toHaveCount(0);
        await closeFilters(page);
        await expect(rows(page).filter({ hasText: 'Warehouse Operations' })).toHaveCount(1, {
          timeout: 15_000,
        });
        await expect(rows(page).filter({ hasText: 'Fleet & Logistics' })).toHaveCount(1);
        await expect(
          rows(page).filter({ hasNotText: /Mandalay Distribution Center|Yangon Logistics Hub/ }),
          'every department left sits in an APEX Logistics warehouse',
        ).toHaveCount(0);
        const shown = await rows(page).count();
        await expectTotal(page, 'departments', shown);
        expect(writes, 'nothing is sent to the API').toEqual([]);
      },
    );
  },
);

test(
  'ORG-RS-08: a department and a company that employees work in cannot be deleted',
  flow(
    'ORG-RS-08',
    'People are placed in a company, a branch, a department and a position. Deleting the ' +
      'Human Resources department or the company APEX Technologies would leave those employees ' +
      'without a place, so the server refuses even after HR confirms the delete. The message ' +
      'names what still uses the record, employees included, and suggests deactivating it ' +
      'instead. Both records stay as they were (ORG-E15, ORG-E07 with the seeded records).',
  ),
  async ({ page }) => {
    // ORG-E15, ORG-E07. The employees are counted through the view hr.EmployeeOrgLink. Nothing
    // can be lost: the refusal comes first, and the database foreign keys would stop it anyway.
    const refusal = toast(page, /cannot be deleted because it is used by/);

    await step('HR tries to delete the Human Resources department and is refused', async () => {
      await openList(page, SCREENS.departments);
      await expectDeleteRefused(page, 'Human Resources', /\d+ employee\(s\)/);
      await expect(refusal).toContainText(/\d+ section\(s\)/);
      await expect(refusal).toContainText(/\d+ position\(s\)/);
    });

    await step('The department is still there and still active', async () => {
      await openList(page, SCREENS.departments);
      const row = await findOne(page, 'Human Resources');
      await expect(row).toContainText('Active');
      await expect(row).not.toContainText('Inactive');
    });

    await step('HR tries to delete the company APEX Technologies and is refused', async () => {
      await openList(page, SCREENS.companies);
      await expectDeleteRefused(page, 'APEX Technologies', /\d+ employee\(s\)/);
      await expect(refusal).toContainText(/\d+ branch\(es\)/);
      await expect(refusal).toContainText(/\d+ department\(s\)/);
    });

    await step('The company is still there and still active', async () => {
      await openList(page, SCREENS.companies);
      const row = await findOne(page, 'APEX Technologies');
      await expect(row).toContainText('Active');
      await expect(row).not.toContainText('Inactive');
    });
  },
);

test(
  'ORG-RS-09: HR exports two selected companies, then deactivates and reactivates them together',
  flow(
    'ORG-RS-09',
    'HR registers two companies and works on both at once from the list. Exporting the selection ' +
      'downloads a CSV with every detail of exactly those two companies. Deactivating the ' +
      'selection asks first and then marks both inactive; with both inactive only Activate is ' +
      'offered, which brings them back. HR finally deletes both after confirming (ORG-E24, ' +
      'ORG-E25).',
  ),
  async ({ page }) => {
    // ORG-E24, ORG-E25 (with our own companies instead of AHL and AHT)
    test.setTimeout(180_000);
    leftovers = true;
    const prefix = `Bulk Co ${RUN_ID}`;
    const first = { code: `CC-${TAG}`, name: `${prefix} C` };
    const second = { code: `CD-${TAG}`, name: `${prefix} D` };
    const bar = page.getByRole('toolbar', { name: 'Actions for the selected rows' });
    const selectBoth = async () => {
      for (const c of [first, second]) {
        await page.getByRole('checkbox', { name: `Select ${c.name}` }).check();
      }
      await expect(bar).toContainText('2 selected');
    };

    await step('HR registers two companies', async () => {
      await createCompany(page, first);
      await createCompany(page, second);
    });

    await step('HR finds both and selects them', async () => {
      await openList(page, SCREENS.companies);
      await page.getByRole('searchbox', { name: SEARCH }).fill(prefix);
      await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
      await selectBoth();
    });

    await step('Export downloads a CSV of exactly the two selected companies', async () => {
      const downloading = page.waitForEvent('download');
      await bar.getByRole('button', { name: 'Export' }).click();
      const download = await downloading;
      expect(download.suggestedFilename()).toMatch(/^companies-selected-\d{4}-\d{2}-\d{2}\.csv$/);
      const csv = readFileSync((await download.path())!, 'utf-8');
      expect(csv).toContain('Company code,Company name,Legal name');
      expect(csv).toContain(`${first.code},${first.name},"${first.name} Co., Ltd."`);
      expect(csv).toContain(`${second.code},${second.name},"${second.name} Co., Ltd."`);
      expect(csv).not.toContain('APEX Technologies');
      expect(csv.trim().split(/\r?\n/), 'a header and two rows').toHaveLength(3);
      await expect(toast(page, 'Exported 2 companies.')).toBeVisible();
    });

    await step('HR deactivates both after confirming', async () => {
      await expect(bar.getByRole('button', { name: 'Activate', exact: true })).toHaveCount(0);
      await bar.getByRole('button', { name: 'Deactivate' }).click();
      await expect(alertDialog(page)).toContainText('Deactivate 2 companies?');
      await alertDialog(page).getByRole('button', { name: 'Deactivate' }).click();
      await expect(toast(page, '2 companies deactivated.')).toBeVisible({ timeout: 15_000 });
      await expect(bar).toBeHidden();
      await expect(rows(page).filter({ hasText: 'Inactive' })).toHaveCount(2, { timeout: 15_000 });
      // Under the search, the Status filter finds both inactive and none active.
      await showStatus(page, 'Inactive');
      await expectTotal(page, 'companies', 2);
      await showStatus(page, 'Active');
      await expect(rows(page)).toHaveCount(0, { timeout: 15_000 });
      await showStatus(page, 'All');
      await expect(rows(page)).toHaveCount(2, { timeout: 15_000 });
    });

    await step('With both inactive only Activate is offered; HR reactivates them', async () => {
      await selectBoth();
      await expect(bar.getByRole('button', { name: 'Deactivate' })).toHaveCount(0);
      await bar.getByRole('button', { name: 'Activate', exact: true }).click();
      // Activating is not destructive, so its confirmation is a plain dialog, not an alertdialog.
      const confirm = page.getByRole('dialog', { name: 'Activate 2 companies?' });
      await expect(confirm).toBeVisible();
      await confirm.getByRole('button', { name: 'Activate' }).click();
      await expect(toast(page, '2 companies activated.')).toBeVisible({ timeout: 15_000 });
      await expect(rows(page).filter({ hasText: 'Inactive' })).toHaveCount(0, { timeout: 15_000 });
      await showStatus(page, 'Active');
      await expectTotal(page, 'companies', 2);
      await showStatus(page, 'All');
    });

    await step('HR deletes both companies after confirming', async () => {
      await deleteRow(page, first.code, `Company "${first.name}" deleted.`);
      await deleteRow(page, second.code, `Company "${second.name}" deleted.`);
    });
    leftovers = false;
  },
);

test(
  'ORG-RS-10: the position form offers only the sections of the chosen department',
  flow(
    'ORG-RS-10',
    'A position sits in a department and, optionally, in one of that department’s sections. ' +
      'When HR adds a position, the Section list follows the Department choice: Engineering ' +
      'offers its Frontend, Backend and Quality Assurance teams but not Tier 1 Support of ' +
      'Customer Support, and switching the department clears the section. HR cancels, so ' +
      'nothing is saved (ORG-E20).',
  ),
  async ({ page }) => {
    // ORG-E20, the form side (the server rule itself is covered by the xUnit tests)
    const writes = watchWrites(page);
    const sectionSelect = form(page).getByRole('combobox', { name: 'Section' });

    await step('HR opens the add-position form and picks Engineering', async () => {
      await openAddPage(page, SCREENS.positions, 'Add position');
      await choose(page, 'Department', 'Engineering');
    });

    await step('Only the Engineering sections are offered', async () => {
      const choices = await optionsOf(page, sectionSelect);
      expect(choices).toEqual(
        expect.arrayContaining([
          'Backend Development',
          'Frontend Development',
          'Quality Assurance',
        ]),
      );
      expect(choices).not.toContain('Tier 1 Support');
      expect(choices).not.toContain('Employee Relations');
      await choose(page, 'Section', 'Backend Development');
    });

    await step('Switching to Customer Support clears the section and offers its team', async () => {
      await choose(page, 'Department', 'Customer Support');
      await expect(sectionSelect).not.toContainText('Backend Development');
      const choices = await optionsOf(page, sectionSelect);
      expect(choices).toContain('Tier 1 Support');
      expect(choices).not.toContain('Backend Development');
    });

    await step('HR cancels, discards the typing and nothing is saved', async () => {
      await discard(page);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

// ---- Server rules the forms cannot reach, and the reporting structure's views ---------------

/** The seeded record with exactly this code, read through the list query. */
async function seededByCode(page: Page, resource: string, code: string): Promise<OrgRow> {
  const response = await page.request.get(`/api/${resource}/query`, {
    params: { search: code, pageIndex: 0, pageSize: 50 },
  });
  expect(response.ok(), `GET /api/${resource}/query`).toBe(true);
  const items = ((await response.json()) as { items: OrgRow[] }).items;
  const found = items.find((i) => i.code === code);
  expect(found, `the seed has ${resource} ${code}`).toBeDefined();
  return found!;
}

/** How many records have exactly this code (0 when nothing was saved). */
async function countByCode(page: Page, resource: string, code: string): Promise<number> {
  const response = await page.request.get(`/api/${resource}/query`, {
    params: { search: code, pageIndex: 0, pageSize: 50 },
  });
  expect(response.ok(), `GET /api/${resource}/query`).toBe(true);
  return ((await response.json()) as { items: OrgRow[] }).items.filter((i) => i.code === code)
    .length;
}

interface Problem {
  status: number;
  detail?: string;
  code?: string;
  errors?: Record<string, string[]>;
}

/**
 * Saves the form page while one id of its create request is replaced on the way to the API, as an
 * out-of-date screen or another client could send it (the form itself only offers valid choices).
 * Returns the API's answer.
 */
async function saveWithChangedId(
  page: Page,
  resource: string,
  button: string,
  key: string,
  id: number,
): Promise<Problem> {
  const path = `/api/${resource}`;
  const isCreate = (url: URL) => url.pathname === path;
  await page.route(isCreate, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    await route.continue({ postData: JSON.stringify({ ...body, [key]: id }) });
  });
  const answered = page.waitForResponse(
    (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === path,
    { timeout: 15_000 },
  );
  await save(page, button);
  const response = await answered;
  await page.unroute(isCreate);
  return { status: response.status(), ...((await response.json()) as Omit<Problem, 'status'>) };
}

test(
  'ORG-RS-11: the server refuses a department in another company’s branch and a position in another department’s section',
  flow(
    'ORG-RS-11',
    'The forms only offer the branches of the chosen company and the sections of the chosen ' +
      'department (ORG-RS-03, ORG-RS-10), but the server checks it again, because a request can ' +
      'also come from an out-of-date screen or another client. HR fills in a department of APEX ' +
      'Logistics, and the request arrives with the Yangon Head Office of APEX Technologies; then a ' +
      'position in Engineering arrives with Tier 1 Support of Customer Support. The server refuses ' +
      'both, the form shows the reason on the Branch and on the Section field, and nothing is ' +
      'saved (ORG-E14, ORG-E20).',
  ),
  async ({ page }) => {
    // ORG-E14, ORG-E20 (the server side; ORG-RS-10 covers the form side of ORG-E20)
    leftovers = true;
    const department = { code: `DX-${TAG}`, name: `Test Dept ${RUN_ID} X` };
    const position = { code: `PX-${TAG}`, title: `Test Position ${RUN_ID} X` };
    let otherBranch = 0;
    let otherSection = 0;

    await step('The seed has YGN-HQ (APEX Technologies) and CS-T1 (Customer Support)', async () => {
      otherBranch = (await seededByCode(page, 'branches', 'YGN-HQ')).id;
      otherSection = (await seededByCode(page, 'sections', 'CS-T1')).id;
    });

    await step(
      'HR fills in a department of APEX Logistics in its Yangon Logistics Hub',
      async () => {
        await openAddPage(page, SCREENS.departments, 'Add department');
        await choose(page, 'Company', 'APEX Logistics');
        await choose(page, 'Branch', 'Yangon Logistics Hub');
        await field(page, 'Department code').fill(department.code);
        await field(page, 'Department name').fill(department.name);
      },
    );

    await step(
      'The request names the Yangon Head Office instead: refused on the Branch field',
      async () => {
        const answer = await saveWithChangedId(
          page,
          'departments',
          'Create department',
          'branchId',
          otherBranch,
        );
        expect(answer.status).toBe(400);
        expect(answer.code).toBe('Validation');
        expect(answer.detail).toBe('The selected branch does not belong to the selected company.');
        expect(answer.errors).toEqual({ branchId: ['Choose a branch of the selected company.'] });
        await expect(form(page).getByRole('alert')).toContainText(
          'The selected branch does not belong to the selected company.',
        );
        await expect(form(page).locator('[data-field="branchId"]')).toContainText(
          'Choose a branch of the selected company.',
        );
        await expect(page).toHaveURL(/\/departments\/new$/);
      },
    );

    await step('HR discards the form; no department was saved', async () => {
      await discard(page);
      expect(await countByCode(page, 'departments', department.code)).toBe(0);
    });

    await step(
      'HR fills in a position in the Backend Development team of Engineering',
      async () => {
        await openAddPage(page, SCREENS.positions, 'Add position');
        await choose(page, 'Department', 'Engineering');
        await choose(page, 'Section', 'Backend Development');
        await field(page, 'Position code').fill(position.code);
        await field(page, 'Position title').fill(position.title);
        await choose(page, 'Job grade', 'G2 · Associate');
      },
    );

    await step(
      'The request names Tier 1 Support instead: refused on the Section field',
      async () => {
        const answer = await saveWithChangedId(
          page,
          'positions',
          'Create position',
          'sectionId',
          otherSection,
        );
        expect(answer.status).toBe(400);
        expect(answer.code).toBe('Validation');
        expect(answer.detail).toBe(
          'The selected section does not belong to the selected department.',
        );
        expect(answer.errors).toEqual({
          sectionId: ['Choose a section of the selected department.'],
        });
        await expect(form(page).getByRole('alert')).toContainText(
          'The selected section does not belong to the selected department.',
        );
        await expect(form(page).locator('[data-field="sectionId"]')).toContainText(
          'Choose a section of the selected department.',
        );
        await expect(page).toHaveURL(/\/positions\/new$/);
      },
    );

    await step('HR discards the form; no position was saved', async () => {
      await discard(page);
      expect(await countByCode(page, 'positions', position.code)).toBe(0);
    });
    leftovers = false;
  },
);

/** Width and height of a PNG, from its IHDR header (bytes 16 to 23). */
function pngSize(file: Buffer): { width: number; height: number } {
  expect(file.subarray(0, 8).toString('hex'), 'a PNG file').toBe('89504e470d0a1a0a');
  return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
}

test(
  'ORG-RS-12: the reporting structure switches views and layouts and saves the open chart as an image',
  flow(
    'ORG-RS-12',
    'HR looks at the organization three ways: who reports to whom, by department (company → ' +
      'department → section → people) and by position (job grades, most senior first → positions ' +
      '→ people); each view has its own summary. The List layout shows the same tree indented. ' +
      'To share the chart, HR narrows the department view to one person and saves it as a PNG: ' +
      'the image holds only what is open on screen, so it is smaller than the image of the whole ' +
      'view. With nothing on screen the button is disabled, and a browser that cannot draw says ' +
      'so. Nothing is changed (ORG-E22 for the reporting structure, ORG-E26).',
  ),
  async ({ page }) => {
    // ORG-E22 (its reporting-structure row: views, summaries, Chart and List), ORG-E26. Read-only.
    const writes = watchWrites(page);
    const chart = page.getByRole('region', { name: /^Organization chart/ });
    const viewSelect = page.getByRole('combobox', { name: 'Show the structure' });
    const find = page.getByRole('searchbox', { name: 'Find a person' });
    const exportImage = chart.getByRole('button', { name: 'Export image' });
    /** The boxes at the top of the chart, and those of another kind than the one given. */
    const topBoxes = chart.locator('ul.flow > li > .box-wrap > .box');
    const topBoxesOtherThan = (kind: string) =>
      chart.locator(`ul.flow > li > .box-wrap > .box:not([data-kind="${kind}"])`);
    const showView = async (label: string, value: string) => {
      await openSelect(viewSelect);
      await page.getByRole('option', { name: label }).click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(chart).toHaveAttribute('aria-label', `Organization chart, ${value}`);
    };
    const images: { width: number; height: number }[] = [];
    const saveImage = async (view: string) => {
      const before = new Date().toISOString().slice(0, 10);
      const downloading = page.waitForEvent('download');
      await exportImage.click();
      const download = await downloading;
      const after = new Date().toISOString().slice(0, 10);
      expect([
        `reporting-structure-${view}-${before}.png`,
        `reporting-structure-${view}-${after}.png`,
      ]).toContain(download.suggestedFilename());
      await expect(toast(page, 'The chart image is saved.')).toBeVisible();
      const size = pngSize(readFileSync((await download.path())!));
      expect(size.width * size.height, 'the image is not empty').toBeGreaterThan(0);
      images.push(size);
    };

    await step('HR opens the reporting structure: who reports to whom, as a chart', async () => {
      await page.goto('/organization/reporting-structure');
      await loaded(page);
      await expect(chart).toHaveAttribute('aria-label', 'Organization chart, employee', {
        timeout: 15_000,
      });
      await expect(chart.getByText('Thura Aung')).toBeVisible({ timeout: 15_000 });
      expect(await summaryValue(page, 'People in structure')).toBeGreaterThan(0);
    });

    // The sections under each department are checked on their own in ORG-RS-13.
    await step('By department: companies at the top, their departments below', async () => {
      await showView('By department', 'department');
      await expect(topBoxes.first()).toBeVisible();
      await expect(topBoxesOtherThan('company')).toHaveCount(0);
      await expect(topBoxes.filter({ hasText: 'APEX Technologies' })).toHaveCount(1);
      await expect(chart.locator('.box[data-kind="department"]').first()).toBeVisible();
      expect(await summaryValue(page, 'Departments')).toBeGreaterThan(0);
      await expect(
        page.getByRole('listitem', { name: /^People managers:/ }),
        'the summary changes with the view',
      ).toHaveCount(0);
    });

    await step('By position: job grades at the top, the most senior first', async () => {
      await showView('By position', 'position');
      await expect(topBoxes.first()).toBeVisible();
      await expect(topBoxesOtherThan('grade')).toHaveCount(0);
      const levels = (await topBoxes.locator('.meta').allInnerTexts()).map((meta) =>
        Number(/Level (\d+)/.exec(meta)?.[1]),
      );
      expect(levels.length, 'more than one job grade').toBeGreaterThan(1);
      expect(levels, 'job grades from the highest level down').toEqual(
        [...levels].sort((a, b) => b - a),
      );
      expect(await summaryValue(page, 'Job grades')).toBe(levels.length);
      expect(await summaryValue(page, 'Positions held')).toBeGreaterThan(0);
    });

    await step('The List layout shows the same tree indented, Chart draws it again', async () => {
      const list = page.getByRole('radio', { name: 'List' });
      const chartLayout = page.getByRole('radio', { name: 'Chart' });
      await expect(chartLayout).toHaveAttribute('aria-checked', 'true');
      await list.click();
      await expect(list).toHaveAttribute('aria-checked', 'true');
      await expect(chart.locator('ul.tree')).toBeVisible();
      await expect(chart.locator('ul.flow')).toHaveCount(0);
      await expect(chart.getByRole('button', { name: 'Zoom in' })).toHaveCount(0);
      await chartLayout.click();
      await expect(chart.locator('ul.flow')).toBeVisible();
    });

    await step(
      'HR narrows the department view to Thura Aung and saves it as an image',
      async () => {
        await showView('By department', 'department');
        await find.fill('Thura');
        await expect(chart.getByText('Thura Aung')).toBeVisible();
        await expect(chart.getByText('Su Myat Noe')).toBeHidden();
        await saveImage('department');
      },
    );

    await step('The image of the whole department view is larger', async () => {
      await find.fill('');
      await expect(chart.getByText('Thura Aung')).toBeHidden();
      await saveImage('department');
      const [narrowed, whole] = images;
      expect(narrowed.width * narrowed.height, 'only what is open on screen is drawn').toBeLessThan(
        whole.width * whole.height,
      );
    });

    await step('With nothing on screen the button is disabled', async () => {
      await find.fill(`nobody ${RUN_ID}`);
      await expect(chart.getByText('Nothing matches')).toBeVisible();
      await expect(exportImage).toBeDisabled();
      await find.fill('');
      await expect(exportImage).toBeEnabled();
    });

    await step('A browser that cannot draw says so and saves nothing', async () => {
      const downloads: string[] = [];
      page.on('download', (d) => downloads.push(d.suggestedFilename()));
      // Stands in for a browser without a 2D canvas; this page is not used afterwards.
      await page.evaluate(() => {
        HTMLCanvasElement.prototype.getContext = () => null;
      });
      await exportImage.click();
      await expect(toast(page, 'This browser cannot draw the image.')).toBeVisible();
      expect(downloads, 'no file is saved').toEqual([]);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

test(
  'ORG-RS-13: the department view places each department’s people in its sections',
  flow(
    'ORG-RS-13',
    'In the department view each department shows its sections (teams) with the people in them, ' +
      'so HR sees how a department is split up: Engineering shows its Backend Development team, ' +
      'where the software engineers work, and the summary counts the sections that have people. ' +
      'Nothing is changed (ORG-E22 for the reporting structure).',
  ),
  async ({ page }) => {
    // ORG-E22 (its reporting-structure row: "departments ... with sections and people"). Read-only.
    // Kept last and apart from ORG-RS-12: it found an app bug (the employee list of the API has no
    // sectionId, so every person sits directly under the department; see the module's report).
    const writes = watchWrites(page);
    const chart = page.getByRole('region', { name: /^Organization chart/ });

    await step('HR opens the reporting structure by department', async () => {
      await page.goto('/organization/reporting-structure');
      await loaded(page);
      await expect(chart.getByText('Thura Aung')).toBeVisible({ timeout: 15_000 });
      await openSelect(page.getByRole('combobox', { name: 'Show the structure' }));
      await page.getByRole('option', { name: 'By department' }).click();
      await expect(chart).toHaveAttribute('aria-label', 'Organization chart, department');
    });

    await step('Engineering shows its Backend Development team', async () => {
      await page.getByRole('searchbox', { name: 'Find a person' }).fill('Engineering');
      await expect(
        chart.locator('.box[data-kind="department"]').filter({ hasText: 'Engineering' }).first(),
      ).toBeVisible();
      await expect(
        chart.locator('.box[data-kind="section"]').filter({ hasText: 'Backend Development' }),
      ).toHaveCount(1);
    });

    await step('The summary counts the sections that have people', async () => {
      expect(await summaryValue(page, 'Sections')).toBeGreaterThan(0);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);

// ORG-E15, ORG-E16, EMP-E18 as one story: closing a team that still has someone in it
test(
  'ORG-RS-14: a team is closed: it takes nobody new, its last member moves, then it is deleted',
  flow(
    'ORG-RS-14',
    'The company closes its (fictional) Night Desk. One person still works there, so neither the ' +
      'department nor the position can be deleted: the record would lose its place. HR first ' +
      'deactivates the department, so nobody new can be put there, while the person stays where ' +
      'they are. Then HR moves the person to Human Resources; the history of the employee records ' +
      'the move with the old and the new position. Now nothing uses the team any more, and HR ' +
      'deletes the position and then the department. The order is always: stop new people, move ' +
      'the people, delete from the bottom up.',
  ),
  async ({ page }) => {
    test.setTimeout(180_000);
    leftovers = true;
    const department = { code: `DN-${TAG}`, name: `Night Desk ${RUN_ID}` };
    const position = { code: `PN-${TAG}`, title: `Night Clerk ${RUN_ID}` };
    const who = { code: CLOSING_CODE, first: 'Fictional', last: `Nightclerk ${TAG}` };
    const name = `${who.first} ${who.last}`;
    let employeeId = 0;

    await step('The Night Desk exists: a department with one position', async () => {
      await openAddPage(page, SCREENS.departments, 'Add department');
      await choose(page, 'Company', 'APEX Technologies');
      await choose(page, 'Branch', 'Yangon Head Office');
      await field(page, 'Department code').fill(department.code);
      await field(page, 'Department name').fill(department.name);
      await saveAndExpect(
        page,
        'Create department',
        `Department "${department.name}" created successfully.`,
      );
      await openAddPage(page, SCREENS.positions, 'Add position');
      await choose(page, 'Department', department.name);
      await field(page, 'Position code').fill(position.code);
      await field(page, 'Position title').fill(position.title);
      await choose(page, 'Job grade', 'G2 · Associate');
      await saveAndExpect(
        page,
        'Create position',
        `Position "${position.title}" created successfully.`,
      );
    });

    await step(`${name} works on the Night Desk`, async () => {
      const positionId = Number(/\/positions\/(\d+)$/.exec(page.url())![1]);
      const saved = await call<{ departmentId: number; jobGradeId: number }>(
        page,
        'GET',
        `/api/positions/${positionId}`,
      );
      expect(saved.status, saved.text).toBe(200);
      const { departmentId, jobGradeId } = saved.json;
      employeeId = (
        await hireFictional(page, { ...who, place: { departmentId, positionId, jobGradeId } })
      ).id;
      await page.goto(`/employees/${employeeId}`);
      await expect(page.getByText(`${position.title} · ${department.name}`)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('HR cannot delete the department or the position: someone works there', async () => {
      await openList(page, SCREENS.departments);
      await expectDeleteRefused(page, department.code, /1 employee\(s\)/);
      await openList(page, SCREENS.positions);
      await expectDeleteRefused(page, position.code, /1 employee\(s\)/);
    });

    await step('HR deactivates the department; the person stays in it', async () => {
      await openList(page, SCREENS.departments);
      await rowMenu(await findOne(page, department.code), 'Deactivate');
      await expect(toast(page, `Department "${department.name}" deactivated.`)).toBeVisible();
      await expect(await findOne(page, department.code)).toContainText('Inactive');
      await page.goto(`/employees/${employeeId}`);
      await expect(page.getByText(`${position.title} · ${department.name}`)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('The server takes nobody new into the closed department', async () => {
      const place = await call<{ departmentId: number; positionId: number; jobGradeId: number }>(
        page,
        'GET',
        `/api/employees/${employeeId}`,
      );
      const refused = await postFictional(page, {
        ...who,
        code: `OX-${TAG}`,
        place: place.json,
      });
      expect(refused.status, refused.text).toBe(400);
      expect(refused.text).toContain('This department is inactive.');
    });

    await step('HR moves the person to Human Resources as HR Executive', async () => {
      const pick = async (label: string, option: string) => {
        await openSelect(page.getByRole('combobox', { name: new RegExp(`^${label}`) }));
        await page.getByRole('option', { name: option, exact: true }).click();
        await expect(page.getByRole('listbox')).toHaveCount(0);
      };
      await page.goto(`/employees/${employeeId}/edit`);
      await expect(page.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
        new RegExp(`^${who.first} `),
        { timeout: 15_000 },
      );
      await loaded(page);
      await pick('Department', 'Human Resources');
      await pick('Position', 'HR Executive');
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(toast(page, `Employee "${name}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText('HR Executive · Human Resources')).toBeVisible();
    });

    await step('The employee history records the move', async () => {
      await page.getByRole('tab', { name: 'History' }).click();
      await loaded(page);
      const entry = page
        .locator('.timeline li')
        .filter({ hasText: `Moved: ${position.title} → HR Executive` });
      await expect(entry).toHaveCount(1, { timeout: 15_000 });
      await expect(entry).toContainText('Transfer');
    });

    await step(
      'Nothing uses the team now: HR deletes the position, then the department',
      async () => {
        await openList(page, SCREENS.positions);
        await deleteRow(page, position.code, `Position "${position.title}" deleted.`);
        await openList(page, SCREENS.departments);
        await deleteRow(page, department.code, `Department "${department.name}" deleted.`);
      },
    );

    await step('Clean-up: the fictional employee is removed', async () => {
      await removeFictional(page, who.code);
    });
    leftovers = false;
  },
);
