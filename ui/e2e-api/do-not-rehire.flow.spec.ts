import { APIRequestContext, expect, Locator, Page, Response, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  flow,
  loaded,
  openDialog,
  openRow,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Do-not-rehire flows on the real system (UI → API → local database), signed in as an HR
 * Administrator (the only seeded role with employees:ViewBlacklist and EditBlacklist). The suite
 * hires its own fictional employee, records their termination and takes them through the list:
 * listed, matched against a recruitment candidate, lifted, listed again and lifted again. Seeded
 * employees (such as EMP044) are never listed.
 *
 * The list keeps its history by design: entries are lifted, never deleted, and an employee with
 * entries can never be deleted. Each run therefore leaves ONE fictional terminated employee
 * ("Kyaw Kyaw <run id>") with three lifted entries in the database. Nothing stays in force, so no
 * real candidate is ever flagged by these tests.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 16. The business flows are explained in
 * docs/MODULE-HAPPY-PATHS.md section 8 and docs/MODULE-FORM-LOGIC.md section 8.
 */

const runMail = RUN_ID.toLowerCase();
const LIST = '/employees/do-not-rehire';
const LIST_SEARCH = /Search by employee code or name/;
const MATCH = 'Matches do-not-rehire list — contact HR';
const CANDIDATE_SEARCH = /Search by name, email or employer/;
/** The national ID of the fictional hire (fictional, in the seed's format). */
const NATIONAL_ID = '9/MaHtaNa(N)654321';
/** The account number of the fictional hire (see the edit workaround below). */
const ACCOUNT_NUMBER = '123456789012';

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

// ---- Helpers for this module --------------------------------------------------------------

interface Former {
  id: number;
  code: string;
  name: string;
  email: string;
}

const toast = (page: Page, text: string | RegExp) => page.getByText(text).first();
const section = (page: Page) => page.getByRole('region', { name: 'Do-not-rehire list' });
const addButton = (page: Page) => page.getByRole('button', { name: /to the do-not-rehire list$/ });

const activityCard = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recent activity' }) });

/** The newest line of the dashboard's "Recent activity" card about this employee. */
async function latestActivityOf(page: Page, who: Former): Promise<Locator> {
  await page.goto('/dashboard');
  await loaded(page);
  const line = activityCard(page)
    .locator('li')
    .filter({ hasText: `Employee ${who.code} ` })
    .first();
  await expect(line).toBeVisible({ timeout: 15_000 });
  return line;
}

async function choose(page: Page, name: string, option: string) {
  await openSelect(page.getByRole('combobox', { name: new RegExp(`^${name}`) }));
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Searches a list and waits until exactly the asked-for row is left. */
async function findOne(page: Page, search: RegExp, text: string): Promise<Locator> {
  await page.getByRole('searchbox', { name: search }).fill(text);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(text);
  return rows(page).first();
}

/** The rows of the do-not-rehire list for one employee (the search is by code). */
async function entriesOf(page: Page, who: Former): Promise<Locator> {
  await page.goto(LIST);
  await loaded(page);
  await page.getByRole('searchbox', { name: LIST_SEARCH }).fill(who.code);
  const mine = rows(page).filter({ hasText: `${who.name} (${who.code})` });
  await expect(async () => {
    const all = await rows(page).count();
    expect(all).toBeGreaterThan(0);
    expect(await mine.count()).toBe(all);
  }).toPass({ timeout: 15_000 });
  return mine;
}

async function openProfile(page: Page, who: Former) {
  await page.goto(`/employees/${who.id}`);
  await expect(page.getByRole('heading', { level: 1, name: who.name })).toBeVisible({
    timeout: 15_000,
  });
  await loaded(page);
}

/** Hires a fictional employee through the add-employee form; returns them once saved. */
async function hireEmployee(page: Page, first: string, last: string): Promise<Former> {
  const email = `${first}.${last.split(' ')[0]}.${runMail}@apexhorizon.example`.toLowerCase();
  await page.goto('/employees/new');
  const codeField = page.getByLabel('Employee code');
  await expect(codeField).toHaveValue(/^EMP\d{3,}$/, { timeout: 15_000 });
  const code = await codeField.inputValue();
  await page.locator('#sec-personal').getByLabel('Full name').fill(`${first} ${last}`);
  await page
    .getByRole('radiogroup', { name: 'Gender' })
    .getByRole('radio', { name: 'Male', exact: true })
    .click();
  await page.getByLabel('Date of birth').fill('1990-08-20');
  await choose(page, 'Marital status', 'Married');
  await page.getByLabel('National ID').fill(NATIONAL_ID);
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Mobile phone').fill('+95 9 450 000 321');
  await page.getByLabel('Address line 1').fill('No. 12, Strand Road');
  await page.getByLabel('City').fill('Yangon');
  // Emergency contact: "Full name" and "Phone" (exact, so not "Mobile phone").
  await page
    .locator('#sec-emergency')
    .getByRole('textbox', { name: 'Full name', exact: true })
    .fill('Daw Mya');
  await choose(page, 'Relationship', 'Mother');
  await page.getByRole('textbox', { name: 'Phone', exact: true }).fill('+95 9 450 000 999');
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
 * Records the employee's termination with today's date (their joining date). The full account
 * number is typed again because the edit form refuses the masked number it loads (app bug, see
 * EMP-RS-02 in employees.flow.spec.ts).
 */
async function terminate(page: Page, who: Former) {
  await page.goto(`/employees/${who.id}/edit`);
  await expect(page.locator('#sec-personal').getByLabel('Full name')).toHaveValue(
    new RegExp(`^${who.name.split(' ')[0]} `),
    {
      timeout: 15_000,
    },
  );
  await page.getByLabel('Account number').fill(ACCOUNT_NUMBER);
  await choose(page, 'Employment status', 'Terminated');
  await page.getByLabel('Exit date').fill(await page.getByLabel('Joining date').inputValue());
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(toast(page, `Employee "${who.name}" updated successfully.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByLabel('Employee summary')).toContainText('Terminated');
}

/** Lifts the entry in force from the employee's profile. */
async function liftFromProfile(page: Page, who: Former, reason: string) {
  await openProfile(page, who);
  await section(page).getByRole('button', { name: 'Lift entry' }).click();
  await expect(dialog(page)).toContainText('Lift do-not-rehire entry?');
  await dialog(page).getByLabel('Reason for lifting').fill(reason);
  await dialog(page).getByRole('button', { name: 'Lift entry' }).click();
  await expect(toast(page, `The do-not-rehire entry for ${who.name} was lifted.`)).toBeVisible({
    timeout: 15_000,
  });
  await expect(section(page)).toContainText('Not on the do-not-rehire list.');
}

let former: Former | undefined;
let listed = false;
let candidate: string | undefined;

interface ApiRow {
  id: number;
  employeeId?: number;
  rowVersion: string;
}

/**
 * Safety net after a failed test: lifts an entry still in force (so no candidate stays flagged),
 * deletes the employee if they were never listed, and deletes the test candidate.
 */
async function cleanUp(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const left: string[] = [];
  if (former) {
    const found = await api.get('/api/employee-blacklist/query', {
      params: { search: former.code, active: 'true', pageIndex: 0, pageSize: 10 },
    });
    for (const e of ((await found.json()) as { items: ApiRow[] }).items) {
      if (e.employeeId !== former.id) continue;
      const lifted = await api.post(`/api/employee-blacklist/${e.id}/lift`, {
        data: { rowVersion: e.rowVersion, reason: `${RUN_ID} clean-up after a failed test` },
        headers,
      });
      if (!lifted.ok()) left.push(`entry in force for ${former.code}`);
    }
    if (!listed) {
      const employee = await api.get(`/api/employees/${former.id}`);
      if (employee.ok()) {
        const { rowVersion } = (await employee.json()) as { rowVersion: string };
        const deleted = await api.delete(`/api/employees/${former.id}`, {
          data: { rowVersion },
          headers,
        });
        if (!deleted.ok()) left.push(`employee ${former.code}`);
      }
    }
  }
  if (candidate) {
    const found = await api.get('/api/candidates/query', {
      params: { search: RUN_ID, pageIndex: 0, pageSize: 10 },
    });
    for (const c of ((await found.json()) as { items: ApiRow[] }).items) {
      const deleted = await api.delete(`/api/candidates/${c.id}`, {
        data: { rowVersion: c.rowVersion },
        headers,
      });
      if (!deleted.ok()) left.push(`candidate ${c.id}`);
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
  const left = await cleanUp(api);
  await api.dispose();
  if (left.length) console.warn(`Do-not-rehire records of ${RUN_ID} left behind:`, left);
});

// ---- Tests --------------------------------------------------------------------------------

const REASON = `${RUN_ID} fictional test reason: repeated serious misconduct`;

test(
  'BLK-RS-01: HR puts a former employee on the do-not-rehire list, with a reason',
  flow(
    'BLK-RS-01',
    'An employee is dismissed for serious misconduct, and HR wants to make sure the company does ' +
      'not hire them again by mistake. Only a former employee (one with an exit date) can be ' +
      'listed. HR opens the person’s profile and chooses "Add to do-not-rehire list". A reason ' +
      'is required, because the decision must be explainable later; Cancel changes nothing. The ' +
      'system records who listed the person and when.',
  ),
  async ({ page }) => {
    // BLK-01 (own employee instead of EMP044), BLK-11
    leftovers = true;

    await step('HR hires a fictional employee (set-up)', async () => {
      former = await hireEmployee(page, 'Kyaw', `Kyaw ${RUN_ID}`);
    });

    await step('While the person still works here, the profile offers no listing', async () => {
      await openProfile(page, former!);
      await expect(addButton(page)).toHaveCount(0);
    });

    await step('HR records the employee’s termination', async () => {
      await terminate(page, former!);
    });

    await step('The former employee’s profile shows they are not on the list', async () => {
      await openProfile(page, former!);
      await expect(section(page)).toContainText('Not on the do-not-rehire list.');
      await expect(addButton(page)).toBeVisible();
    });

    await step('HR starts adding them and cancels: nothing changes', async () => {
      await addButton(page).click();
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText('Add to do-not-rehire list?');
      await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(alertDialog(page)).toBeHidden();
      await expect(section(page)).toContainText('Not on the do-not-rehire list.');
    });

    await step('HR tries to add them without a reason and is stopped', async () => {
      await addButton(page).click();
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Add to list' }).click();
      await expect(alertDialog(page).getByText('Reason is required.')).toBeVisible();
    });

    await step('HR gives the reason and adds them to the list', async () => {
      await alertDialog(page).getByLabel('Reason').fill(REASON);
      await alertDialog(page).getByRole('button', { name: 'Add to list' }).click();
      await expect(toast(page, `${former!.name} was added to the do-not-rehire list.`)).toBeVisible(
        { timeout: 15_000 },
      );
      listed = true;
    });

    await step('The profile shows since when, who listed them, and why', async () => {
      await expect(section(page)).toContainText(/On the do-not-rehire list since .+, added by/);
      await expect(section(page)).toContainText('added by Su Myat Noe');
      await expect(section(page)).toContainText(REASON);
      await expect(addButton(page)).toHaveCount(0);
    });
  },
);

test(
  'BLK-RS-02: the list shows who is listed, but the reason only in the entry’s details',
  flow(
    'BLK-RS-02',
    'The do-not-rehire list is sensitive. The list screen shows who is on it, since when and who ' +
      'listed them, but not why: the reason appears only when HR opens the entry, so it is not ' +
      'printed with the table or seen over someone’s shoulder.',
  ),
  async ({ page }) => {
    // BLK-01 (list), BLK-08 (list and details only)
    let entry!: Locator;
    await step('HR finds the entry on the do-not-rehire list', async () => {
      entry = (await entriesOf(page, former!)).first();
      await expect(entry).toContainText('In force');
      await expect(entry).toContainText('Su Myat Noe');
    });
    await step('The table row does not show the reason', async () => {
      await expect(entry).not.toContainText(REASON);
      await expect(page.getByText(REASON)).toHaveCount(0);
    });
    await step('HR opens the entry and reads the reason in its details', async () => {
      await openRow(entry);
      await expect(dialog(page)).toContainText('do-not-rehire entry details');
      await expect(dialog(page)).toContainText(REASON);
      await dialog(page)
        .locator('mat-dialog-actions')
        .getByRole('button', { name: 'Close' })
        .click();
      await expect(dialog(page)).toBeHidden();
    });
  },
);

test(
  'BLK-RS-03: an employee with do-not-rehire history cannot be deleted',
  flow(
    'BLK-RS-03',
    'The list must keep its history. Deleting the employee record would wipe out the entry, so ' +
      'the system refuses to delete anyone who has ever been on the list, even after the entry is ' +
      'lifted; HR keeps the former employee’s record instead.',
  ),
  async ({ page }) => {
    // BLK-07
    await step('HR tries to delete the listed former employee and is refused', async () => {
      await openProfile(page, former!);
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Delete employee' }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      const refusal = toast(page, /cannot be deleted because it is used by/);
      await expect(refusal).toBeVisible({ timeout: 15_000 });
      await expect(refusal).toContainText('1 do-not-rehire entry(ies)');
    });
    await step('The employee is still there', async () => {
      await openProfile(page, former!);
      await expect(section(page)).toContainText('added by Su Myat Noe');
    });
  },
);

test(
  'BLK-RS-04: the list’s Add form offers former employees, and only them',
  flow(
    'BLK-RS-04',
    'HR can also add someone from the do-not-rehire list screen itself. The "Former employee" ' +
      'choice offers only people who have left (with an exit date): an active employee such as ' +
      'Su Myat Noe can never be listed, so she is not offered.',
  ),
  async ({ page }) => {
    // BLK-02 (the UI side; the server also refuses with 409)
    await step('HR opens the Add form on the do-not-rehire list', async () => {
      await page.goto(LIST);
      await openDialog(page, 'Add do-not-rehire entry');
      await expect(dialog(page)).toContainText('Only employees with an exit date can be listed.');
    });
    await step('The former employee is offered; the active Su Myat Noe is not', async () => {
      await openSelect(dialog(page).getByRole('combobox', { name: /^Former employee/ }));
      const options = page.getByRole('option');
      await expect(options.filter({ hasText: 'Su Myat Noe (EMP002)' })).toHaveCount(0);
      await expect(options.filter({ hasText: `${former!.name} (${former!.code})` })).toHaveCount(1);
    });
  },
);

test(
  'BLK-RS-05: a matching candidate is flagged; lifting the entry removes the flag',
  flow(
    'BLK-RS-05',
    'When a listed person applies again, recruitment must notice. A candidate whose e-mail ' +
      'matches the former employee’s (whatever the capitals) is flagged "Matches do-not-rehire ' +
      'list — contact HR", without saying who or why. Later HR decides the person deserves a ' +
      'second chance and lifts the entry, giving a reason. The entry stays on the list as ' +
      'history, and the candidate is no longer flagged.',
  ),
  async ({ page }) => {
    // BLK-12 (candidate list; the application and pipeline card are left to the recruitment
    // flows), BLK-05, BLK-11 (lift dialog), BLK-13
    const first = 'Rehire';
    const last = `Test ${RUN_ID}`;
    const candidateName = `${first} ${last}`;
    const liftReason = `${RUN_ID} fictional lift reason: second chance approved`;
    const candidates = /Search by name, email or employer/;

    await step('A recruiter registers a candidate with the former employee’s e-mail', async () => {
      candidate = candidateName;
      await page.goto('/recruitment/candidates');
      await openDialog(page, 'Add candidate');
      await dialog(page).getByLabel('First name').fill(first);
      await dialog(page).getByLabel('Last name').fill(last);
      await dialog(page).getByLabel('Email').fill(former!.email.toUpperCase());
      await dialog(page).getByLabel('Phone').fill('+95 9 777 000 123');
      await dialog(page).getByRole('button', { name: 'Create candidate' }).click();
      await expect(toast(page, `Candidate "${candidateName}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('The candidate is flagged, without naming the employee or the reason', async () => {
      const row = await findOne(page, candidates, last);
      await expect(row).toContainText(MATCH);
      await expect(row).not.toContainText(former!.name);
      await expect(page.getByText(REASON)).toHaveCount(0);
    });

    await step('HR opens "Lift entry", which needs a reason', async () => {
      const entry = (await entriesOf(page, former!)).filter({ hasText: 'In force' });
      await rowMenu(entry, 'Lift entry');
      await dialogFocused(page);
      await expect(dialog(page)).toContainText('Lift do-not-rehire entry?');
      await dialog(page).getByRole('button', { name: 'Lift entry' }).click();
      await expect(dialog(page).getByText('Reason for lifting is required.')).toBeVisible();
    });

    await step('HR gives the reason and lifts the entry', async () => {
      await dialog(page).getByLabel('Reason for lifting').fill(liftReason);
      await dialog(page).getByRole('button', { name: 'Lift entry' }).click();
      await expect(toast(page, `The entry for ${former!.name} was lifted.`)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('The entry stays on the list as lifted history, with who and why', async () => {
      const entry = (await entriesOf(page, former!)).first();
      await expect(entry).toContainText('Lifted');
      await entry.getByRole('button', { name: /^Actions for/ }).click();
      await expect(page.getByRole('menuitem', { name: 'Lift entry' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await openRow(entry);
      await expect(dialog(page)).toContainText(liftReason);
      await expect(dialog(page)).toContainText('Su Myat Noe');
      await dialog(page)
        .locator('mat-dialog-actions')
        .getByRole('button', { name: 'Close' })
        .click();
    });

    await step('The candidate is no longer flagged', async () => {
      await page.goto('/recruitment/candidates');
      const row = await findOne(page, candidates, last);
      await expect(row).not.toContainText(MATCH);
    });

    await step('The recruiter deletes the test candidate again', async () => {
      await rowMenu(await findOne(page, candidates, last), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `Candidate "${candidateName}" deleted.`)).toBeVisible({
        timeout: 15_000,
      });
      candidate = undefined;
    });
  },
);

test(
  'BLK-RS-06: a lifted person can be listed again, with a reason of up to 500 characters',
  flow(
    'BLK-RS-06',
    'Lifting is not a permanent pardon: if new facts come to light, HR can put the person on the ' +
      'list again. The new entry starts in force while the old one stays as history. The reason ' +
      'may be long, but not longer than 500 characters. At the end HR lifts the new entry too, so ' +
      'nothing of this test stays in force.',
  ),
  async ({ page }) => {
    // BLK-05 (listing again), BLK-04 (500 characters)
    const longReason = `${RUN_ID} ${'fictional detail '.repeat(40)}`.slice(0, 501);

    await step('The profile offers to list the person again', async () => {
      await openProfile(page, former!);
      await expect(section(page)).toContainText('Not on the do-not-rehire list.');
      await expect(addButton(page)).toBeVisible();
    });

    await step('HR types a 501-character reason; the box keeps the first 500', async () => {
      await addButton(page).click();
      await dialogFocused(page);
      const reason = alertDialog(page).getByLabel('Reason');
      await expect(reason).toHaveAttribute('maxlength', '500');
      // fill() would bypass maxlength: paste the first 500, then type the 501st like a person.
      await reason.fill(longReason.slice(0, 500));
      await reason.press('End');
      await reason.pressSequentially(longReason.slice(500));
      await expect(reason).toHaveValue(longReason.slice(0, 500));
    });

    await step('HR adds the person to the list again', async () => {
      await alertDialog(page).getByRole('button', { name: 'Add to list' }).click();
      await expect(toast(page, `${former!.name} was added to the do-not-rehire list.`)).toBeVisible(
        { timeout: 15_000 },
      );
      await expect(section(page)).toContainText(longReason.slice(0, 500));
    });

    await step('The list now shows the old entry as lifted and the new one in force', async () => {
      const entries = await entriesOf(page, former!);
      await expect(entries).toHaveCount(2);
      await expect(entries.filter({ hasText: 'In force' })).toHaveCount(1);
      await expect(entries.filter({ hasText: 'Lifted' })).toHaveCount(1);
    });

    await step('HR lifts the new entry from the profile, leaving nothing in force', async () => {
      await liftFromProfile(page, former!, `${RUN_ID} end of test`);
      const entries = await entriesOf(page, former!);
      await expect(entries.filter({ hasText: 'In force' })).toHaveCount(0);
      await expect(entries.filter({ hasText: 'Lifted' })).toHaveCount(2);
    });
    leftovers = false;
  },
);

const RELIST_REASON = `${RUN_ID} fictional test reason: listed again from the list screen`;

test(
  'BLK-RS-07: HR lists a former employee from the list screen; a second entry in force is refused',
  flow(
    'BLK-RS-07',
    'HR can also put a former employee on the list from the do-not-rehire list screen, choosing ' +
      'them in the Add form and giving a reason. A person can have only one entry in force: a ' +
      'second one would make it unclear which reason and date count, so the system refuses it ' +
      '(BLK-03). The reason stays sensitive: the profile shows it on screen but leaves it out ' +
      'when printed, and the activity feed names the employee by code only (BLK-01, BLK-08).',
  ),
  async ({ page }) => {
    // BLK-01 (from the list screen, with its activity line), BLK-03, BLK-08 (print, activity)
    leftovers = true;
    const label = `${former!.name} (${former!.code})`;

    await step('HR adds the former employee on the list screen, with a reason', async () => {
      await page.goto(LIST);
      await openDialog(page, 'Add do-not-rehire entry');
      await chooseInDialog(page, 'Former employee', label);
      await dialog(page).getByLabel('Reason').fill(RELIST_REASON);
      await dialog(page).getByRole('button', { name: 'Create do-not-rehire entry' }).click();
      await expect(toast(page, `"${label}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(dialog(page)).toBeHidden();
    });

    await step('The list shows the new entry in force, next to the two lifted ones', async () => {
      const entries = await entriesOf(page, former!);
      await expect(entries).toHaveCount(3);
      await expect(entries.filter({ hasText: 'In force' })).toHaveCount(1);
    });

    await step('HR tries to add the same person again and is refused', async () => {
      await openDialog(page, 'Add do-not-rehire entry');
      await chooseInDialog(page, 'Former employee', label);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} fictional second reason`);
      await dialog(page).getByRole('button', { name: 'Create do-not-rehire entry' }).click();
      await expect(dialog(page).getByRole('alert')).toContainText(
        'This employee is already on the do-not-rehire list.',
        { timeout: 15_000 },
      );
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toBeHidden();
    });

    await step('Still exactly one entry is in force', async () => {
      const entries = await entriesOf(page, former!);
      await expect(entries).toHaveCount(3);
      await expect(entries.filter({ hasText: 'In force' })).toHaveCount(1);
    });

    await step('The profile shows the reason on screen, but not when printed', async () => {
      await openProfile(page, former!);
      await expect(section(page)).toContainText(RELIST_REASON);
      await page.emulateMedia({ media: 'print' });
      await expect(section(page)).toBeHidden();
      await expect(page.getByText(RELIST_REASON)).toBeHidden();
      await page.emulateMedia({ media: 'screen' });
      await expect(section(page)).toBeVisible();
    });

    await step('The activity feed names the employee by code, without the reason', async () => {
      const line = await latestActivityOf(page, former!);
      await expect(line).toContainText(`Employee ${former!.code} added to the do-not-rehire list`);
      await expect(line).toContainText('Su Myat Noe');
      await expect(activityCard(page)).not.toContainText(RELIST_REASON);
    });
  },
);

test(
  'BLK-RS-08: a candidate with the listed person’s national ID is flagged; the ID is never shown',
  flow(
    'BLK-RS-08',
    'A listed person may apply again with a new e-mail address and phone number. Recruitment can ' +
      'still notice them by their national ID, whatever the capitals (BLK-12). The national ID ' +
      'is sensitive, so it is write-only: the system uses it only for this check and never ' +
      'shows it again. The edit form starts blank, and leaving it blank keeps the stored ID ' +
      '(BLK-14). At the end the recruiter deletes the test candidate.',
  ),
  async ({ page }) => {
    // BLK-12 (by national ID), BLK-14
    const first = 'Nid';
    const last = `Check ${RUN_ID}`;
    const name = `${first} ${last}`;
    const isSave = (r: Response) =>
      r.request().method() === 'PUT' && /\/api\/candidates\/\d+$/.test(new URL(r.url()).pathname);

    /** Edits the candidate through the form; returns what the API answered to the save. */
    async function edit(fill: () => Promise<void>) {
      await rowMenu(await findOne(page, CANDIDATE_SEARCH, last), 'Edit');
      await expect(dialog(page)).toBeVisible();
      await dialogFocused(page);
      await fill();
      const saved = page.waitForResponse(isSave, { timeout: 15_000 });
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      const response = await saved;
      expect(response.ok(), `saving the candidate answered ${response.status()}`).toBe(true);
      await expect(toast(page, `Candidate "${name}" updated successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      return (await response.json()) as Record<string, unknown>;
    }

    await step('A recruiter registers the candidate with new contact details only', async () => {
      candidate = name;
      await page.goto('/recruitment/candidates');
      await openDialog(page, 'Add candidate');
      await dialog(page).getByLabel('First name').fill(first);
      await dialog(page).getByLabel('Last name').fill(last);
      await dialog(page).getByLabel('Email').fill(`nid.${runMail}@candidate.example`);
      await dialog(page).getByLabel('Phone').fill('+95 9 777 000 456');
      await dialog(page).getByRole('button', { name: 'Create candidate' }).click();
      await expect(toast(page, `Candidate "${name}" created successfully.`)).toBeVisible({
        timeout: 15_000,
      });
      await expect(await findOne(page, CANDIDATE_SEARCH, last)).not.toContainText(MATCH);
    });

    await step(
      'The recruiter adds the national ID in small letters: the flag appears',
      async () => {
        const body = await edit(() =>
          dialog(page).getByLabel('National ID (optional)').fill(NATIONAL_ID.toLowerCase()),
        );
        expect(body, 'the API never returns the national ID').not.toHaveProperty('nationalId');
        expect(body['blacklistMatch']).toBe(true);
        await expect(await findOne(page, CANDIDATE_SEARCH, last)).toContainText(MATCH);
      },
    );

    await step('Editing again, the ID field starts blank; saving keeps the stored ID', async () => {
      const body = await edit(async () => {
        await expect(dialog(page).getByLabel('National ID (optional)')).toHaveValue('');
        await dialog(page).getByLabel('Current employer').fill(`Fictional Trading ${RUN_ID}`);
      });
      expect(body).not.toHaveProperty('nationalId');
      expect(body['blacklistMatch'], 'the stored national ID still matches').toBe(true);
      await expect(await findOne(page, CANDIDATE_SEARCH, last)).toContainText(MATCH);
    });

    await step('The candidate screen never names the employee or shows a reason', async () => {
      await expect(page.getByText(former!.name)).toHaveCount(0);
      await expect(page.getByText(RELIST_REASON)).toHaveCount(0);
    });

    await step('The recruiter deletes the test candidate again', async () => {
      await rowMenu(await findOne(page, CANDIDATE_SEARCH, last), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(toast(page, `Candidate "${name}" deleted.`)).toBeVisible({ timeout: 15_000 });
      candidate = undefined;
    });
  },
);

test(
  'BLK-RS-09: a lift from an out-of-date screen is refused; the entry is lifted only once',
  flow(
    'BLK-RS-09',
    'Two HR officers may look at the same entry. Opening "Lift entry" and pressing Cancel changes ' +
      'nothing (BLK-11). If a colleague lifts the entry in another tab while HR still has the old ' +
      'screen open, HR’s lift is refused with a request to reload, so the entry is not lifted ' +
      'twice and the colleague’s reason is kept (BLK-06). The activity feed records the lift by ' +
      'employee code, without the reason (BLK-05). Nothing of the run stays in force.',
  ),
  async ({ page }) => {
    // BLK-06 (stale row version), BLK-11 (Cancel on Lift), BLK-04 (lift reason limit), BLK-05
    const colleagueReason = `${RUN_ID} fictional lift reason: lifted in another tab`;
    const staleReason = `${RUN_ID} fictional lift reason: from the out-of-date screen`;
    const inForce = async () => (await entriesOf(page, former!)).filter({ hasText: 'In force' });

    await step(
      'HR opens "Lift entry" on the list and cancels: the entry stays in force',
      async () => {
        await rowMenu(await inForce(), 'Lift entry');
        await dialogFocused(page);
        await expect(dialog(page)).toContainText('Lift do-not-rehire entry?');
        await expect(dialog(page).getByLabel('Reason for lifting')).toHaveAttribute(
          'maxlength',
          '500',
        );
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog(page)).toBeHidden();
        await expect(await inForce()).toHaveCount(1);
      },
    );

    await step('HR starts lifting it again and types a reason', async () => {
      await rowMenu(await inForce(), 'Lift entry');
      await dialogFocused(page);
      await dialog(page).getByLabel('Reason for lifting').fill(staleReason);
    });

    await step('Meanwhile a colleague lifts the same entry from the profile', async () => {
      const other = await page.context().newPage();
      await blockWebFonts(other);
      await liftFromProfile(other, former!, colleagueReason);
      await other.close();
    });

    await step('HR confirms on the out-of-date screen and is asked to reload', async () => {
      await page.bringToFront();
      await dialog(page).getByRole('button', { name: 'Lift entry' }).click();
      await expect(toast(page, /changed or deleted by someone else/)).toBeVisible({
        timeout: 15_000,
      });
    });

    await step('The entry was lifted once, with the colleague’s reason', async () => {
      const entries = await entriesOf(page, former!);
      await expect(entries).toHaveCount(3);
      await expect(entries.filter({ hasText: 'In force' })).toHaveCount(0);
      const details: string[] = [];
      for (let i = 0; i < 3; i++) {
        await openRow(entries.nth(i));
        await expect(dialog(page)).toContainText('do-not-rehire entry details');
        details.push(await dialog(page).innerText());
        await dialog(page)
          .locator('mat-dialog-actions')
          .getByRole('button', { name: 'Close' })
          .click();
        await expect(dialog(page)).toBeHidden();
      }
      const relisted = details.filter((text) => text.includes(RELIST_REASON));
      expect(relisted).toHaveLength(1);
      expect(relisted[0]).toContain(colleagueReason);
      expect(details.join('\n')).not.toContain(staleReason);
    });

    await step('The activity feed records the lift by code, without the reason', async () => {
      const line = await latestActivityOf(page, former!);
      await expect(line).toContainText(
        `Employee ${former!.code} removed from the do-not-rehire list`,
      );
      await expect(activityCard(page)).not.toContainText(colleagueReason);
    });
    leftovers = false;
  },
);
