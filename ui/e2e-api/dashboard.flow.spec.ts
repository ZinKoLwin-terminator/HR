import { APIRequestContext, expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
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
 * Dashboard, activity feed and notifications on the real system (UI → API → local database),
 * signed in as Su Myat Noe (EMP002, HR Administrator).
 *
 * DSH-RS-01 only reads: the key figures are compared with the records they count. DSH-RS-02
 * makes one harmless change of its own (a leave type named with the run id, created and deleted)
 * to show that every saved change lands in the activity feed, that a refused change writes
 * nothing, and that changes add no notifications. It never marks a notification read (that
 * cannot be undone) and never approves leave from the dashboard (an Undo missed by a slow run
 * would decide a seeded request for good).
 *
 * What stays in the database: the two activity entries of DSH-RS-02 (the feed is append-only).
 * A safety net (afterAll) deletes the leave type through the API when the test stopped half-way.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 12 (DSH-..).
 */

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

const TYPE = { code: `D${RUN_ID.slice(-5)}`, name: `RS Dash ${RUN_ID}` };
const ME = 'Su Myat Noe';
const LEAVERS = ['Resigned', 'Terminated'];

interface Summary {
  headcount: { total: number; active: number; probation: number; newThisMonth: number };
  attendanceToday: { scheduled: number; present: number; late: number; halfDay: number };
  pendingLeaveApprovals: number;
}

/** The `total` of a paged API list (page size 1: only the count is needed). */
async function totalOf(api: APIRequestContext, path: string, params: Record<string, string> = {}) {
  const response = await api.get(path, { params: { ...params, pageIndex: 0, pageSize: 1 } });
  expect(response.ok(), `GET ${path}`).toBe(true);
  return ((await response.json()) as { total: number }).total;
}

// ---- Safety net ----------------------------------------------------------------------------

let leftovers = false;

test.afterAll(async ({ playwright }, testInfo) => {
  if (!leftovers) return;
  const api = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: SESSION_FILE,
  });
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const types = (await (await api.get('/api/leave-types')).json()) as {
    id: number;
    name: string;
    rowVersion: string;
  }[];
  for (const type of types.filter((t) => t.name.includes(RUN_ID))) {
    const deleted = await api.delete(`/api/leave-types/${type.id}`, {
      data: { rowVersion: type.rowVersion },
      headers: { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') },
    });
    if (!deleted.ok()) console.warn(`Leave type ${type.name} of ${RUN_ID} left behind.`);
  }
  await api.dispose();
});

// ---- Helpers -------------------------------------------------------------------------------

async function openDashboard(page: Page) {
  await page.goto('/dashboard');
  await expect(page.getByRole('region', { name: 'Key figures' })).toBeVisible({ timeout: 15_000 });
  await loaded(page);
}

/** The value of one key figure, by the start of its label ("Employees", "New joiners", ...). */
const figure = (page: Page, label: string | RegExp) =>
  page
    .getByRole('region', { name: 'Key figures' })
    .locator('.kpi')
    .filter({ has: page.locator('.kpi__label', { hasText: label }) })
    .locator('.kpi__value');

const activityCard = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recent activity' }) });

/** Opens the leave types list and returns the row of `name` after a search. */
async function typeRow(page: Page, name: string) {
  await page.goto('/leave/types');
  await loaded(page);
  await page.getByRole('searchbox', { name: 'Search by code or name' }).fill(name);
  const row = page.locator('tr.type-row').filter({ hasText: name });
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return row;
}

// ---- Tests ---------------------------------------------------------------------------------

test(
  'DSH-RS-01: the key figures count the records behind them',
  flow(
    'DSH-RS-01',
    'The dashboard is the first screen HR sees each morning. Its key figures must agree with the ' +
      'records: "Employees" counts everyone who still works here (not Resigned or Terminated), ' +
      'present today counts on-time, late and half-day arrivals against those due, and the leave ' +
      'requests waiting for a decision are the submitted ones. Each figure links to its screen.',
  ),
  async ({ page }) => {
    let summary: Summary;

    // DSH-01, DSH-29
    await step('"Employees" equals the employees who have not left', async () => {
      summary = (await (await page.request.get('/api/dashboard/summary')).json()) as Summary;
      const all: { employmentStatus: string }[] = [];
      for (let pageIndex = 0; ; pageIndex++) {
        const response = await page.request.get('/api/employees/query', {
          params: { pageIndex, pageSize: 200 },
        });
        const body = (await response.json()) as {
          items: { employmentStatus: string }[];
          total: number;
        };
        all.push(...body.items);
        if (body.items.length === 0 || all.length >= body.total) break;
      }
      const current = all.filter((e) => !LEAVERS.includes(e.employmentStatus)).length;
      expect(summary.headcount.total, 'the API counts the same people').toBe(current);
      await openDashboard(page);
      await expect(figure(page, /^Employees$/)).toHaveText(String(current));
      await expect(figure(page, 'New joiners')).toHaveText(String(summary.headcount.newThisMonth));
    });

    // DSH-04, DSH-30
    await step('Present today = on time + late + half day, out of those due', async () => {
      const a = summary.attendanceToday;
      await expect(figure(page, /^Present, /)).toContainText(
        `${a.present + a.late + a.halfDay} / ${a.scheduled} due`,
      );
    });

    // DSH-03, DSH-32
    await step('The leave requests waiting for a decision are the submitted ones', async () => {
      const submitted = await totalOf(page.request, '/api/leave-applications/query', {
        status: 'Submitted',
      });
      expect(summary.pendingLeaveApprovals).toBe(submitted);
    });

    // DSH-12
    await step('The Employees figure opens the employee list', async () => {
      await page
        .getByRole('region', { name: 'Key figures' })
        .getByRole('link', { name: /Employees/ })
        .click();
      await expect(page).toHaveURL(/\/employees\/list$/);
    });
  },
);

test(
  'DSH-RS-02: every saved change is in the activity feed; refused changes and notifications are not',
  flow(
    'DSH-RS-02',
    'The activity feed is the audit trail of the HR system: every saved change writes one entry ' +
      'naming the record and who changed it, in the same save as the change, and no entry can be ' +
      'edited or removed. A change the system refuses writes nothing. HR changes do not create ' +
      'notifications. HR creates a leave type, tries a duplicate that is refused, and deletes the ' +
      'leave type again; the dashboard shows both saved changes with HR as the actor.',
  ),
  async ({ page }) => {
    const api = page.request;
    let activityBefore = 0;
    let notificationsBefore = 0;

    await step('The activity and notification counts before the changes', async () => {
      activityBefore = await totalOf(api, '/api/activity/query');
      notificationsBefore = await totalOf(api, '/api/notifications/query');
    });

    // DSH-08, DSH-13
    await step(`HR creates the leave type "${TYPE.name}"`, async () => {
      leftovers = true;
      await typeRow(page, 'Annual leave');
      await page.getByRole('searchbox', { name: 'Search by code or name' }).fill('');
      await openDialog(page, 'Add leave type');
      await dialog(page).getByLabel('Code').fill(TYPE.code);
      await dialog(page).getByLabel('Leave type name').fill(TYPE.name);
      await dialog(page).getByLabel('Days per year').fill('5');
      await dialog(page).getByLabel('Longest single request').fill('5');
      await dialog(page).getByRole('button', { name: 'Create leave type' }).click();
      await expect(page.getByText(`Leave type "${TYPE.name}" created successfully.`)).toBeVisible();
    });

    await step('The dashboard lists the change at once, with HR as the actor', async () => {
      await openDashboard(page);
      const entry = activityCard(page)
        .locator('li')
        .filter({ hasText: `"${TYPE.name}" created` });
      await expect(entry).toHaveCount(1);
      await expect(entry).toContainText(ME);
    });

    // DSH-17
    await step('A duplicate code is refused and writes no activity', async () => {
      await typeRow(page, 'Annual leave');
      await page.getByRole('searchbox', { name: 'Search by code or name' }).fill('');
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
      expect(await totalOf(api, '/api/activity/query')).toBe(activityBefore + 1);
    });

    await step(`HR deletes "${TYPE.name}"; the deletion is listed too`, async () => {
      await (await typeRow(page, TYPE.name)).click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Leave type "${TYPE.name}" deleted.`)).toBeVisible();
      leftovers = false;
      await openDashboard(page);
      await expect(
        activityCard(page)
          .locator('li')
          .filter({ hasText: `"${TYPE.name}" deleted` }),
      ).toContainText(ME);
      expect(await totalOf(api, '/api/activity/query')).toBe(activityBefore + 2);
    });

    // DSH-11, DSH-23
    await step('No notification was added, and the feed offers no edit or delete', async () => {
      expect(await totalOf(api, '/api/notifications/query')).toBe(notificationsBefore);
      await expect(activityCard(page).getByRole('button')).toHaveCount(0);
    });
  },
);
