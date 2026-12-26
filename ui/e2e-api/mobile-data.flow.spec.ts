import { expect, Page, test } from '@playwright/test';
import { blockWebFonts, requireWrites, step } from './helpers';
import { call, Versioned } from './payroll-support';

/**
 * HR's side of the employee app's emulator tests: not a test of the web, but the data that
 * hr_employee_app/integration_test/announcement_kpi_test.dart needs. Everything goes through the
 * API with its own rules, signed in as HR.
 *
 *   HRMS_E2E_MOBILE_DATA=prepare  (with HRMS_E2E_MOBILE_EMPLOYEE=<employee code>, the person signed in
 *     on the emulator) finishes what an earlier run left, then publishes two announcements for that
 *     employee only and plans a scorecard with three KPIs in an Active period of its own.
 *   HRMS_E2E_MOBILE_DATA=finish  withdraws the announcements, approves the scorecard when the
 *     employee submitted it, and completes and closes the period.
 *
 * Without HRMS_E2E_MOBILE_DATA both are skipped, so a run of the whole project makes no data here.
 *
 * The period is a quarter in the year 2300 or later, so it overlaps no real one. While it is Active it
 * is the KPI dashboards' default period: run "finish" soon after the emulator tests. What stays: the
 * withdrawn announcements with their files and receipts, the Closed period with its scorecard, the
 * notifications and the activity log. All of it is named TST-MOB and fictional.
 */

const MARK = 'TST-MOB';
const phase = process.env['HRMS_E2E_MOBILE_DATA'];

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => {
  await blockWebFonts(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
});

interface Paged<T> {
  items: T[];
}
interface Announcement extends Versioned {
  title: string;
  state: string;
}
interface Period extends Versioned {
  name: string;
  status: string;
}
interface Scorecard extends Versioned {
  status: string;
}

/** Calls the API and fails, with its answer, on any other status than `expected`. */
async function ok<T>(page: Page, method: string, path: string, body?: unknown, expected = 200) {
  const answer = await call<T>(page, method, path, body);
  expect(answer.status, `${method} ${path}: ${answer.text}`).toBe(expected);
  return answer.json;
}

/** The records of these tests only, whatever else the search finds. */
async function marked<T>(page: Page, path: string, nameOf: (row: T) => string): Promise<T[]> {
  const found = await ok<Paged<T>>(page, 'GET', `${path}?pageIndex=0&pageSize=100&search=${MARK}`);
  return found.items.filter((row) => nameOf(row).startsWith(`${MARK} `));
}

async function finish(page: Page) {
  await step('The announcements are withdrawn', async () => {
    for (const a of await marked<Announcement>(page, '/api/announcements/query', (r) => r.title)) {
      const path = `/api/announcements/${a.id}`;
      const body = { rowVersion: a.rowVersion };
      if (a.state === 'Draft') await ok(page, 'DELETE', path, body, 204);
      if (a.state === 'Published') await ok(page, 'POST', `${path}/withdraw`, body);
    }
  });

  await step('The scorecards are approved and the periods closed', async () => {
    for (const period of await marked<Period>(page, '/api/kpi/periods/query', (r) => r.name)) {
      if (period.status === 'Closed') continue;
      const path = `/api/kpi/periods/${period.id}`;
      const cards = await ok<Paged<Scorecard>>(
        page,
        'GET',
        `/api/kpi/scorecards/query?pageIndex=0&pageSize=100&periodId=${period.id}`,
      );
      for (const card of cards.items) await finishScorecard(page, card);

      let { rowVersion, status } = period;
      if (status === 'Draft') {
        const left = cards.items.filter((c) => c.status !== 'Planning');
        if (left.length === 0) {
          await ok(page, 'DELETE', path, { rowVersion }, 204);
          continue;
        }
        ({ rowVersion, status } = await ok<Period>(page, 'POST', `${path}/activate`, {
          rowVersion,
        }));
      }
      if (status === 'Active') {
        ({ rowVersion } = await ok<Period>(page, 'POST', `${path}/complete`, { rowVersion }));
      }
      await ok(page, 'POST', `${path}/close`, { rowVersion });
    }
  });
}

async function finishScorecard(page: Page, card: Scorecard) {
  const path = `/api/kpi/scorecards/${card.id}`;
  let { rowVersion, status } = card;
  if (status === 'Planning') {
    await ok(page, 'DELETE', path, { rowVersion }, 204);
    return;
  }
  if (status === 'Submitted' || status === 'Resubmitted') {
    ({ rowVersion, status } = await ok<Scorecard>(page, 'POST', `${path}/start-review`, {
      rowVersion,
    }));
  }
  if (status === 'Under Review') {
    ({ rowVersion } = await ok<Scorecard>(page, 'PUT', `${path}/review`, {
      rowVersion,
      managerRating: 4,
      managerComment: `${MARK} good progress (fictional).`,
      items: [],
    }));
    await ok(page, 'POST', `${path}/approve`, { rowVersion, comment: `${MARK} approved` });
  }
}

/** A small file of the given bytes, sent as the announcement page sends it. */
async function addFile(
  page: Page,
  draft: Announcement,
  file: { name: string; type: string; base64: string },
  cover: boolean,
): Promise<Announcement> {
  const answer = await page.evaluate(
    async ({ id, rowVersion, file, cover }) => {
      const xsrf = decodeURIComponent(
        /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '',
      );
      const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
      const form = new FormData();
      form.append('rowVersion', rowVersion);
      form.append('cover', String(cover));
      form.append('file', new Blob([bytes], { type: file.type }), file.name);
      const response = await fetch(`/api/announcements/${id}/files`, {
        method: 'POST',
        headers: { 'X-XSRF-TOKEN': xsrf },
        body: form,
      });
      return { status: response.status, text: await response.text() };
    },
    { id: draft.id, rowVersion: draft.rowVersion, file, cover },
  );
  expect(answer.status, answer.text).toBe(200);
  return JSON.parse(answer.text) as Announcement;
}

/** A quarter of its own for this run, far in the future (as normal-flow/06-performance). */
function runQuarter() {
  const n = Math.floor(Date.now() / 60_000) % 2000;
  const year = 2300 + Math.floor(n / 4);
  const month = (n % 4) * 3 + 1;
  const two = (v: number) => String(v).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
  return {
    startDate: `${year}-${two(month)}-01`,
    endDate: `${year}-${two(month + 2)}-${two(lastDay)}`,
  };
}

const PDF = Buffer.from('%PDF-1.4\n% fictional notice\n%%EOF\n').toString('base64');
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('MOB-DATA prepare: announcements and a scorecard for the emulator tests', async ({ page }) => {
  test.skip(phase !== 'prepare', 'Runs with HRMS_E2E_MOBILE_DATA=prepare.');
  const code = process.env['HRMS_E2E_MOBILE_EMPLOYEE'] ?? '';
  expect(code, 'HRMS_E2E_MOBILE_EMPLOYEE is the employee code on the emulator').not.toBe('');
  const run = `${MARK} ${Date.now().toString(36).toUpperCase()}`;

  await finish(page);

  const staff = await ok<
    Paged<{ id: number; employeeCode: string; companyId: number; managerId: number | null }>
  >(page, 'GET', `/api/employees/query?pageIndex=0&pageSize=20&search=${encodeURIComponent(code)}`);
  const employee = staff.items.find((e) => e.employeeCode === code);
  if (!employee) throw new Error(`Employee ${code} was not found.`);
  expect(employee.managerId, `${code} needs a manager, who reviews the scorecard`).not.toBeNull();

  await step('Two announcements for that employee are published', async () => {
    const create = (title: string, changes: Record<string, unknown>) =>
      ok<Announcement>(
        page,
        'POST',
        '/api/announcements',
        {
          title: `${run} ${title}`,
          summary: 'A fictional notice for the app tests.',
          body: 'First line of the notice.\nSecond line of the notice.',
          category: 'General',
          priority: 'Normal',
          isPinned: false,
          requiresAck: false,
          appliesToAll: false,
          audience: [{ kind: 'Employee', id: employee.id }],
          expiresAt: null,
          ...changes,
        },
        201,
      );
    const publish = (a: Announcement) =>
      ok(page, 'POST', `/api/announcements/${a.id}/publish`, { rowVersion: a.rowVersion });

    await publish(await create('reading', {}));
    let confirm = await create('confirm', {
      category: 'Policy',
      priority: 'Important',
      requiresAck: true,
    });
    confirm = await addFile(
      page,
      confirm,
      { name: 'tst-cover.png', type: 'image/png', base64: PNG },
      true,
    );
    confirm = await addFile(
      page,
      confirm,
      { name: 'tst-notice.pdf', type: 'application/pdf', base64: PDF },
      false,
    );
    await publish(confirm);
  });

  await step('A scorecard with a number, a rating and a yes or no KPI is planned', async () => {
    const period = await ok<Period>(
      page,
      'POST',
      '/api/kpi/periods',
      {
        companyId: employee.companyId,
        name: `${run} quarter`,
        periodType: 'Quarterly',
        ...runQuarter(),
        submissionDueDate: null,
        requiresHrReview: false,
      },
      201,
    );
    // The app test expects these weights and the target: 90 tasks, 4 of 5 and done make 89.
    const items: { templateId: number; target: number | null; weight: number }[] = [];
    for (const [templateCode, target, weight] of [
      ['OUTPUT-TASKS', 100, 40],
      ['CUSTOMER-RATING', null, 35],
      ['TRAINING-DONE', null, 25],
    ] as const) {
      const found = await ok<Paged<{ id: number; code: string }>>(
        page,
        'GET',
        `/api/kpi/templates/query?pageIndex=0&pageSize=20&search=${templateCode}`,
      );
      const template = found.items.find((t) => t.code === templateCode);
      if (!template) throw new Error(`KPI template ${templateCode} was not found.`);
      items.push({ templateId: template.id, target, weight });
    }
    const card = await ok<Scorecard>(
      page,
      'POST',
      '/api/kpi/assignments',
      { employeeId: employee.id, periodId: period.id, items },
      201,
    );
    await ok(page, 'POST', `/api/kpi/scorecards/${card.id}/finalize-plan`, {
      rowVersion: card.rowVersion,
    });
    await ok(page, 'POST', `/api/kpi/periods/${period.id}/activate`, {
      rowVersion: period.rowVersion,
    });
  });
});

test('MOB-DATA finish: withdraw, approve and close', async ({ page }) => {
  test.skip(phase !== 'finish', 'Runs with HRMS_E2E_MOBILE_DATA=finish.');
  await finish(page);
});
