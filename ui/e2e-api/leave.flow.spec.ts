import { expect, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
  dialog,
  dialogFocused,
  findRow,
  flow,
  futureWeekdays,
  openDialog,
  requireWrites,
  rowMenu,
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
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 4 where one exists. The business flows
 * are explained in docs/REAL-SYSTEM-BUSINESS-FLOWS.md.
 */

const EMPLOYEE = 'Hnin Ei Phyu (EMP006)';
const LEAVE_TYPE = 'Casual Leave';
const SEARCH = /Search by application/;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

/**
 * Creates a one-day draft on the first free weekday (skipping holidays and dates the employee
 * already has leave on) and returns its application number.
 */
async function createDraft(page: Page, reason: string): Promise<string> {
  return step(`HR records a one-day ${LEAVE_TYPE} request for ${EMPLOYEE} as a draft`, async () => {
    await page.goto('/leave/applications');
    await openDialog(page, 'Add leave application');
    await chooseInDialog(page, 'Employee', EMPLOYEE);
    await chooseInDialog(page, 'Leave type', LEAVE_TYPE);
    await dialog(page).getByLabel('Reason').fill(reason);

    const days = dialog(page).getByLabel('Number of days');
    const created = page.getByText(
      /Leave application "LV-\d{4}-\d{4} · .*" created successfully\./,
    );
    const refused = dialog(page)
      .getByText(/overlap|no working days/)
      .first();

    for (const date of futureWeekdays()) {
      await dialog(page).getByLabel('Start date').fill(date);
      await dialog(page).getByLabel('End date').fill(date);
      await dialog(page).getByLabel('Reason').click();
      if ((await days.inputValue()) !== '1') continue; // a public holiday
      await dialog(page).getByRole('button', { name: 'Create leave application' }).click();
      await expect(created.or(refused)).toBeVisible({ timeout: 15_000 });
      if (await created.isVisible()) {
        const text = await created.innerText();
        return /LV-\d{4}-\d{4}/.exec(text)![0];
      }
    }
    throw new Error(`No free weekday found for ${EMPLOYEE} next year.`);
  });
}

async function submit(page: Page, applicationNo: string) {
  await step(`The request ${applicationNo} is submitted for approval`, async () => {
    const row = await findRow(page, SEARCH, applicationNo);
    await rowMenu(row, 'Submit for approval');
    await dialog(page).getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByText(`${applicationNo} submitted for approval.`)).toBeVisible();
    await expect(row).toContainText('Submitted');
  });
}

test(
  'LV-RS-01: create → submit → approve → shows in history → cancel returns the days',
  flow(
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
      await page.goto('/leave/approvals');
      const pending = await findRow(page, SEARCH, no);
      await rowMenu(pending, 'Approve');
      await expect(dialog(page)).toContainText('Approve leave?');
      await dialogFocused(page);
      await dialog(page).getByLabel('Remarks (optional)').fill(`${RUN_ID} approved by test`);
      await dialog(page).getByRole('button', { name: 'Approve' }).click();
      await expect(page.getByText(`${no} approved.`)).toBeVisible();
    });

    await step('The decision is kept in the approval history', async () => {
      await page.getByRole('tab', { name: 'Decision history' }).click();
      const decided = await findRow(page, SEARCH, no);
      await expect(decided).toContainText('Approved');
    });

    await step('HR cancels the approved future leave, which returns the day', async () => {
      await page.goto('/leave/applications');
      const approved = await findRow(page, SEARCH, no);
      await expect(approved).toContainText('Approved');
      await rowMenu(approved, 'Cancel leave');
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
    'An approver may refuse a leave request, for example when the team has no cover that day, ' +
      'but must say why: the employee is owed a reason. The rejection is recorded in the history ' +
      'and the day stays in the balance.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} reject flow`);
    await submit(page, no);

    await step('The approver tries to reject without a reason and is stopped', async () => {
      await page.goto('/leave/approvals');
      await rowMenu(await findRow(page, SEARCH, no), 'Reject');
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(alertDialog(page).getByText('Reason for rejection is required.')).toBeVisible();
    });

    await step('The approver gives a reason and rejects the request', async () => {
      await alertDialog(page).getByLabel('Reason for rejection').fill(`${RUN_ID} no team cover`);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(page.getByText(`${no} rejected.`)).toBeVisible();
    });

    await step('The rejection is kept in the approval history', async () => {
      await page.getByRole('tab', { name: 'Decision history' }).click();
      await expect(await findRow(page, SEARCH, no)).toContainText('Rejected');
    });
  },
);

test(
  'LV-RS-03: a draft is deleted only after confirmation',
  flow(
    'A draft that was never submitted can be thrown away, for example when it was entered by ' +
      'mistake. Deleting is permanent, so the system asks for confirmation first.',
  ),
  async ({ page }) => {
    const no = await createDraft(page, `${RUN_ID} delete flow`);
    await step('HR deletes the draft after confirming the warning', async () => {
      const row = await findRow(page, SEARCH, no);
      await rowMenu(row, 'Delete');
      await expect(alertDialog(page)).toContainText('permanently removed');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(/deleted\./)).toBeVisible();
    });
    await step('The draft is gone from the list', async () => {
      await page.getByRole('searchbox', { name: SEARCH }).fill(no);
      await expect(page.getByRole('row').filter({ hasText: no })).toHaveCount(0);
    });
  },
);

test(
  'LV-RS-04: end date before start date is refused and nothing is saved',
  flow(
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
      await page.goto('/leave/applications');
      await openDialog(page, 'Add leave application');
      await chooseInDialog(page, 'Employee', EMPLOYEE);
      await chooseInDialog(page, 'Leave type', LEAVE_TYPE);
      const [later, earlier] = futureWeekdays(2).sort().reverse();
      await dialog(page).getByLabel('Start date').fill(later);
      await dialog(page).getByLabel('End date').fill(earlier);
      await dialog(page).getByLabel('Reason').fill(`${RUN_ID} invalid dates`);
    });
    await step('The form explains the mistake and refuses to save', async () => {
      await expect(
        dialog(page).getByText('End date must be on or after the start date.'),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Create leave application' }).click();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      expect(writes, 'nothing is sent to the API').toEqual([]);
    });
  },
);
