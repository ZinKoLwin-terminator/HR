import { expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  dialog,
  dialogFocused,
  findRow,
  flow,
  listLoaded,
  loaded,
  openDialog,
  openSelect,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';

/**
 * Grievance flows on the real system (UI → API → local database), signed in as Su Myat Noe
 * (EMP002, HR Administrator: case manager and reviewer, and an employee who may raise her own
 * grievance). Every case and category carries the run id (RS-...) in its subject or code; the
 * seeded cases are never opened for a change. All texts are neutral and fictional.
 *
 * A grievance passes through several people: the employee, the case manager, the investigator and
 * a reviewer who did not propose the resolution. One account cannot play them all, so each flow
 * goes as far as an HR Administrator may act and names the rest in its flow text. Cases cannot be
 * deleted (only drafts can), so the cases these tests file stay in the database.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 18 (GRV-E2E-..) where one exists.
 */

const CASE_NO = /GRV-\d{4}-\d{5}/;
/** An ordinary employee for the grievances HR records on someone's behalf. */
const EMPLOYEE_CODE = 'EMP046';
const EMPLOYEE_NAME = 'Hein Thant Zin';
const INVESTIGATOR = /^Ye Yint Naing \(EMP009\)/;
const SEARCH_CASES = /Search by case number/;

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

/**
 * Searches a list and returns its one row, once that row really holds the text. `findRow` alone
 * can return a stale single row (for example a row just deleted, shown until the list reloads),
 * and an action on it then goes to the wrong record.
 */
async function findOne(page: Page, searchLabel: RegExp, text: string) {
  const row = await findRow(page, searchLabel, text);
  await expect(row).toContainText(text, { timeout: 15_000 });
  return row;
}

const toast = (page: Page, text: string | RegExp) =>
  page.locator('.app-toast').filter({ hasText: text });
const card = (page: Page, title: string) => page.getByRole('region', { name: title, exact: true });
const caseStatus = (page: Page) => page.getByLabel('Case summary').locator('app-status-badge');
const myStatus = (page: Page) => card(page, 'Your grievance').locator('app-status-badge');
const action = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Case actions' }).getByRole('button', { name, exact: true });
const formError = (page: Page) => page.locator('form .error[role="alert"]').last();
const anonymousSwitch = (page: Page) => page.getByRole('switch', { name: 'Report anonymously' });

function isoInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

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

/** Opens a case from Case Management by its number. */
async function openCase(page: Page, caseNo: string) {
  await page.goto('/grievances/cases');
  await listLoaded(page);
  await page.getByRole('searchbox', { name: SEARCH_CASES }).fill(caseNo);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await page.getByRole('link', { name: `Open case ${caseNo}` }).click();
  await expect(page.getByRole('heading', { name: caseNo, level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await loaded(page);
}

/** Runs a case command whose dialog has only an optional comment. */
async function simpleCommand(page: Page, name: string, confirm: string, status: string) {
  await action(page, name).click();
  await dialogFocused(page);
  await dialog(page).getByRole('button', { name: confirm }).click();
  await expect(toast(page, `${name}: done.`)).toBeVisible();
  await expect(caseStatus(page)).toHaveText(status);
}

/**
 * HR records a grievance that an employee raised in person (named, never anonymous) and returns
 * its case number.
 */
async function recordOnBehalf(page: Page, subject: string): Promise<string> {
  return step(
    `HR records a grievance that ${EMPLOYEE_NAME} raised in person: "${subject}"`,
    async () => {
      await page.goto('/grievances/cases/new');
      await expect(page.getByRole('heading', { name: 'Record grievance', level: 1 })).toBeVisible();
      await loaded(page);
      const employee = page.getByRole('combobox', { name: 'Employee' });
      await employee.fill(EMPLOYEE_CODE);
      await page.getByRole('option', { name: new RegExp(`\\(${EMPLOYEE_CODE}\\)`) }).click();
      await choose(page, page, 'How it was received', 'In person');
      await choose(page, page, 'Category', 'Working Conditions');
      await page.getByLabel('Subject', { exact: true }).fill(subject);
      await page
        .getByLabel('Description')
        .fill(`Fictional: the meeting room projector in block C keeps failing (${RUN_ID}).`);
      await page.getByLabel('Location').fill('Fictional block C');
      await page
        .getByRole('checkbox', { name: /I confirm that this is the employee's own account/ })
        .check();
      await page.getByRole('button', { name: 'Record grievance' }).click();
      await expect(toast(page, new RegExp(`Grievance ${CASE_NO.source} recorded\\.`))).toBeVisible({
        timeout: 15_000,
      });
      const text = await toast(page, /recorded\./)
        .first()
        .innerText();
      return CASE_NO.exec(text)![0];
    },
  );
}

async function acknowledge(page: Page, caseNo: string) {
  await step(
    `HR acknowledges ${caseNo} with priority High and a target date in 14 days`,
    async () => {
      await action(page, 'Acknowledge').click();
      await expect(
        dialog(page).getByRole('heading', { name: `Acknowledge ${caseNo}?` }),
      ).toBeVisible();
      await dialogFocused(page);
      await choose(dialog(page), page, 'Priority', 'High');
      await dialog(page).getByLabel('Target resolution date').fill(isoInDays(14));
      await dialog(page).getByRole('button', { name: 'Acknowledge' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(toast(page, 'Acknowledge: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Acknowledged');
      await expect(page.getByLabel('Case summary')).toContainText('High');
    },
  );
}

test(
  'GRV-RS-01: an employee drafts a grievance — nothing reaches HR until it is submitted',
  flow(
    'GRV-RS-01',
    'An employee (here Su Myat Noe for herself, under My Grievances) starts writing a ' +
      'grievance. A draft needs at least a category and a subject; it is private and nothing is ' +
      'sent to HR. Some categories, such as pay, cannot be raised anonymously because HR must know ' +
      'whose pay it is. Once a draft is saved, the choice of reporting with a name or anonymously ' +
      'is fixed. Submitting checks the stricter rules (subject and description long enough, the ' +
      'declaration ticked). The employee decides not to go ahead and deletes the draft, which is ' +
      'allowed only while it is a draft.',
  ),
  async ({ page }) => {
    const subject = `RS draft ${RUN_ID}`;

    // GRV-E2E-01
    await step('The employee opens a new grievance and tries to save an empty draft', async () => {
      await page.goto('/grievances/my/new');
      await expect(page.getByRole('heading', { name: 'New grievance', level: 1 })).toBeVisible();
      await loaded(page);
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(formError(page)).toHaveText('A draft needs a category and a subject.');
      await expect(page.getByText('Category is required.')).toBeVisible();
      await expect(page.getByText('Subject is required.')).toBeVisible();
    });

    // GRV-E2E-06
    await step('A pay grievance cannot be anonymous: the switch is locked off', async () => {
      await choose(page, page, 'Category', /^Salary and Compensation Issues/);
      await expect(anonymousSwitch(page)).toBeDisabled();
      await expect(anonymousSwitch(page)).not.toBeChecked();
      await expect(
        page.getByText('This category does not accept anonymous grievances', { exact: false }),
      ).toBeVisible();
    });

    await step(
      'She chooses Working Conditions, with her name, and saves a short draft',
      async () => {
        await choose(page, page, 'Category', 'Working Conditions');
        await expect(anonymousSwitch(page)).toBeEnabled();
        await page.getByLabel('Subject', { exact: true }).fill(subject);
        await page.getByLabel('Description').fill('Fictional: short');
        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(toast(page, 'Draft saved. Nothing has been sent to HR yet.')).toBeVisible();
        await expect(page).toHaveURL(/\/grievances\/my\/\d+\/edit$/);
      },
    );

    // GRV-E2E-07
    await step('On the saved draft the reporting choice is fixed', async () => {
      await expect(anonymousSwitch(page)).toHaveCount(0);
      await expect(page.getByTestId('anonymity-fixed')).toContainText(
        'You are reporting with your name.',
      );
      await expect(page.getByTestId('anonymity-fixed')).toContainText(
        'Start a new draft to change how you report.',
      );
    });

    // GRV-E2E-05
    await step('Submitting without a full description and the declaration is refused', async () => {
      await page.getByRole('button', { name: 'Submit', exact: true }).click();
      await expect(formError(page)).toHaveText(
        'Please complete the highlighted fields before submitting.',
      );
      await expect(page.getByText('Description must be at least 20 characters.')).toBeVisible();
      await expect(page.getByText('Please confirm the declaration to submit.')).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step('The draft is listed under My Grievances as not submitted', async () => {
      await page.goto('/grievances/my');
      await listLoaded(page);
      const mine = rows(page).filter({ hasText: subject });
      await expect(mine).toHaveCount(1);
      await expect(mine).toContainText('Draft');
    });

    await step('She deletes the draft after confirming; it was never sent to HR', async () => {
      await page.getByRole('link', { name: `Open grievance ${subject}` }).click();
      await expect(page.getByRole('heading', { name: subject, level: 1 })).toBeVisible();
      await page.getByRole('button', { name: 'Delete draft' }).click();
      await expect(alertDialog(page)).toContainText('Nothing was sent to HR.');
      await alertDialog(page).getByRole('button', { name: 'Delete draft' }).click();
      await expect(toast(page, 'Draft deleted.')).toBeVisible();
      await expect(page).toHaveURL(/\/grievances\/my$/);
      await expect(page.getByRole('row').filter({ hasText: subject })).toHaveCount(0);
    });
  },
);

test(
  'GRV-RS-02: an employee submits a grievance; as a case manager she never sees her own case',
  flow(
    'GRV-RS-02',
    'Su Myat Noe raises a grievance of her own about her working conditions. Submitting needs a ' +
      'clear subject, a description of at least 20 characters and the declaration that it is ' +
      'true; it then gets a case number and goes to HR. After that it can no longer be edited or ' +
      'withdrawn by her. Because she is also a case manager, the system must keep her out of her ' +
      'own case: it does not appear in her Case Management list, so another HR person handles it. ' +
      'That other person (acknowledging and investigating) is not part of this test, so the case ' +
      'stays Submitted.',
  ),
  async ({ page }) => {
    const subject = `RS own grievance ${RUN_ID}`;
    let caseNo = '';

    await step('She writes the grievance with her name and ticks the declaration', async () => {
      await page.goto('/grievances/my/new');
      await loaded(page);
      await choose(page, page, 'Category', 'Working Conditions');
      await page.getByLabel('Subject', { exact: true }).fill(subject);
      await page
        .getByLabel('Description')
        .fill('Fictional: the air conditioning on floor 5 has been too cold for two weeks.');
      await page.getByLabel('Location').fill('Fictional floor 5');
      await page
        .getByRole('checkbox', { name: /I confirm that what I have written is true/ })
        .check();
    });

    // GRV-E2E-05
    await step('She submits; the confirmation says HR will receive it with her name', async () => {
      await page.getByRole('button', { name: 'Submit', exact: true }).click();
      await expect(dialog(page)).toContainText('Submit this grievance?');
      await expect(dialog(page)).toContainText('HR will receive it with your name.');
      await dialog(page).getByRole('button', { name: 'Submit' }).click();
      await expect(toast(page, new RegExp(`Grievance ${CASE_NO.source} submitted\\.`))).toBeVisible(
        {
          timeout: 15_000,
        },
      );
      await expect(page).toHaveURL(/\/grievances\/my\/\d+$/);
    });

    await step('The case has a number, status Submitted, and can no longer be edited', async () => {
      const about = card(page, 'Your grievance');
      await expect(about).toContainText(CASE_NO);
      caseNo = CASE_NO.exec(await about.innerText())![0];
      await expect(about).toContainText('With your name');
      await expect(myStatus(page)).toHaveText('Submitted');
      await expect(page.getByRole('list', { name: 'Grievance timeline' })).toContainText(
        'Submitted',
      );
      await expect(page.getByRole('link', { name: 'Edit draft' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Delete draft' })).toHaveCount(0);
    });

    await step('In Case Management she cannot find her own case', async () => {
      await page.goto('/grievances/cases');
      await listLoaded(page);
      // The list holds other cases; the search for her case number leaves none.
      await page.getByRole('searchbox', { name: SEARCH_CASES }).fill(caseNo);
      await expect(rows(page)).toHaveCount(0, { timeout: 15_000 });
      await page.getByRole('searchbox', { name: SEARCH_CASES }).fill(subject);
      await expect(rows(page)).toHaveCount(0, { timeout: 15_000 });
    });
  },
);

test(
  'GRV-RS-03: HR records a grievance → acknowledges → assigns the investigator → investigation asks the employee',
  flow(
    'GRV-RS-03',
    `${EMPLOYEE_NAME} (${EMPLOYEE_CODE}) tells HR in person about a problem, and HR records it ` +
      'for him (always with his name). The case manager acknowledges it with a priority and a ' +
      'target date (not in the past), and appoints Ye Yint Naing as Lead investigator. The ' +
      'investigation starts; the team keeps an internal note, which the employee never sees, ' +
      'and asks the employee a question. The case now waits for his answer. In reality the ' +
      'employee answers under My Grievances, the Lead investigator proposes a resolution and a ' +
      'reviewer who neither proposed nor investigated approves it; those steps need their own ' +
      'accounts and are left out, so the case stays open, waiting for the employee.',
  ),
  async ({ page }) => {
    const caseNo = await recordOnBehalf(page, `RS projector ${RUN_ID}`);

    await step('The case is in Case Management as Submitted, with the employee named', async () => {
      await openCase(page, caseNo);
      await expect(caseStatus(page)).toHaveText('Submitted');
      await expect(card(page, 'Submitter')).toContainText(`${EMPLOYEE_NAME} (${EMPLOYEE_CODE})`);
    });

    // GRV-E2E-10
    await step('A target date in the past is refused when acknowledging', async () => {
      await action(page, 'Acknowledge').click();
      await dialogFocused(page);
      await dialog(page).getByLabel('Target resolution date').fill(isoInDays(-1));
      await dialog(page).getByRole('button', { name: 'Acknowledge' }).click();
      await expect(dialog(page).locator('mat-error')).toContainText(
        /Target date is earlier than allowed\.|The target date cannot be in the past\./,
      );
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog(page)).toHaveCount(0);
      await expect(caseStatus(page)).toHaveText('Submitted');
    });

    await acknowledge(page, caseNo);

    // GRV-E2E-12
    await step(
      'HR appoints Ye Yint Naing as Lead investigator (an investigator is required)',
      async () => {
        await action(page, 'Assign investigator').click();
        await expect(
          dialog(page).getByRole('heading', { name: 'Assign an investigator' }),
        ).toBeVisible();
        await dialogFocused(page);
        await dialog(page).getByRole('button', { name: 'Assign' }).click();
        await expect(dialog(page)).toContainText('Investigator is required.');
        await choose(dialog(page), page, 'Investigator', INVESTIGATOR);
        await expect(dialog(page).getByRole('radio', { name: 'Lead investigator' })).toBeChecked();
        await dialog(page).getByRole('button', { name: 'Assign' }).click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(toast(page, 'Investigator assigned.')).toBeVisible();
        await expect(caseStatus(page)).toHaveText('Assigned');
        await expect(card(page, 'Investigators')).toContainText('Ye Yint Naing · Lead');
      },
    );

    // GRV-E2E-13 (the case manager starts it here; the investigator could do the same)
    await step('The investigation starts', async () => {
      await simpleCommand(
        page,
        'Start investigation',
        'Start investigation',
        'Under Investigation',
      );
    });

    const note = `Fictional note (${RUN_ID}): facilities confirmed the projector is old.`;
    await step('The case team records an internal note (never shown to the employee)', async () => {
      await openTab(page, 'Investigation notes');
      const notes = page.getByRole('tabpanel');
      await notes.getByRole('button', { name: 'Add note' }).click();
      await expect(notes).toContainText('Text is required.');
      await notes.getByLabel('Text', { exact: true }).fill(note);
      await notes.getByRole('button', { name: 'Add note' }).click();
      await expect(toast(page, 'Added to the investigation record.')).toBeVisible();
      await expect(notes).toContainText(note);
    });

    await step(
      'The team asks the employee which rooms are affected (a question is required)',
      async () => {
        await action(page, 'Request information').click();
        await dialogFocused(page);
        await dialog(page).getByRole('button', { name: 'Send request' }).click();
        await expect(dialog(page)).toContainText('Question for the employee is required.');
        await dialog(page)
          .getByLabel('Question for the employee')
          .fill('Fictional question: which meeting rooms are affected?');
        await dialog(page).getByRole('button', { name: 'Send request' }).click();
        await expect(toast(page, 'Request information: done.')).toBeVisible();
        await expect(caseStatus(page)).toHaveText('Awaiting Employee Response');
      },
    );

    await step('The history records every step so far', async () => {
      await openTab(page, 'History');
      const history = page.getByRole('list', { name: 'Case history' });
      for (const entry of [
        'Submitted',
        'Acknowledged',
        'Investigator assigned',
        'Investigation started',
        'Information requested',
      ]) {
        await expect(history).toContainText(entry);
      }
    });
  },
);

test(
  'GRV-RS-04: a resolution needs a second person — the proposer cannot approve it',
  flow(
    'GRV-RS-04',
    'Some cases need no investigator: the case manager reviews the case herself and proposes ' +
      'how to resolve it. The business requires two people for every resolution, so the person ' +
      'who proposed it can neither approve it nor send it back; another reviewer must decide. ' +
      'That second reviewer is not part of this test, so the case stays at Resolution Proposed.',
  ),
  async ({ page }) => {
    const caseNo = await recordOnBehalf(page, `RS whiteboard ${RUN_ID}`);
    await openCase(page, caseNo);
    await acknowledge(page, caseNo);

    await step('HR starts reviewing the case herself', async () => {
      await simpleCommand(page, 'Start review', 'Start review', 'Under Review');
    });

    await step('HR proposes a resolution', async () => {
      await action(page, 'Propose resolution').click();
      await dialogFocused(page);
      await dialog(page)
        .getByLabel('Resolution summary')
        .fill(`Fictional resolution (${RUN_ID}): the whiteboard is replaced this month.`);
      await dialog(page).getByRole('button', { name: 'Propose' }).click();
      await expect(toast(page, 'Propose resolution: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Resolution Proposed');
    });

    // GRV-E2E-37
    await step('As the proposer she is offered no decision on her own proposal', async () => {
      await expect(
        page.getByText(
          'You proposed this resolution, so another reviewer has to approve or send it back.',
        ),
      ).toBeVisible();
      await expect(action(page, 'Approve resolution')).toHaveCount(0);
      await expect(action(page, 'Send proposal back')).toHaveCount(0);
    });

    await step('The same holds in her Reviews workspace', async () => {
      await page.goto('/grievances/reviews');
      await listLoaded(page);
      await page.getByRole('searchbox', { name: SEARCH_CASES }).fill(caseNo);
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await page.getByRole('link', { name: `Open case ${caseNo}` }).click();
      await expect(page).toHaveURL(/\/grievances\/reviews\/\d+$/);
      await expect(
        page.getByText(
          'You proposed this resolution, so another reviewer has to approve or send it back.',
        ),
      ).toBeVisible();
      await expect(action(page, 'Approve resolution')).toHaveCount(0);
    });
  },
);

test(
  'GRV-RS-05: reject needs a reason → reopen needs a reason → reject again → archive',
  flow(
    'GRV-RS-05',
    'HR may turn a grievance down, for example when it is not a workplace matter, but the ' +
      'employee is owed the reason. A rejected case can be reopened, again with a reason the ' +
      'employee sees; it then goes back to review. When the matter is finally settled (here: ' +
      'rejected again), HR archives the case: it becomes read-only and leaves the working lists, ' +
      'but stays on record and can be found with the Archived filter. Cases are never deleted.',
  ),
  async ({ page }) => {
    const caseNo = await recordOnBehalf(page, `RS parking ${RUN_ID}`);
    await openCase(page, caseNo);

    // GRV-E2E-11
    await step('HR tries to reject without a reason and is stopped', async () => {
      await action(page, 'Reject').click();
      await expect(
        alertDialog(page).getByRole('heading', { name: `Reject ${caseNo}?` }),
      ).toBeVisible();
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(alertDialog(page)).toContainText('Reason (shown to the employee) is required.');
      await alertDialog(page).getByLabel('Reason (shown to the employee)').fill('   ');
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(alertDialog(page)).toContainText('cannot be blank');
    });

    await step('HR gives the reason and rejects the case', async () => {
      await alertDialog(page)
        .getByLabel('Reason (shown to the employee)')
        .fill(`Fictional (${RUN_ID}): parking is run by the building owner, not the company.`);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(toast(page, 'Reject: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Rejected');
    });

    // GRV-E2E-21/22
    await step('HR reopens the case with a reason (required)', async () => {
      await action(page, 'Reopen').click();
      await dialogFocused(page);
      await dialog(page).getByRole('button', { name: 'Reopen' }).click();
      await expect(dialog(page)).toContainText('Reason (shown to the employee) is required.');
      await dialog(page)
        .getByLabel('Reason (shown to the employee)')
        .fill(`Fictional (${RUN_ID}): the employee sent new information.`);
      await dialog(page).getByRole('button', { name: 'Reopen' }).click();
      await expect(toast(page, 'Reopen: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Reopened');
    });

    await step('HR reviews the reopened case and rejects it again, with a reason', async () => {
      await simpleCommand(page, 'Start review', 'Start review', 'Under Review');
      await action(page, 'Reject').click();
      await dialogFocused(page);
      await alertDialog(page)
        .getByLabel('Reason (shown to the employee)')
        .fill(`Fictional (${RUN_ID}): still outside the company's control.`);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(toast(page, 'Reject: done.')).toBeVisible();
      await expect(caseStatus(page)).toHaveText('Rejected');
    });

    await step('The history keeps every decision with its reason', async () => {
      await openTab(page, 'History');
      const history = page.getByRole('list', { name: 'Case history' });
      await expect(history).toContainText('Reopened');
      await expect(history).toContainText('the employee sent new information');
      await expect(history).toContainText('still outside the company');
    });

    await step('HR archives the settled case', async () => {
      await action(page, 'Archive').click();
      await expect(dialog(page).or(alertDialog(page))).toContainText('read-only');
      await dialogFocused(page);
      await dialog(page).or(alertDialog(page)).getByRole('button', { name: 'Archive' }).click();
      await expect(toast(page, 'Archive: done.')).toBeVisible();
    });

    await step('The archived case has left the working list', async () => {
      await page.goto('/grievances/cases');
      await listLoaded(page);
      await page.getByRole('searchbox', { name: SEARCH_CASES }).fill(caseNo);
      await expect(rows(page)).toHaveCount(0, { timeout: 15_000 });
    });

    await step('It is still on record under the Archived filter, read-only', async () => {
      await page.getByRole('button', { name: 'Toggle filters' }).click();
      const filters = page.getByRole('dialog', { name: 'Filters' });
      await choose(filters, page, 'Archived', 'Yes');
      await filters.getByRole('button', { name: 'Done' }).click();
      await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
      await expect(rows(page).first()).toContainText('Archived');
      await page.getByRole('link', { name: `Open case ${caseNo}` }).click();
      await expect(page.getByRole('heading', { name: caseNo, level: 1 })).toBeVisible();
      await loaded(page);
      await expect(caseStatus(page)).toHaveText('Rejected');
      for (const name of ['Reopen', 'Archive', 'Reject']) {
        await expect(action(page, name)).toHaveCount(0);
      }
    });
  },
);

test(
  'GRV-RS-06: grievance categories — valid codes, unused ones deleted, used ones protected',
  flow(
    'GRV-RS-06',
    'HR maintains the list of grievance categories employees choose from. A code is written in ' +
      'capital letters, numbers and dashes. A category no case uses can be deleted; one that ' +
      'cases use cannot, because those cases must keep their category: it can only be ' +
      'deactivated. Nothing seeded is changed: the delete of the used category is refused.',
  ),
  async ({ page }) => {
    const code = `${RUN_ID}`;
    const name = `RS Fictional Remote Work ${RUN_ID}`;
    const search = /Search by code or name/;

    await step('A code with small letters and spaces is refused', async () => {
      await page.goto('/grievances/categories');
      await openDialog(page, 'Add category');
      await dialog(page).getByLabel('Code').fill('bad code');
      await dialog(page).getByLabel('Category name').fill(name);
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(
        dialog(page).getByText('Use upper-case letters, numbers and dashes only.'),
      ).toBeVisible();
    });

    await step(`HR creates the category ${code}`, async () => {
      await dialog(page).getByLabel('Code').fill(code);
      await dialog(page).getByRole('button', { name: 'Create category' }).click();
      await expect(page.getByText(`Category "${name}" created successfully.`)).toBeVisible();
      await expect(await findOne(page, search, code)).toContainText('Active');
    });

    await step(
      'HR changes its default target to 10 days (more than a year is refused)',
      async () => {
        const row = await findOne(page, search, code);
        await rowMenu(row, 'Edit');
        await dialogFocused(page);
        await dialog(page).getByLabel('Default target days').fill('366');
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page).getByText(/365/).first()).toBeVisible();
        await dialog(page).getByLabel('Default target days').fill('10');
        await dialog(page).getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText(`Category "${name}" updated successfully.`)).toBeVisible();
      },
    );

    await step('The unused category is deleted after confirmation', async () => {
      await rowMenu(await findOne(page, search, code), 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Category "${name}" deleted.`)).toBeVisible();
    });

    // GRV-E2E-46
    await step('A category that cases use cannot be deleted', async () => {
      const row = await findOne(page, search, 'Working Conditions');
      await rowMenu(row, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(
          /"Working Conditions" cannot be deleted because it is used by \d+ grievance case/,
        ),
      ).toBeVisible();
      await expect(row).toContainText('Active');
    });
  },
);
