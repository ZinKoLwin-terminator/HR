import { Page } from '@playwright/test';
import { dialogFocused } from '../fixtures';
import { closeFilters, openFilters } from '../filters';
import {
  CASE_NO,
  action,
  card,
  caseStatus,
  choose,
  myStatus,
  openGrievances,
  openTab,
  rows,
  toast,
} from '../grievance-helpers';
import { PEOPLE, dialog, expect, startAs, switchTo, test } from './helpers';

/**
 * Grievance, normal flow.
 *   Daniel Carter submits "Lift out of order" with his name (Submitted), and one anonymous case.
 *   Su Myat Noe sees the anonymous case without a name, acknowledges the lift case (Acknowledged)
 *   and assigns Ye Yint Naing as Lead investigator (Assigned). Ye Yint Naing starts the
 *   investigation (Under Investigation), adds a note and asks Daniel a question (Awaiting Employee
 *   Response); Daniel answers; Ye Yint Naing proposes a resolution (Resolution Proposed). Su Myat
 *   Noe approves it as reviewer (Resolved) and closes it (Closed); Daniel reads the resolution;
 *   Su Myat Noe reopens it with a reason (Reopened) and looks at the dashboard and reports.
 * Guide: Flow 7 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path step 8, Data H).
 */

const SUBJECT = 'Lift out of order';
const DESCRIPTION = 'The lift on the 3rd floor has not worked for two weeks.';
const ANON_SUBJECT = 'Remarks about accents in meetings';
const NOTE = 'Facilities confirmed the fault.';
const QUESTION = 'Since which date exactly has the lift not worked?';
const ANSWER = 'Since the first Monday of this month.';
const RESOLUTION = 'The lift is repaired and checked monthly.';
const REOPEN_REASON = 'The lift stopped again after one week.';

/** An ISO date `days` from today (the browser and the test share the machine clock). */
function isoInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const history = (page: Page) => page.getByRole('list', { name: 'Case history' });

/** Opens a case from a case-team list (Case Management, Investigations) by its number. */
async function openCase(page: Page, link: string, heading: string, caseNo: string) {
  await openGrievances(page, link);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  await page.getByRole('searchbox', { name: /Search by case number/ }).fill(caseNo);
  await expect(rows(page)).toHaveCount(1);
  await page.getByRole('link', { name: `Open case ${caseNo}` }).click();
  await expect(page.getByRole('heading', { name: caseNo, level: 1 })).toBeVisible();
}

/** Daniel opens his lift grievance from My Grievances. */
async function openMine(page: Page) {
  await openGrievances(page, 'My Grievances');
  await page.getByRole('link', { name: `Open grievance ${SUBJECT}` }).click();
  await expect(page.getByRole('heading', { name: SUBJECT, level: 1 })).toBeVisible();
}

/** Daniel fills in and submits a new grievance; returns the text the confirmation showed. */
async function submitGrievance(
  page: Page,
  g: { category: string; subject: string; description: string; anonymous?: boolean },
) {
  await openGrievances(page, 'My Grievances');
  await expect(page.getByRole('heading', { name: 'My grievances', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'New grievance' }).click();
  await expect(page.getByRole('heading', { name: 'New grievance', level: 1 })).toBeVisible();
  await choose(page, page, 'Category', g.category);
  if (g.anonymous) await page.getByRole('switch', { name: 'Report anonymously' }).click();
  await page.getByLabel('Subject', { exact: true }).fill(g.subject);
  await page.getByLabel('Description').fill(g.description);
  await page.getByRole('checkbox', { name: /I confirm that what I have written is true/ }).check();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(dialog(page)).toContainText('Submit this grievance?');
}

test('grievance: submit, acknowledge, investigate, resolve and close', async ({ page }) => {
  let caseNo = '';
  await startAs(page, PEOPLE.danielCarter);

  await test.step('Daniel Carter submits "Lift out of order" with his name and gets a case number', async () => {
    await submitGrievance(page, {
      category: 'Working Conditions',
      subject: SUBJECT,
      description: DESCRIPTION,
    });
    await expect(dialog(page)).toContainText('HR will receive it with your name.');
    await dialog(page).getByRole('button', { name: 'Submit' }).click();
    await dialog(page).getByRole('button', { name: 'Yes, use my name' }).click();
    await expect(toast(page, new RegExp(`Grievance ${CASE_NO.source} submitted\\.`))).toBeVisible();
    await expect(page.getByRole('heading', { name: SUBJECT, level: 1 })).toBeVisible();
    await expect(myStatus(page)).toHaveText('Submitted');
    await expect(card(page, 'Your grievance')).toContainText('With your name');
    caseNo = ((await card(page, 'Your grievance').textContent()) ?? '').match(CASE_NO)?.[0] ?? '';
    expect(caseNo, 'the case number GRV-yyyy-nnnnn').toMatch(CASE_NO);
  });

  await test.step('He submits a second grievance anonymously (Discrimination)', async () => {
    await submitGrievance(page, {
      category: 'Discrimination',
      subject: ANON_SUBJECT,
      description: 'Remarks about accents are made in the weekly team meetings.',
      anonymous: true,
    });
    await expect(dialog(page)).toContainText('HR will receive it without your name.');
    await dialog(page).getByRole('button', { name: 'Submit' }).click();
    await expect(toast(page, /submitted\./)).toBeVisible();
    await expect(card(page, 'Your grievance')).toContainText('Anonymously');
    await expect(myStatus(page)).toHaveText('Submitted');
  });

  await test.step('Su Myat Noe opens the anonymous case: "Anonymous", no name, no department', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openGrievances(page, 'Case Management');
    await expect(page.getByRole('heading', { name: 'Case management', level: 1 })).toBeVisible();
    await page.getByRole('searchbox', { name: /Search by case number/ }).fill(ANON_SUBJECT);
    await expect(rows(page)).toHaveCount(1);
    await rows(page)
      .first()
      .getByRole('link', { name: /^Open case / })
      .click();
    const submitter = card(page, 'Submitter');
    await expect(submitter).toContainText('Anonymous');
    await expect(submitter).toContainText(/Department not disclosed/i);
    await expect(page.getByRole('main')).not.toContainText('Daniel Carter');
  });

  await test.step('She acknowledges the lift case: priority High, target in 14 days', async () => {
    await openCase(page, 'Case Management', 'Case management', caseNo);
    await expect(caseStatus(page)).toHaveText('Submitted');
    await expect(card(page, 'Submitter')).toContainText('Daniel Carter (EMP005)');
    await action(page, 'Acknowledge').click();
    await dialogFocused(page);
    await choose(dialog(page), page, 'Priority', 'High');
    await dialog(page).getByLabel('Target resolution date').fill(isoInDays(14));
    await dialog(page).getByRole('button', { name: 'Acknowledge' }).click();
    await expect(toast(page, 'Acknowledge: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Acknowledged');
  });

  await test.step('She assigns Ye Yint Naing as Lead investigator', async () => {
    await action(page, 'Assign investigator').click();
    await dialogFocused(page);
    await choose(dialog(page), page, 'Investigator', /^Ye Yint Naing \(EMP009\)/);
    await expect(dialog(page).getByRole('radio', { name: 'Lead investigator' })).toBeChecked();
    await dialog(page).getByRole('button', { name: 'Assign' }).click();
    await expect(toast(page, 'Investigator assigned.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Assigned');
    await expect(card(page, 'Investigators')).toContainText('Ye Yint Naing · Lead');
  });

  await test.step('Ye Yint Naing starts the investigation and records a note', async () => {
    await switchTo(page, PEOPLE.yeYintNaing);
    await openCase(page, 'Investigations', 'My investigations', caseNo);
    await action(page, 'Start investigation').click();
    await dialog(page).getByRole('button', { name: 'Start investigation' }).click();
    await expect(toast(page, 'Start investigation: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Under Investigation');

    await openTab(page, 'Investigation notes');
    const notes = page.getByRole('tabpanel');
    await notes.getByLabel('Text', { exact: true }).fill(NOTE);
    await notes.getByRole('button', { name: 'Add note' }).click();
    await expect(toast(page, 'Added to the investigation record.')).toBeVisible();
    await expect(notes.locator('li.note')).toContainText([NOTE]);
  });

  await test.step('He sends Daniel a question: Awaiting Employee Response', async () => {
    await action(page, 'Request information').click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Question for the employee').fill(QUESTION);
    await dialog(page).getByRole('button', { name: 'Send request' }).click();
    await expect(toast(page, 'Request information: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Awaiting Employee Response');
  });

  await test.step('Daniel answers the question (he never sees the investigation note)', async () => {
    await switchTo(page, PEOPLE.danielCarter);
    await openMine(page);
    await expect(myStatus(page)).toHaveText('Awaiting Employee Response');
    const messages = card(page, 'Messages with HR');
    await expect(messages).toContainText(QUESTION);
    await messages.getByLabel("Your answer to HR's request").fill(ANSWER);
    await messages.getByRole('button', { name: "Respond to HR's request" }).click();
    await expect(toast(page, 'Your answer was sent to HR.')).toBeVisible();
    await expect(myStatus(page)).toHaveText('Under Investigation');
    await expect(page.locator('body')).not.toContainText(NOTE);
  });

  await test.step('Ye Yint Naing proposes the resolution: Resolution Proposed', async () => {
    await switchTo(page, PEOPLE.yeYintNaing);
    await openCase(page, 'Investigations', 'My investigations', caseNo);
    await expect(page.getByRole('tabpanel')).toContainText(ANSWER);
    await action(page, 'Propose resolution').click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Resolution summary').fill(RESOLUTION);
    await dialog(page).getByRole('button', { name: 'Propose' }).click();
    await expect(toast(page, 'Propose resolution: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Resolution Proposed');
  });

  await test.step('Su Myat Noe approves the resolution in Reviews, shared with the employee: Resolved', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openGrievances(page, 'Reviews');
    await expect(page.getByRole('heading', { name: 'Reviews', level: 1 })).toBeVisible();
    const queued = rows(page).filter({ hasText: caseNo });
    await expect(queued).toContainText('Resolution Proposed');
    await queued.getByRole('link', { name: `Open case ${caseNo}` }).click();
    await openTab(page, 'Proposal and escalations');
    await expect(page.getByRole('tabpanel')).toContainText(RESOLUTION);
    await expect(page.getByRole('tabpanel')).toContainText('Proposed by Ye Yint Naing');

    await action(page, 'Approve resolution').click();
    await expect(
      dialog(page).getByRole('switch', { name: 'Share the resolution summary with the employee' }),
    ).toBeChecked();
    await dialog(page).getByRole('button', { name: 'Approve' }).click();
    await expect(toast(page, 'Approve resolution: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Resolved');
  });

  await test.step('She closes the case in Case Management: Closed, every step in the history', async () => {
    await openCase(page, 'Case Management', 'Case management', caseNo);
    await action(page, 'Close').click();
    await expect(dialog(page)).toContainText('Closing is final');
    await dialog(page).getByRole('button', { name: 'Close case' }).click();
    await expect(toast(page, 'Close: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Closed');
    await openTab(page, 'History');
    for (const step of [
      'Submitted',
      'Acknowledged',
      'Investigator assigned',
      'Investigation started',
      'Information requested',
      'Employee responded',
      'Resolution proposed',
      'Resolution approved',
      'Closed',
    ]) {
      await expect(history(page)).toContainText(step);
    }
  });

  await test.step('Daniel reads the resolution', async () => {
    await switchTo(page, PEOPLE.danielCarter);
    await openMine(page);
    await expect(myStatus(page)).toHaveText('Closed');
    await expect(card(page, 'Resolution')).toContainText(RESOLUTION);
  });

  await test.step('Su Myat Noe reopens the case with a reason: Reopened', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openCase(page, 'Case Management', 'Case management', caseNo);
    await action(page, 'Reopen').click();
    await dialogFocused(page);
    await dialog(page).getByLabel('Reason (shown to the employee)').fill(REOPEN_REASON);
    await dialog(page).getByRole('button', { name: 'Reopen' }).click();
    await expect(toast(page, 'Reopen: done.')).toBeVisible();
    await expect(caseStatus(page)).toHaveText('Reopened');
  });

  await test.step('She looks at the grievance dashboard', async () => {
    await openGrievances(page, 'Dashboard');
    await expect(
      page.getByRole('heading', { name: 'Grievance dashboard', level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Key figures' })).toBeVisible();
    for (const title of ['By category', 'By department', 'By status']) {
      await expect(card(page, title)).toBeVisible();
    }
  });

  await test.step('In Reports she filters by category and exports the rows to Excel', async () => {
    await openGrievances(page, 'Reports');
    await expect(page.getByRole('heading', { name: 'Grievance reports', level: 1 })).toBeVisible();
    await openFilters(page);
    await choose(page, page, 'Category', 'Working Conditions');
    await closeFilters(page);
    await expect(rows(page).filter({ hasText: caseNo })).toContainText('Working Conditions');

    await page.getByRole('button', { name: 'Export' }).click();
    await expect(
      dialog(page).getByRole('heading', { name: 'Export Grievance cases to Excel' }),
    ).toBeVisible();
    const download = page.waitForEvent('download');
    await dialog(page).getByRole('button', { name: 'Export to Excel' }).click();
    expect((await download).suggestedFilename()).toMatch(
      /^grievance-cases-export-\d{8}-\d{4}\.xlsx$/,
    );
  });
});
