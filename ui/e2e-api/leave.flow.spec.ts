import { expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  commandSent,
  dialog,
  dialogFocused,
  findRow,
  flow,
  futureWeekdays,
  openDialog,
  requireWrites,
  RUN_ID,
  step,
} from './helpers';

/**
 * Leave flows on the real system (UI → API → local database), signed in as an HR Administrator.
 * Every test creates its own application on a free weekday of next year and cleans up after
 * itself where the business allows it (cancel or delete), so the suite can run again without
 * reseeding and leave balances end where they started. Records carry the run id (RS-...) in their
 * reason.
 *
 * The screens: the applications list opens a request's details on a click, and its actions
 * (Submit, Delete draft, Cancel leave) sit in the details. Approvals is a queue of waiting
 * requests with a review panel; a decision is sent to the API only when the Undo window of its
 * message has passed. The decision history is a table on the second tab.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 4 where one exists. The business flows
 * are explained in docs/MODULE-HAPPY-PATHS.md section 5 and docs/MODULE-FORM-LOGIC.md section 5.
 */

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const PERSON = 'Hnin Ei Phyu';
const LEAVE_TYPE = /^Casual leave/i;
const SEARCH = /Search by name/;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

/** The review panel of the approvals queue. */
const panel = (page: Page) => page.locator('section.panel');

/** Opens the application form and chooses the employee and the leave type. */
async function startApplication(page: Page) {
  await page.goto('/leave/applications');
  await openDialog(page, 'Apply for leave');
  await chooseInDialog(page, 'Employee', EMPLOYEE);
  await dialog(page).getByRole('radio', { name: LEAVE_TYPE }).click();
}

/**
 * Creates a one-day draft on the first free weekday (skipping holidays and dates the employee
 * already has leave on) and returns its application number.
 */
async function createDraft(page: Page, reason: string): Promise<string> {
  return step(`HR records a one-day casual leave request for ${EMPLOYEE} as a draft`, async () => {
    await startApplication(page);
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
      // A change of the dates clears an earlier refusal, so the form shows this date's count.
      await expect(refused).toHaveCount(0);
      await expect(days.or(offDay)).toBeVisible();
      if (!(await days.isVisible()) || (await days.innerText()).trim() !== '1') continue; // a holiday
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(saved.or(refused)).toBeVisible({ timeout: 15_000 });
      if (await saved.isVisible()) {
        const text = await saved.innerText();
        return /LV-\d{4}-\d{4}/.exec(text)![0]; // the employee already has leave on this date
      }
    }
    throw new Error(`No free weekday found for ${EMPLOYEE} next year.`);
  });
}

/** Finds the application in the list and opens its details. */
async function openApplication(page: Page, applicationNo: string) {
  const row = await findRow(page, SEARCH, applicationNo);
  await row.click();
  await expect(dialog(page)).toContainText(applicationNo);
  await dialogFocused(page);
  return row;
}

async function submit(page: Page, applicationNo: string) {
  await step(`The request ${applicationNo} is submitted for approval`, async () => {
    const row = await openApplication(page, applicationNo);
    await dialog(page).getByRole('button', { name: 'Submit', exact: true }).click();
    const confirm = dialog(page).filter({ hasText: 'Submit for approval?' });
    await confirm.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(page.getByText(`${applicationNo} submitted for approval.`)).toBeVisible();
    await expect(row).toContainText('Waiting');
  });
}

/** Opens the waiting request in the approvals queue; the review panel shows it. */
async function review(page: Page, applicationNo: string) {
  await page.goto('/leave/approvals');
  await page.getByRole('searchbox', { name: SEARCH }).fill(applicationNo);
  const card = page.locator('button.q', { hasText: PERSON });
  await expect(card).toHaveCount(1, { timeout: 15_000 });
  await card.click();
  await expect(panel(page)).toContainText(applicationNo);
}

/**
 * Decides the request in the review panel, then waits until the Undo window has passed and the
 * decision has reached the API.
 */
async function decide(page: Page, decision: 'Approve' | 'Reject') {
  const command = decision === 'Approve' ? 'approve' : 'reject';
  const sent = commandSent(page, command);
  await panel(page).getByRole('button', { name: decision, exact: true }).click();
  const verb = decision === 'Approve' ? 'approved' : 'rejected';
  await expect(page.getByText(new RegExp(`for ${PERSON} ${verb}\\.`))).toBeVisible();
  expect((await sent).ok(), `the ${command} command succeeds`).toBe(true);
}

test(
  'LV-RS-01: create → submit → approve → shows in history → cancel returns the days',
  flow(
    'LV-RS-01',
    'An employee asks for a day off. HR records the request as a draft and submits it; the ' +
      'approver approves it, so the day counts as taken leave and the decision is kept in the ' +
      'history. Plans change: approved leave that has not started yet can still be cancelled, ' +
      'and cancelling gives the day back to the balance.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} approve flow`);
    await step('The new request waits as a draft', async () => {
      await expect(await findRow(page, SEARCH, no)).toContainText('Draft');
    });
    await submit(page, no);

    await step('The approver approves the request with a remark', async () => {
      await review(page, no);
      await panel(page)
        .getByPlaceholder('Shown to the employee')
        .fill(`${RUN_ID} approved by test`);
      await decide(page, 'Approve');
    });

    await step('The decision is kept in the approval history', async () => {
      await page.getByRole('button', { name: /^Decision history/ }).click();
      const decided = await findRow(page, SEARCH, no);
      await expect(decided).toContainText('Approved');
      await expect(decided).toContainText(`${RUN_ID} approved by test`);
    });

    await step('HR cancels the approved future leave, which returns the day', async () => {
      await page.goto('/leave/applications');
      const approved = await openApplication(page, no);
      await expect(approved).toContainText('Approved');
      await dialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await dialogFocused(page);
      await alertDialog(page).getByLabel('Reason (optional)').fill(`${RUN_ID} clean-up`);
      await alertDialog(page).getByRole('button', { name: 'Cancel leave' }).click();
      await expect(page.getByText(`${no} cancelled.`)).toBeVisible();
      await expect(approved).toContainText('Cancelled');
    });
  },
);

test(
  'LV-RS-02: reject needs a reason, then records the rejection',
  flow(
    'LV-RS-02',
    'An approver may refuse a leave request, for example when the team has no cover that day, ' +
      'but must say why: the employee is owed a reason. The rejection is recorded in the history ' +
      'and the day stays in the balance.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} reject flow`);
    await submit(page, no);

    await step('The approver tries to reject without a reason and is stopped', async () => {
      await review(page, no);
      await panel(page).getByRole('button', { name: 'Reject', exact: true }).click();
      await expect(panel(page).getByRole('alert')).toContainText(
        'Give a reason to reject the request.',
      );
      await expect(page.locator('button.q', { hasText: PERSON })).toHaveCount(1);
    });

    await step('The approver gives a reason and rejects the request', async () => {
      await panel(page).getByPlaceholder('Shown to the employee').fill(`${RUN_ID} no team cover`);
      await decide(page, 'Reject');
    });

    await step('The rejection is kept in the approval history', async () => {
      await page.getByRole('button', { name: /^Decision history/ }).click();
      const decided = await findRow(page, SEARCH, no);
      await expect(decided).toContainText('Rejected');
      await expect(decided).toContainText(`${RUN_ID} no team cover`);
    });
  },
);

test(
  'LV-RS-03: a draft is deleted only after confirmation',
  flow(
    'LV-RS-03',
    'A draft that was never submitted can be thrown away, for example when it was entered by ' +
      'mistake. Deleting is permanent, so the system asks for confirmation first.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} delete flow`);
    await step('HR deletes the draft after confirming the warning', async () => {
      await openApplication(page, no);
      await dialog(page).getByRole('button', { name: 'Delete draft' }).click();
      await expect(alertDialog(page)).toContainText('permanently removed');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`${no} deleted.`)).toBeVisible();
    });
    await step('The draft is gone from the list', async () => {
      await page.getByRole('searchbox', { name: SEARCH }).fill(no);
      await expect(page.getByText('No applications match the search.')).toBeVisible();
      await expect(page.getByRole('row').filter({ hasText: no })).toHaveCount(0);
    });
  },
);

test(
  'LV-RS-04: end date before start date is refused and nothing is saved',
  flow(
    'LV-RS-04',
    'A leave request must make sense before it is saved: it cannot end before it starts. The ' +
      'form refuses such dates and nothing reaches the database.',
  ),
  async ({ page }) => {
    const writes: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/api/') && r.method() !== 'GET')
        writes.push(`${r.method()} ${r.url()}`);
    });
    await step('HR enters a request whose end date is before its start date', async () => {
      await startApplication(page);
      const [later, earlier] = futureWeekdays(2).sort().reverse();
      await dialog(page).getByLabel('First day').fill(later);
      await dialog(page).getByLabel('Last day').fill(earlier);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} invalid dates`);
    });
    await step('The form explains the mistake and refuses to save', async () => {
      await expect(
        dialog(page).getByText("The last day can't be before the first day."),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Submit request' }).click();
      await dialog(page).getByRole('button', { name: 'Save as draft' }).click();
      await expect(dialog(page)).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);
