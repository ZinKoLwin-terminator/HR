import { APIRequestContext, expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  chooseOption,
  dialog,
  dialogFocused,
  findRow,
  flow,
  futureWeekdays,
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
 * DSH-RS-03 submits a leave request of its own (a casual leave day of next year, reason with the
 * run id) to move the "waiting" count and the feed, opens the dashboard's reject prompt only to
 * show that an empty reason is refused (it is cancelled; the test proves nothing was sent), and
 * withdraws its request again. DSH-RS-04 and DSH-RS-05 only read: the notification bell against
 * the API, and the activity feed's filters and refusals.
 *
 * What stays in the database: the two activity entries of DSH-RS-02 (the feed is append-only), and
 * the withdrawn (Cancelled) application of DSH-RS-03 with its three entries. A safety net
 * (afterAll) deletes the leave type and withdraws or deletes the application through the API when
 * a test stopped half-way.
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

/** True while DSH-RS-03's leave request may still be a draft or waiting in the approvers' queue. */
let applicationOpen = false;

test.afterAll(async ({ playwright }, testInfo) => {
  if (!applicationOpen) return;
  const api = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: SESSION_FILE,
  });
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const found = (await (
    await api.get('/api/leave-applications/query', { params: { search: RUN_ID, pageSize: 100 } })
  ).json()) as {
    items: {
      id: number;
      applicationNo: string;
      status: string;
      reason?: string;
      rowVersion: string;
    }[];
  };
  for (const a of found.items.filter((i) => i.reason?.includes(RUN_ID))) {
    const done =
      a.status === 'Draft'
        ? await api.delete(`/api/leave-applications/${a.id}`, {
            data: { rowVersion: a.rowVersion },
            headers,
          })
        : a.status === 'Submitted'
          ? await api.post(`/api/leave-applications/${a.id}/cancel`, {
              data: { rowVersion: a.rowVersion, remarks: `${RUN_ID} safety net` },
              headers,
            })
          : undefined;
    if (done && !done.ok())
      console.warn(`Leave request ${a.applicationNo} of ${RUN_ID} left open.`);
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

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const LEAVE_TYPE = /^Casual leave/i;
const SEARCH = /Search by name/;

interface Activity {
  id: number;
  category: string;
  message: string;
  actor: string;
  timestamp: string;
}

interface PendingLeave {
  id: number;
  employeeName: string;
  startDate: string;
}

const pendingCard = (page: Page) => page.locator('app-pending-leaves-card');
/** The "N waiting for you" line of the leave card. */
const waitingLine = (page: Page) => pendingCard(page).locator('.card__header p');
const waiting = (n: number) => (n > 0 ? `${n} waiting for you` : 'Nothing waiting');

/** The X-XSRF-TOKEN header the API wants on every call that changes data. */
async function xsrf(page: Page) {
  const token = (await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value;
  return { 'X-XSRF-TOKEN': decodeURIComponent(token ?? '') };
}

/** Records every call that would change data, so a step can show that nothing was sent. */
function trackWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/') && r.method() !== 'GET') writes.push(`${r.method()} ${r.url()}`);
  });
  return writes;
}

async function activityPage(api: APIRequestContext, params: Record<string, string | number>) {
  const response = await api.get('/api/activity/query', { params });
  expect(response.ok(), `GET /api/activity/query ${JSON.stringify(params)}`).toBe(true);
  return (await response.json()) as { items: Activity[]; total: number };
}

const times = (items: Activity[]) => items.map((a) => Date.parse(a.timestamp));

/**
 * Records a one-day casual leave draft on the first free weekday of next year (skipping holidays
 * and days the employee already has leave on) and returns its application number.
 */
async function draftLeave(page: Page, reason: string): Promise<string> {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', EMPLOYEE);
  await dialog(page).getByRole('radio', { name: LEAVE_TYPE }).click();
  await dialog(page).getByLabel('Reason').fill(reason);

  const days = dialog(page).locator('.summary strong');
  const offDay = dialog(page)
    .getByText(/weekend or holiday/)
    .first();
  const refused = dialog(page).locator('.banner');
  const saved = page.getByText(/LV-\d{4}-\d{4} saved as a draft\./);

  for (const date of futureWeekdays()) {
    await dialog(page).getByLabel('First day').fill(date);
    await dialog(page).getByLabel('Last day').fill(date);
    await expect(refused).toHaveCount(0);
    await expect(days.or(offDay)).toBeVisible();
    if (!(await days.isVisible()) || (await days.innerText()).trim() !== '1') continue; // a holiday
    await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
    await expect(saved.or(refused)).toBeVisible({ timeout: 15_000 });
    if (await saved.isVisible()) {
      applicationOpen = true;
      return /LV-\d{4}-\d{4}/.exec(await saved.innerText())![0];
    } // otherwise the employee already has leave on this date
  }
  throw new Error(`No free weekday found for ${EMPLOYEE} next year.`);
}

/**
 * Finds the application in the list and opens its details. The list opens on today's leave (its
 * Leave dates filter); the application lies next year, so the list is switched to All dates.
 */
async function openApplication(page: Page, applicationNo: string) {
  const leaveDates = page.getByRole('combobox', { name: 'Leave dates', exact: true });
  await loaded(page);
  if ((await leaveDates.innerText()).trim() !== 'All dates') {
    await chooseOption(leaveDates, 'All dates');
  }
  await expect(leaveDates).toHaveText('All dates');
  const row = await findRow(page, SEARCH, applicationNo);
  await row.click();
  await expect(dialog(page)).toContainText(applicationNo);
  await dialogFocused(page);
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

test(
  'DSH-RS-03: a submitted leave request waits on the dashboard until it is withdrawn',
  flow(
    'DSH-RS-03',
    'The dashboard tells HR how many leave requests wait for a decision and lists the five that ' +
      'start first (DSH-03, DSH-32). HR records a leave request for an employee and submits it: ' +
      'the waiting count rises by one, and the activity feed records the draft and the ' +
      'submission with HR as the actor (DSH-15, DSH-09). Rejecting from the dashboard needs a ' +
      'reason the employee will read, so an empty reason is refused, and cancelling the prompt ' +
      'sends nothing (DSH-43). When HR withdraws the request after confirming, it leaves the ' +
      'count and the feed records the withdrawal; the feed reads newest first, or oldest first ' +
      'on request (DSH-21).',
  ),
  async ({ page }) => {
    test.slow();
    const api = page.request;
    let before = 0;
    let newestBefore = 0;
    let no = '';

    // DSH-03, DSH-32
    await step('The leave card lists the five requests that start first', async () => {
      newestBefore = (await activityPage(api, { pageIndex: 0, pageSize: 1 })).items[0]?.id ?? 0;
      const summary = (await (await api.get('/api/dashboard/summary')).json()) as {
        pendingLeaveApprovals: number;
        pendingLeaves: PendingLeave[];
      };
      before = summary.pendingLeaveApprovals;
      const listed = summary.pendingLeaves;
      expect(listed.length, 'at most five are listed').toBe(Math.min(before, 5));
      const starts = listed.map((l) => l.startDate);
      expect(starts, 'earliest start first').toEqual([...starts].sort());

      await openDashboard(page);
      await expect(waitingLine(page)).toHaveText(waiting(before));
      const cardRows = pendingCard(page).locator('li.row');
      await expect(cardRows).toHaveCount(listed.length);
      for (const [i, item] of listed.entries()) {
        await expect(cardRows.nth(i)).toContainText(item.employeeName);
      }
    });

    await step(`HR records a casual leave day for ${EMPLOYEE} and submits it`, async () => {
      no = await draftLeave(page, `${RUN_ID} dashboard flow`);
      const row = await openApplication(page, no);
      await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
      const confirm = dialog(page).filter({ hasText: 'Submit for approval?' });
      await confirm.getByRole('button', { name: 'Submit', exact: true }).click();
      await expect(page.getByText(`${no} submitted for approval.`)).toBeVisible();
      await expect(row).toContainText('Waiting');
    });

    // DSH-03, DSH-15, DSH-09
    await step('The dashboard counts one more waiting request and lists both changes', async () => {
      const submitted = await totalOf(api, '/api/leave-applications/query', {
        status: 'Submitted',
      });
      expect(submitted, 'one more Submitted application').toBe(before + 1);
      await openDashboard(page);
      await expect(waitingLine(page)).toHaveText(waiting(before + 1));
      const feed = activityCard(page).locator('li');
      await expect(feed.filter({ hasText: `Leave application "${no}" created` })).toContainText(ME);
      await expect(feed.filter({ hasText: `${no} submitted for approval` })).toContainText(ME);
    });

    // DSH-43
    await step(
      'Rejecting from the dashboard needs a reason; cancelling sends nothing',
      async () => {
        const writes = trackWrites(page);
        const reject = pendingCard(page)
          .getByRole('button', { name: /^Reject leave for / })
          .first();
        const who = ((await reject.getAttribute('aria-label')) ?? '').replace(
          'Reject leave for ',
          '',
        );
        await reject.click();
        await dialogFocused(page);
        await expect(alertDialog(page)).toContainText(`Reject leave for ${who}?`);
        await alertDialog(page).getByRole('button', { name: 'Reject', exact: true }).click();
        await expect(alertDialog(page).getByText('Reason is required.')).toBeVisible();
        await alertDialog(page).getByRole('button', { name: 'Cancel' }).click();
        await expect(alertDialog(page)).toHaveCount(0);
        await expect(waitingLine(page)).toHaveText(waiting(before + 1));
        await expect(
          pendingCard(page)
            .getByRole('button', { name: `Reject leave for ${who}` })
            .first(),
        ).toBeVisible();
        expect(writes, 'no decision was sent').toEqual([]);
      },
    );

    await step(`HR withdraws the request after confirming; it leaves the count`, async () => {
      await page.goto('/leave/applications');
      const row = await openApplication(page, no);
      await expect(row).toContainText('Waiting');
      await dialog(page).getByRole('button', { name: 'Withdraw request' }).click();
      await dialogFocused(page);
      await expect(alertDialog(page)).toContainText('Withdraw this request?');
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} clean-up`);
      await alertDialog(page).getByRole('button', { name: 'Withdraw request' }).click();
      await expect(page.getByText(`${no} withdrawn.`)).toBeVisible();
      await expect(row).toContainText('Cancelled');
      applicationOpen = false;

      await openDashboard(page);
      await expect(waitingLine(page)).toHaveText(waiting(before));
      await expect(
        activityCard(page)
          .locator('li')
          .filter({ hasText: `${no} cancelled` }),
      ).toContainText(ME);
    });

    // DSH-15, DSH-18, DSH-21
    await step('The feed holds the three leave entries, newest first or oldest first', async () => {
      const ofRun = (items: Activity[]) => items.filter((a) => a.id > newestBefore);
      const newest = ofRun((await activityPage(api, { search: no, pageSize: 20 })).items);
      expect(newest.map((a) => a.message)).toEqual([
        `${no} cancelled`,
        `${no} submitted for approval`,
        `Leave application "${no}" created`,
      ]);
      for (const entry of newest) {
        expect(entry.category).toBe('leave');
        expect(entry.actor).toContain(ME);
      }
      const oldest = ofRun(
        (await activityPage(api, { search: no, sort: 'timestamp:asc', pageSize: 20 })).items,
      );
      expect(oldest.map((a) => a.id)).toEqual(newest.map((a) => a.id).reverse());
    });
  },
);

test(
  'DSH-RS-04: the notification bell shows what the API holds for HR, and opening it reads nothing',
  flow(
    'DSH-RS-04',
    'The bell in the header lists the notifications of the signed-in user plus the broadcasts, ' +
      'newest first, and its badge counts the unread ones (DSH-24, DSH-10). Only opening a ' +
      'notification marks it read, and that cannot be undone, so this flow only looks. A ' +
      'notification the user cannot see is answered "not found", exactly like a missing one, and ' +
      'nothing is shown without a session (DSH-27, DSH-24).',
  ),
  async ({ page, playwright }, testInfo) => {
    const api = page.request;
    let all: { id: number; title: string; read: boolean; timestamp: string }[] = [];
    let unread = 0;

    // DSH-24
    await step('The API lists the notifications newest first', async () => {
      const response = await api.get('/api/notifications/query', {
        params: { pageIndex: 0, pageSize: 200 },
      });
      expect(response.ok()).toBe(true);
      all = ((await response.json()) as { items: typeof all }).items;
      const stamps = all.map((n) => Date.parse(n.timestamp));
      expect(stamps, 'newest first').toEqual([...stamps].sort((a, b) => b - a));
      unread = await totalOf(api, '/api/notifications/query', { unreadOnly: 'true' });
      expect(all.filter((n) => !n.read).length, 'unreadOnly returns the unread ones').toBe(unread);
    });

    // DSH-10, DSH-24
    await step(
      'The bell counts the unread ones and lists them all, without reading any',
      async () => {
        const writes = trackWrites(page);
        await openDashboard(page);
        const bell = page.getByRole('button', { name: /^Notifications, \d+ unread$/ });
        await expect(bell).toHaveAttribute('aria-label', `Notifications, ${unread} unread`);
        await bell.click();
        const menu = page.getByRole('menu');
        await expect(menu.getByRole('menuitem')).toHaveCount(all.length);
        await expect(menu.locator('.notification.unread')).toHaveCount(unread);
        if (all.length > 0) {
          await expect(menu.getByRole('menuitem').first()).toContainText(all[0].title);
        }
        await expect(menu.getByRole('button', { name: 'Mark all as read' })).toHaveCount(
          unread > 0 ? 1 : 0,
        );
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
        expect(writes, 'opening the bell sends nothing').toEqual([]);
        expect(await totalOf(api, '/api/notifications/query', { unreadOnly: 'true' })).toBe(unread);
      },
    );

    // DSH-27
    await step('Reading a notification HR cannot see is answered "not found"', async () => {
      const id = Math.max(0, ...all.map((n) => n.id)) + 1_000_000;
      const response = await api.post(`/api/notifications/${id}/read`, {
        headers: await xsrf(page),
      });
      expect(response.status()).toBe(404);
      expect(((await response.json()) as { detail: string }).detail).toBe(
        `Notification #${id} was not found.`,
      );
      expect(await totalOf(api, '/api/notifications/query', { unreadOnly: 'true' })).toBe(unread);
    });

    // DSH-24
    await step('Without a session the API shows no notification', async () => {
      // The test runner gives a new request context the project's saved session unless told not to.
      const anonymous = await playwright.request.newContext({
        baseURL: testInfo.project.use.baseURL,
        storageState: { cookies: [], origins: [] },
      });
      const response = await anonymous.get('/api/notifications/query');
      expect(response.status()).toBe(401);
      await anonymous.dispose();
    });
  },
);

test(
  'DSH-RS-05: the activity feed can be filtered and sorted, but never changed',
  flow(
    'DSH-RS-05',
    'The activity feed is the audit trail: HR can look at one module or one person, newest or ' +
      'oldest first (DSH-18, DSH-19, DSH-21, DSH-22), and a filter the feed does not know is ' +
      'refused with a message instead of an empty list (DSH-18, DSH-20, DSH-22). Nobody can ' +
      'add, change or remove an entry: the API has no route for it (DSH-23).',
  ),
  async ({ page }) => {
    const api = page.request;

    // DSH-21
    await step('The feed reads newest first, and oldest first on request', async () => {
      const newest = times((await activityPage(api, { pageSize: 20 })).items);
      expect(newest).toEqual([...newest].sort((a, b) => b - a));
      const oldest = times(
        (await activityPage(api, { pageSize: 20, sort: 'timestamp:asc' })).items,
      );
      expect(oldest).toEqual([...oldest].sort((a, b) => a - b));
    });

    // DSH-18, DSH-19, DSH-22
    await step('A module or a person narrows the feed to their entries', async () => {
      const leave = await activityPage(api, { category: 'leave', pageSize: 50 });
      expect(leave.items.every((a) => a.category === 'leave')).toBe(true);
      const mine = await activityPage(api, { actor: 'Myat Noe', pageSize: 50 });
      expect(mine.total, 'HR has made changes (DSH-RS-02)').toBeGreaterThan(0);
      expect(mine.items.every((a) => a.actor.includes('Myat Noe'))).toBe(true);
      const byCategory = (await activityPage(api, { sort: 'category:asc', pageSize: 50 })).items;
      const categories = byCategory.map((a) => a.category);
      expect(categories).toEqual([...categories].sort());
    });

    // DSH-18, DSH-20, DSH-22
    await step('An unknown module, field or reversed date range is refused', async () => {
      const refusals: [Record<string, string>, string, string][] = [
        [
          { category: 'payslip' },
          'category',
          'Category must be one of: employee, organization, attendance, leave, payroll, ' +
            'recruitment, performance, system.',
        ],
        [{ sort: 'message:asc' }, 'sort', 'Choose a sortable field.'],
        [
          { dateFrom: '2027-03-01', dateTo: '2027-02-28' },
          'dateTo',
          'The end date must be on or after the start date.',
        ],
      ];
      for (const [params, field, message] of refusals) {
        const response = await api.get('/api/activity/query', { params });
        expect(response.status(), JSON.stringify(params)).toBe(400);
        const body = (await response.json()) as { errors?: Record<string, string[]> };
        expect(body.errors?.[field], JSON.stringify(params)).toContain(message);
      }
    });

    // DSH-23
    await step('No entry can be added, changed or removed', async () => {
      await openDashboard(page);
      const entry = (await activityPage(api, { pageSize: 1 })).items[0];
      const headers = await xsrf(page);
      const attempts = [
        await api.post('/api/activity/query', { headers, data: { message: 'x' } }),
        await api.put(`/api/activity/${entry.id}`, { headers, data: { message: 'x' } }),
        await api.delete(`/api/activity/${entry.id}`, { headers }),
      ];
      for (const attempt of attempts) {
        expect([404, 405], attempt.url()).toContain(attempt.status());
      }
      const after = await api.get(`/api/activity/${entry.id}`);
      expect(after.ok()).toBe(true);
      expect(await after.json()).toEqual(entry);
    });
  },
);
