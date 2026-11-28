import { APIRequestContext, expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  flow,
  loaded,
  openDialog,
  requireWrites,
  RUN_ID,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Leave setup flows on the real system (UI → API → local database), signed in as Su Myat Noe
 * (EMP002, HR Administrator): leave types (what kinds of leave exist and their rules) and leave
 * policies (how many days a group of employees gets). Every test creates its own leave type, named
 * and coded with the run id, and its own policies, and deletes them again. The seeded types and
 * policies are only read, so no employee's balance changes; while a test type exists it is only
 * offered to the employees it fits.
 *
 * Nothing stays in the database apart from app.ActivityLog entries. A safety net (afterAll)
 * deletes this run's policies and types through the API when a test stopped half-way.
 *
 * The screens: Leave Types and Leave Policies are lists whose rows open a details dialog, where
 * Edit and Delete sit; add and edit happen in a dialog with a live preview.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 4.1 (LV-E01 to LV-E05).
 */

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

/** Codes are at most 6 capital letters and digits: Z + the last 5 characters of the run id. */
const code = (prefix: string) => `${prefix}${RUN_ID.slice(-5)}`;
const STUDY = { code: code('Z'), name: `RS Study ${RUN_ID}` };
const PLAN = { code: code('Y'), name: `RS Plan ${RUN_ID}` };

const typeRows = (page: Page) => page.locator('tr.type-row');
const policyRows = (page: Page) => page.locator('tr.policy-row');
const TYPE_SEARCH = 'Search by code or name';
const POLICY_SEARCH = 'Search by policy name';

// ---- Safety net ----------------------------------------------------------------------------

let leftovers = false;

/** Deletes this run's policies, then its types, through the API. Returns what stayed. */
async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  interface Row {
    id: number;
    name: string;
    rowVersion: string;
    leaveTypeId?: number;
  }
  const left: string[] = [];
  const types = ((await (await api.get('/api/leave-types')).json()) as Row[]).filter((t) =>
    t.name.includes(RUN_ID),
  );
  const policies = (await (await api.get('/api/leave-policies')).json()) as Row[];
  for (const policy of policies.filter((p) => types.some((t) => t.id === p.leaveTypeId))) {
    const deleted = await api.delete(`/api/leave-policies/${policy.id}`, {
      data: { rowVersion: policy.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`policy ${policy.name}`);
  }
  for (const type of types) {
    const deleted = await api.delete(`/api/leave-types/${type.id}`, {
      data: { rowVersion: type.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`type ${type.name}`);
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
  if (left.length) console.warn(`Leave setup records of ${RUN_ID} left behind:`, left);
});

// ---- Helpers -------------------------------------------------------------------------------

async function openTypes(page: Page) {
  await page.goto('/leave/types');
  await loaded(page);
  await expect(typeRows(page).first()).toBeVisible({ timeout: 15_000 });
}

async function openPolicies(page: Page) {
  await page.goto('/leave/policies');
  await loaded(page);
  await expect(policyRows(page).first()).toBeVisible({ timeout: 15_000 });
}

/** Searches the leave types and returns the one row holding `text`. */
async function typeRow(page: Page, text: string) {
  await page.getByRole('searchbox', { name: TYPE_SEARCH }).fill(text);
  const row = typeRows(page).filter({ hasText: text });
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return row;
}

async function policyRow(page: Page, name: string) {
  await page.getByRole('searchbox', { name: POLICY_SEARCH }).fill(name);
  const row = policyRows(page).filter({ hasText: name });
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return row;
}

/** Opens a row's details dialog. */
async function openDetails(page: Page, row: ReturnType<typeof typeRows>) {
  await row.click();
  await expect(dialog(page)).toBeVisible();
  await dialogFocused(page);
}

/** Creates a plain leave type of 10 days a year for everyone. */
async function createType(page: Page, type: { code: string; name: string }) {
  await openTypes(page);
  await openDialog(page, 'Add leave type');
  await dialog(page).getByLabel('Code').fill(type.code);
  await dialog(page).getByLabel('Leave type name').fill(type.name);
  await dialog(page).getByLabel('Days per year').fill('10');
  await dialog(page).getByLabel('Longest single request').fill('5');
  await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
  await expect(page.getByText(`Leave type "${type.name}" created successfully.`)).toBeVisible();
}

/** Deletes a leave type from its details; with `cancelFirst`, Cancel keeps it the first time. */
async function deleteType(page: Page, name: string, cancelFirst = false) {
  await openTypes(page);
  if (cancelFirst) {
    await openDetails(page, await typeRow(page, name));
    await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(alertDialog(page)).toHaveCount(0);
    await expect(await typeRow(page, name)).toBeVisible();
  }
  await openDetails(page, await typeRow(page, name));
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
}

// ---- Tests ---------------------------------------------------------------------------------

test(
  'LVS-RS-01: a leave type is checked, created, edited, refused as a duplicate and deleted',
  flow(
    'LVS-RS-01',
    'HR defines the kinds of leave employees can ask for. A type has a short unique code, the ' +
      'days it gives each year, the longest single request (never more than the year) and, if ' +
      'unused days carry over, how many (never more than the year either). It can be limited to ' +
      'women or men. A type employees have already used cannot be deleted, because their ' +
      'requests must keep it; an unused type is deleted after HR confirms.',
  ),
  async ({ page }) => {
    // LV-E03 (read only: the action is not offered, nothing is sent)
    await step('Annual leave has applications, so its details offer no Delete', async () => {
      await openTypes(page);
      await openDetails(page, await typeRow(page, 'Annual leave'));
      await expect(
        dialog(page).getByRole('button', { name: /^View \d+ application/ }),
      ).toBeVisible();
      await expect(dialog(page).getByRole('button', { name: 'Delete', exact: true })).toHaveCount(
        0,
      );
      await dialog(page)
        .locator('mat-dialog-actions')
        .getByRole('button', { name: 'Close' })
        .click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('HR presses Create on the empty form and is told the code is missing', async () => {
      await page.getByRole('searchbox', { name: TYPE_SEARCH }).fill('');
      await openDialog(page, 'Add leave type');
      await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
      await expect(dialog(page).getByText('Code is required.')).toBeVisible();
    });

    await step('A single request longer than the year is refused', async () => {
      await dialog(page).getByLabel('Code').fill(STUDY.code);
      await dialog(page).getByLabel('Leave type name').fill(STUDY.name);
      await dialog(page).getByLabel('Days per year').fill('12');
      await dialog(page).getByLabel('Longest single request').fill('20');
      await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
      await expect(dialog(page).getByText('Can’t be more than the days per year.')).toBeVisible();
      await dialog(page).getByLabel('Longest single request').fill('5');
    });

    await step('Carrying over more than the year is refused', async () => {
      await expect(dialog(page).getByLabel('Carry forward up to')).toHaveCount(0);
      await dialog(page).getByRole('switch', { name: 'Carry forward unused days' }).click();
      await dialog(page).getByLabel('Carry forward up to').fill('40');
      await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
      await expect(dialog(page).getByText('Can’t be more than the days per year.')).toBeVisible();
      await dialog(page).getByLabel('Carry forward up to').fill('3');
    });

    // LV-E01
    await step(`HR limits "${STUDY.name}" to women and creates it`, async () => {
      leftovers = true;
      await dialog(page).getByRole('radio', { name: 'Women only' }).click();
      await expect(dialog(page).locator('.preview')).toContainText('Carry forward 3 days');
      await expect(dialog(page).locator('.preview')).toContainText('Women only');
      await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
      await expect(
        page.getByText(`Leave type "${STUDY.name}" created successfully.`),
      ).toBeVisible();
      await expect(await typeRow(page, STUDY.name)).toContainText('Carry forward 3 days');
    });

    await step('HR changes the days to 15; the code can no longer be changed', async () => {
      await openDetails(page, await typeRow(page, STUDY.name));
      await dialog(page).getByRole('button', { name: 'Edit leave type' }).click();
      await dialogFocused(page);
      await expect(dialog(page).getByLabel('Code')).toBeDisabled();
      await dialog(page).getByLabel('Days per year').fill('15');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(
        page.getByText(`Leave type "${STUDY.name}" updated successfully.`),
      ).toBeVisible();
      await expect(await typeRow(page, STUDY.name)).toContainText('15');
    });

    // LV-E02
    await step('A second type with the code AL of Annual leave is refused', async () => {
      await page.getByRole('searchbox', { name: TYPE_SEARCH }).fill('');
      await openDialog(page, 'Add leave type');
      await dialog(page).getByLabel('Code').fill('AL');
      await dialog(page).getByLabel('Leave type name').fill(`RS Copy ${RUN_ID}`);
      await dialog(page).getByLabel('Days per year').fill('5');
      await dialog(page).getByLabel('Longest single request').fill('5');
      await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
      await expect(
        dialog(page)
          .getByText(/already exists/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step(`HR deletes "${STUDY.name}": Cancel keeps it, confirming removes it`, async () => {
      await deleteType(page, STUDY.name, true);
      await expect(page.getByText(`Leave type "${STUDY.name}" deleted.`)).toBeVisible();
      await page.getByRole('searchbox', { name: TYPE_SEARCH }).fill(STUDY.name);
      await expect(typeRows(page).filter({ hasText: STUDY.name })).toHaveCount(0);
      leftovers = false;
    });
  },
);

test(
  'LVS-RS-02: one active policy per group; a leave type with policies cannot be deleted',
  flow(
    'LVS-RS-02',
    'A leave policy gives a group of employees (a job grade, an employment type, or everyone) ' +
      'their own number of days for one leave type. Each group has at most one active policy, ' +
      'or an employee could get two different amounts: the form names the clashing policy and ' +
      'does not save. A different group is a different policy. A leave type that policies use ' +
      'cannot be deleted; once its policies are deleted, it can.',
  ),
  async ({ page }) => {
    const policies: string[] = [];
    const created = /Leave policy "(.+)" created successfully\./;

    await step(`HR creates the leave type "${PLAN.name}" (set-up)`, async () => {
      leftovers = true;
      await createType(page, PLAN);
    });

    await step('HR gives everyone 10 days of it with a base policy', async () => {
      await openPolicies(page);
      await openDialog(page, 'Add leave policy');
      await dialog(page).getByRole('radio', { name: PLAN.name }).click();
      await dialog(page).getByLabel('Days per year').fill('10');
      await dialog(page).getByRole('button', { name: 'Create policy' }).click();
      const toast = page.getByText(created);
      await expect(toast).toBeVisible();
      policies.push(created.exec(await toast.innerText())![1]);
      expect(policies[0]).toContain('all staff');
      // The list reloads after a save; the next form checks clashes against the reloaded list.
      await policyRow(page, policies[0]);
      await page.getByRole('searchbox', { name: POLICY_SEARCH }).fill('');
    });

    // LV-E05
    await step('A second policy for the same group is refused before saving', async () => {
      await openDialog(page, 'Add leave policy');
      await dialog(page).getByRole('radio', { name: PLAN.name }).click();
      await dialog(page).getByLabel('Days per year').fill('12');
      await expect(
        dialog(page).getByText(`A policy for exactly this group already exists: ${policies[0]}`),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Create policy' }).click();
      await expect(dialog(page)).toBeVisible();
    });

    await step('Part-time staff are another group, so their policy is created', async () => {
      await chooseInDialog(page, 'Employment type', 'Part-time');
      await expect(dialog(page).getByText(/already exists:/)).toHaveCount(0);
      await dialog(page).getByRole('button', { name: 'Create policy' }).click();
      // The first policy's message may still be on screen: wait for this one by its group.
      const toast = page.getByText(/Leave policy ".+part-time staff" created successfully\./);
      await expect(toast).toBeVisible();
      policies.push(created.exec(await toast.innerText())![1]);
    });

    // LV-E03 with policies
    await step(`"${PLAN.name}" cannot be deleted while its two policies use it`, async () => {
      await deleteType(page, PLAN.name);
      await expect(
        page.getByText(/cannot be deleted because it is used by 2 polic/).first(),
      ).toBeVisible();
      await expect(await typeRow(page, PLAN.name)).toBeVisible();
    });

    await step('HR deletes the two policies after confirming', async () => {
      await openPolicies(page);
      for (const name of policies) {
        const row = await policyRow(page, name);
        await row.click();
        await expect(dialog(page)).toBeVisible();
        await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
        await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
        await expect(page.getByText(`Leave policy "${name}" deleted.`)).toBeVisible();
        await expect(policyRows(page).filter({ hasText: name })).toHaveCount(0);
      }
    });

    await step(`Now nothing uses "${PLAN.name}", so HR deletes it`, async () => {
      await deleteType(page, PLAN.name);
      await expect(page.getByText(`Leave type "${PLAN.name}" deleted.`)).toBeVisible();
      leftovers = false;
    });
  },
);
