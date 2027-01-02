import { Locator, Page } from '@playwright/test';
import { dialogFocused, loaded, openSelect, rows } from '../helpers';
import { call } from '../payroll-support';
import {
  dialog,
  endPeople,
  expect as baseExpect,
  openMenu,
  Person,
  personWithRole,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

/**
 * Grievance, normal flow on the real system (UI → API → local database).
 *
 * Three people, as in the guide. The employee (the guide's Daniel Carter) is a throwaway account
 * with the starter role "Employee"; the investigator (the guide's Ye Yint Naing) is a throwaway
 * "HR Officer" account (the role that may investigate); Su Myat Noe, the HR Administrator, is the
 * saved session: case manager and reviewer. The throwaway accounts are given to current employees
 * without an account and deleted at the end.
 *   The employee submits "Lift out of order" with his name (Submitted), sees that a pay grievance
 *   cannot be anonymous, and submits one anonymous case. Su Myat Noe sees the anonymous case
 *   without a name, acknowledges the lift case (Acknowledged) and assigns the investigator as Lead
 *   (Assigned). The investigator starts the investigation (Under Investigation), adds a note and
 *   asks the employee a question (Awaiting Employee Response); the employee answers and never sees
 *   the note; the investigator proposes a resolution (Resolution Proposed). Su Myat Noe approves it
 *   as reviewer (Resolved) and closes it (Closed); the employee reads the resolution; Su Myat Noe
 *   reopens it with a reason (Reopened) and looks at the dashboard and the reports (Excel export).
 *
 * Subjects carry the run id (RUN_ID). Grievance cases cannot be deleted, so what stays in the
 * database:
 *   - the case "Lift out of order <RUN_ID>": after the flow (Reopened) the clean-up starts a
 *     review, rejects it ("<RUN_ID> clean-up ...") and archives it;
 *   - the anonymous case "Remarks about accents in meetings <RUN_ID>": rejected and archived the
 *     same way;
 *   - their messages, investigation note, resolution, history, access log (grv.AuditLog) and
 *     notifications, and the activity log entries.
 * Archived cases leave the case-team lists (Case Management, Investigations, Reviews) but are
 * still counted in the grievance reports; nothing else is changed.
 *
 * Guide: Flow 7 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path step 8, Data H).
 */

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
// A long flow with several people. Set here, not with test.setTimeout() inside the test: the
// time after the test (saving the videos and the trace) then gets the same limit.
test.describe.configure({ timeout: 480_000 });
test.use({ actionTimeout: 15_000 });

/**
 * Other flows use the same API at the same time: a screen can take longer than the default 5 s to
 * load, so the checks wait up to 15 s.
 */
const expect = baseExpect.configure({ timeout: 15_000 });

const CASE_NO = /GRV-\d{4}-\d{5}/;
const SUBJECT = `Lift out of order ${RUN_ID}`;
const DESCRIPTION = 'The lift on the 3rd floor has not worked for two weeks (fictional).';
const ANON_SUBJECT = `Remarks about accents in meetings ${RUN_ID}`;
const NOTE = `Facilities confirmed the fault (${RUN_ID}).`;
const QUESTION = 'Since which date exactly has the lift not worked?';
const ANSWER = 'Since the first Monday of this month.';
const RESOLUTION = `The lift is repaired and checked monthly (${RUN_ID}).`;
const REOPEN_REASON = 'The lift stopped again after one week.';
const SEARCH_CASES = /Search by case number/;

/** An ISO date `days` from today (the browser and the test share the machine clock). */
function isoInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
/** A titled card (a section labelled by its heading). */
const card = (page: Page, title: string) => page.getByRole('region', { name: title, exact: true });
const caseStatus = (page: Page) => page.getByLabel('Case summary').locator('app-status-badge');
const myStatus = (page: Page) => card(page, 'Your grievance').locator('app-status-badge');
const action = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Case actions' }).getByRole('button', { name, exact: true });
const history = (page: Page) => page.getByRole('list', { name: 'Case history' });
const anonymousSwitch = (page: Page) => page.getByRole('switch', { name: 'Report anonymously' });

async function choose(scope: Locator | Page, page: Page, name: string, option: string | RegExp) {
  await openSelect(scope.getByRole('combobox', { name }));
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

async function openTab(page: Page, name: string) {
  await page.getByRole('tab', { name, exact: true }).click();
  await expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

/** Opens a case from a case-team list (Case Management, Investigations) by its number. */
async function openCase(page: Page, link: string, heading: string, caseNo: string) {
  await openMenu(page, 'Grievances', link);
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
  await loaded(page);
  await page.getByRole('searchbox', { name: SEARCH_CASES }).fill(caseNo);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(caseNo);
  await page.getByRole('link', { name: `Open case ${caseNo}` }).click();
  await expect(page.getByRole('heading', { name: caseNo, level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await loaded(page);
}

/** The employee opens his lift grievance from My Grievances. */
async function openMine(page: Page) {
  await openMenu(page, 'Grievances', 'My Grievances');
  await loaded(page);
  await page.getByRole('link', { name: `Open grievance ${SUBJECT}` }).click();
  await expect(page.getByRole('heading', { name: SUBJECT, level: 1 })).toBeVisible();
  await loaded(page);
}

/** Opens a new grievance form from My Grievances. */
async function newGrievance(page: Page) {
  await openMenu(page, 'Grievances', 'My Grievances');
  await expect(page.getByRole('heading', { name: 'My grievances', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'New grievance' }).click();
  await expect(page.getByRole('heading', { name: 'New grievance', level: 1 })).toBeVisible();
  await loaded(page);
}

/** Fills in the rest of the form and asks to submit (the confirmation is left open). */
async function fillAndSubmit(page: Page, subject: string, description: string) {
  await page.getByLabel('Subject', { exact: true }).fill(subject);
  await page.getByLabel('Description').fill(description);
  await page.getByRole('checkbox', { name: /I confirm that what I have written is true/ }).check();
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(dialog(page)).toContainText('Submit this grievance?');
}

/** The case number shown on the employee's grievance page. */
async function caseNumberShown(page: Page): Promise<string> {
  const text = (await card(page, 'Your grievance').textContent()) ?? '';
  const caseNo = CASE_NO.exec(text)?.[0] ?? '';
  expect(caseNo, 'the case number GRV-yyyy-nnnnn').toMatch(CASE_NO);
  return caseNo;
}

test('grievance: submit, acknowledge, investigate, resolve and close', async ({
  page,
  browser,
}, testInfo) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  let caseNo = '';
  let anonCaseNo = '';

  try {
    const employee: Person = await personWithRole(page, browser, testInfo, 'Employee');
    const investigator: Person = await personWithRole(page, browser, testInfo, 'HR Officer', {
      except: [employee.employeeCode],
    });
    const e = employee.page;
    const inv = investigator.page;

    await test.step(`The employee (${employee.name}) submits "${SUBJECT}" with his name and gets a case number`, async () => {
      await newGrievance(e);
      await choose(e, e, 'Category', 'Working Conditions');
      await fillAndSubmit(e, SUBJECT, DESCRIPTION);
      await expect(dialog(e)).toContainText('HR will receive it with your name.');
      await dialog(e).getByRole('button', { name: 'Submit' }).click();
      await dialog(e).getByRole('button', { name: 'Yes, use my name' }).click();
      await expect(toast(e, new RegExp(`Grievance ${CASE_NO.source} submitted\\.`))).toBeVisible();
      await expect(e.getByRole('heading', { name: SUBJECT, level: 1 })).toBeVisible();
      await expect(myStatus(e)).toHaveText('Submitted');
      await expect(card(e, 'Your grievance')).toContainText('With your name');
      caseNo = await caseNumberShown(e);
    });

    await test.step('A pay grievance cannot be anonymous; he submits one anonymously (Discrimination)', async () => {
      await newGrievance(e);
      await choose(e, e, 'Category', /^Salary and Compensation Issues/);
      await expect(anonymousSwitch(e)).toBeDisabled();
      await expect(anonymousSwitch(e)).not.toBeChecked();
      await choose(e, e, 'Category', 'Discrimination');
      await expect(anonymousSwitch(e)).toBeEnabled();
      await anonymousSwitch(e).click();
      await expect(anonymousSwitch(e)).toBeChecked();
      await fillAndSubmit(
        e,
        ANON_SUBJECT,
        'Remarks about accents are made in the weekly team meetings (fictional).',
      );
      await expect(dialog(e)).toContainText('HR will receive it without your name.');
      await dialog(e).getByRole('button', { name: 'Submit' }).click();
      await expect(toast(e, /submitted\./)).toBeVisible();
      await expect(e.getByRole('heading', { name: ANON_SUBJECT, level: 1 })).toBeVisible();
      await expect(card(e, 'Your grievance')).toContainText('Anonymously');
      await expect(myStatus(e)).toHaveText('Submitted');
      anonCaseNo = await caseNumberShown(e);
    });

    await test.step('Su Myat Noe opens the anonymous case: "Anonymous", no name, no department', async () => {
      await openCase(page, 'Case Management', 'Case management', anonCaseNo);
      const submitter = card(page, 'Submitter');
      await expect(submitter).toContainText('Anonymous');
      await expect(submitter).toContainText(/Department not disclosed/i);
      await expect(page.getByRole('main')).not.toContainText(employee.name);
      await expect(page.getByRole('main')).not.toContainText(employee.employeeCode);
    });

    await test.step('She acknowledges the lift case: priority High, target in 14 days', async () => {
      await openCase(page, 'Case Management', 'Case management', caseNo);
      await expect(caseStatus(page)).toHaveText('Submitted');
      await expect(card(page, 'Submitter')).toContainText(
        `${employee.name} (${employee.employeeCode})`,
      );
      await action(page, 'Acknowledge').click();
      await dialogFocused(page);
      await choose(dialog(page), page, 'Priority', 'High');
      await dialog(page).getByLabel('Target resolution date').fill(isoInDays(14));
      await dialog(page).getByRole('button', { name: 'Acknowledge' }).click();
      await expect(toast(page, 'Acknowledge: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Acknowledged');
    });

    await test.step(`She assigns ${investigator.name} as Lead investigator`, async () => {
      await action(page, 'Assign investigator').click();
      await dialogFocused(page);
      await choose(
        dialog(page),
        page,
        'Investigator',
        new RegExp(`^${investigator.name} \\(${investigator.employeeCode}\\)`),
      );
      await expect(dialog(page).getByRole('radio', { name: 'Lead investigator' })).toBeChecked();
      await dialog(page).getByRole('button', { name: 'Assign' }).click();
      await expect(toast(page, 'Investigator assigned.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Assigned');
      await expect(card(page, 'Investigators')).toContainText(`${investigator.name} · Lead`);
    });

    await test.step('The investigator starts the investigation and records a note', async () => {
      await openCase(inv, 'Investigations', 'My investigations', caseNo);
      await action(inv, 'Start investigation').click();
      await dialog(inv).getByRole('button', { name: 'Start investigation' }).click();
      await expect(toast(inv, 'Start investigation: done.')).toBeVisible();
      await expect(caseStatus(inv)).toHaveText('Under Investigation');

      await openTab(inv, 'Investigation notes');
      const notes = inv.getByRole('tabpanel');
      await notes.getByLabel('Text', { exact: true }).fill(NOTE);
      await notes.getByRole('button', { name: 'Add note' }).click();
      await expect(toast(inv, 'Added to the investigation record.')).toBeVisible();
      await expect(notes).toContainText(NOTE);
    });

    await test.step('He sends the employee a question: Awaiting Employee Response', async () => {
      await action(inv, 'Request information').click();
      await dialogFocused(inv);
      await dialog(inv).getByLabel('Question for the employee').fill(QUESTION);
      await dialog(inv).getByRole('button', { name: 'Send request' }).click();
      await expect(toast(inv, 'Request information: done.')).toBeVisible();
      await expect(caseStatus(inv)).toHaveText('Awaiting Employee Response');
    });

    await test.step('The employee answers the question (he never sees the investigation note)', async () => {
      await openMine(e);
      await expect(myStatus(e)).toHaveText('Awaiting Employee Response');
      const messages = card(e, 'Messages with HR');
      await expect(messages).toContainText(QUESTION);
      await messages.getByLabel("Your answer to HR's request").fill(ANSWER);
      await messages.getByRole('button', { name: "Respond to HR's request" }).click();
      await expect(toast(e, 'Your answer was sent to HR.')).toBeVisible();
      await expect(myStatus(e)).toHaveText('Under Investigation');
      await expect(e.locator('body')).not.toContainText(NOTE);
    });

    await test.step('The investigator proposes the resolution: Resolution Proposed', async () => {
      await openCase(inv, 'Investigations', 'My investigations', caseNo);
      await expect(inv.getByRole('tabpanel')).toContainText(ANSWER);
      await action(inv, 'Propose resolution').click();
      await dialogFocused(inv);
      await dialog(inv).getByLabel('Resolution summary').fill(RESOLUTION);
      await dialog(inv).getByRole('button', { name: 'Propose' }).click();
      await expect(toast(inv, 'Propose resolution: done.')).toBeVisible();
      await expect(caseStatus(inv)).toHaveText('Resolution Proposed');
      // The proposer never decides on his own proposal.
      await expect(action(inv, 'Approve resolution')).toHaveCount(0);
    });

    await test.step('Su Myat Noe approves the resolution in Reviews, shared with the employee: Resolved', async () => {
      await openMenu(page, 'Grievances', 'Reviews');
      await expect(page.getByRole('heading', { name: 'Reviews', level: 1 })).toBeVisible();
      await loaded(page);
      const queued = rows(page).filter({ hasText: caseNo });
      await expect(queued).toContainText('Resolution Proposed', { timeout: 15_000 });
      await queued.getByRole('link', { name: `Open case ${caseNo}` }).click();
      await expect(page.getByRole('heading', { name: caseNo, level: 1 })).toBeVisible();
      await loaded(page);
      await openTab(page, 'Proposal and escalations');
      await expect(page.getByRole('tabpanel')).toContainText(RESOLUTION);
      await expect(page.getByRole('tabpanel')).toContainText(`Proposed by ${investigator.name}`);

      await action(page, 'Approve resolution').click();
      await expect(
        dialog(page).getByRole('switch', {
          name: 'Share the resolution summary with the employee',
        }),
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

    await test.step('The employee reads the resolution', async () => {
      await openMine(e);
      await expect(myStatus(e)).toHaveText('Closed');
      await expect(card(e, 'Resolution')).toContainText(RESOLUTION);
    });

    await test.step('Su Myat Noe reopens the case with a reason: Reopened', async () => {
      await openCase(page, 'Case Management', 'Case management', caseNo);
      await action(page, 'Reopen').click();
      await dialogFocused(page);
      await dialog(page).getByLabel('Reason (shown to the employee)').fill(REOPEN_REASON);
      await dialog(page).getByRole('button', { name: 'Reopen' }).click();
      await expect(toast(page, 'Reopen: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Reopened');
    });

    await test.step('She looks at the grievance dashboard', async () => {
      await openMenu(page, 'Grievances', 'Dashboard');
      await expect(
        page.getByRole('heading', { name: 'Grievance dashboard', level: 1 }),
      ).toBeVisible();
      await loaded(page);
      await expect(page.getByRole('region', { name: 'Key figures' })).toBeVisible();
      for (const title of ['By category', 'By department', 'By status']) {
        await expect(card(page, title)).toBeVisible();
      }
    });

    await test.step('In Reports she filters by category and exports the rows to Excel', async () => {
      await openMenu(page, 'Grievances', 'Reports');
      await expect(
        page.getByRole('heading', { name: 'Grievance reports', level: 1 }),
      ).toBeVisible();
      await loaded(page);
      await page.getByRole('button', { name: 'Toggle filters' }).click();
      const filters = page.getByRole('dialog', { name: 'Filters' });
      await choose(filters, page, 'Category', 'Working Conditions');
      await filters.getByRole('button', { name: 'Done' }).click();
      await expect(filters).toHaveCount(0);
      await loaded(page);
      await expect(rows(page).filter({ hasText: caseNo })).toContainText('Working Conditions', {
        timeout: 15_000,
      });
      await expect(rows(page).filter({ hasNotText: 'Working Conditions' })).toHaveCount(0);

      await page.getByRole('button', { name: 'Export' }).click();
      await expect(
        dialog(page).getByRole('heading', { name: 'Export Grievance cases to Excel' }),
      ).toBeVisible();
      const download = page.waitForEvent('download');
      await dialog(page).getByRole('button', { name: 'Export to Excel' }).click();
      expect((await download).suggestedFilename()).toMatch(/^grievance-cases-export-.*\.xlsx$/);
    });
  } finally {
    await cleanUp(page, [caseNo, anonCaseNo]);
    await endPeople(page, testInfo);
  }
});

interface CaseRow {
  id: number;
  caseNo: string;
  status: string;
  archivedAtUtc: string | null;
  rowVersion: string;
}

/**
 * Takes this run's cases out of the open work (cases cannot be deleted): a Reopened or
 * Acknowledged case is put under review, then it is rejected with a reason and archived. Only the
 * cases this test created (by case number) are touched.
 */
async function cleanUp(page: Page, caseNos: readonly string[]) {
  const reason = `${RUN_ID} clean-up of the normal-flow test`;
  for (const caseNo of caseNos.filter(Boolean)) {
    const found = await call<{ items: CaseRow[] }>(
      page,
      'GET',
      `/api/grievances/cases/query?search=${caseNo}&pageIndex=0&pageSize=10`,
    );
    const listed = (found.json?.items ?? []).find((c) => c.caseNo === caseNo);
    if (!listed) continue;
    let current = listed;
    const run = async (command: string, body: Record<string, unknown>) => {
      const answer = await call<CaseRow>(
        page,
        'POST',
        `/api/grievances/cases/${current.id}/${command}`,
        { rowVersion: current.rowVersion, ...body },
      );
      if (answer.status === 200 && answer.json) current = answer.json;
    };
    if (['Reopened', 'Acknowledged'].includes(current.status)) await run('start-review', {});
    if (['Submitted', 'Acknowledged', 'UnderReview'].includes(current.status)) {
      await run('reject', { reason });
    }
    if (['Closed', 'Rejected'].includes(current.status)) await run('archive', { comment: reason });
    if (!current.archivedAtUtc) console.warn(`${caseNo} (${current.status}) was not archived.`);
  }
}
