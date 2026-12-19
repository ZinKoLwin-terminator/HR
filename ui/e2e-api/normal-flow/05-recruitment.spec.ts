import { Locator, Page } from '@playwright/test';
import {
  alertDialog,
  chooseInDialog,
  dialogFocused,
  findRow,
  loaded,
  openSelect,
  rowMenu,
  rows,
} from '../helpers';
import { call, employeesWithoutAccount, todayIso, Versioned } from '../payroll-support';
import {
  dialog,
  endPeople,
  expect as baseExpect,
  openMenu,
  personWithRole,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

/**
 * Recruitment, normal flow on the real system (UI → API → local database).
 *
 * A Recruiter does every step: a throwaway account with the starter role "Recruiter", given to a
 * current employee without an account (EMP011 Sophia Bennett, the guide's recruiter, when she has
 * none). The flow:
 *   job opening Draft -> Open (published) -> candidate (email stored in lower case) -> application
 *   Applied -> Screening -> interview booked for today (the stage moves to Interview by itself)
 *   -> selecting before the interview has a result is refused -> interview Completed, score 5,
 *   "Strong hire" -> Selected, and the opening (one vacancy) becomes Filled.
 * Then, as the guide goes on: rejecting needs a reason, and rejecting the selection (the
 * candidate declines) opens the vacancy again. The HR Administrator (saved session) checks that
 * the selected candidate did not become an employee (HR adds new hires under Employees, Flow 1).
 * Last the recruiter closes the vacancy.
 *
 * Every record carries the run id (RUN_ID) in its title, name, email or room. What stays in the
 * database (a vacancy with an application cannot be deleted, an application past Applied cannot
 * be removed, a completed interview cannot be deleted):
 *   - the job opening "Test Analyst <RUN_ID>", Closed;
 *   - the candidate "Mya Test <RUN_ID>" and her application, Rejected (reason "<RUN_ID> ...");
 *   - the completed interview (room "Fictional room <RUN_ID>");
 *   - the activity log entries. The Recruiter account is deleted at the end.
 * When the test stops half-way, the clean-up in `finally` rejects or removes this run's
 * applications, deletes what has no application and closes the vacancy.
 *
 * Guide: Flow 5 (docs/BUSINESS-FLOW-LEARNING-GUIDE.md; quick path steps 5-6, Data E and F).
 */

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
// A long flow with several people. Set here, not with test.setTimeout() inside the test: the
// time after the test (saving the videos and the trace) then gets the same limit.
test.describe.configure({ timeout: 360_000 });
test.use({ actionTimeout: 15_000 });

/**
 * Other flows use the same API at the same time: a screen can take longer than the default 5 s to
 * load, so the checks wait up to 15 s.
 */
const expect = baseExpect.configure({ timeout: 15_000 });

const JOB = `Test Analyst ${RUN_ID}`;
const FIRST_NAME = 'Mya';
const LAST_NAME = `Test ${RUN_ID}`;
const CANDIDATE = `${FIRST_NAME} ${LAST_NAME}`;
/** Typed with capitals; the system keeps it in lower case. */
const TYPED_EMAIL = `Mya.Test.${RUN_ID}@Candidate.Example`;
const EMAIL = TYPED_EMAIL.toLowerCase();
const HIRING_MANAGER = 'Su Myat Noe (EMP002)';
const INTERVIEWER = 'Su Myat Noe (EMP002)';
const ROOM = `Fictional room ${RUN_ID}`;
const SEARCH_OPENING = /Search by code or title/;
const SEARCH_CANDIDATE = /Search by name, email or employer/;
/** The guide's recruiter, used when she has no account yet. */
const PREFERRED_RECRUITER = 'EMP011';

/** A yyyy-MM-dd date as the date fields show it (dd/mm/yyyy). */
const shownDate = (iso: string) => iso.split('-').reverse().join('/');

/** A pipeline column (a section labelled by its stage and count). */
const column = (page: Page, stage: string) =>
  page.getByRole('region', { name: new RegExp(`^${stage} \\d+$`) });
const card = (page: Page, stage: string) =>
  column(page, stage).getByRole('listitem').filter({ hasText: CANDIDATE });

/** The vacancy's one row in Job Openings, once the search really shows it. */
async function openingRow(page: Page): Promise<Locator> {
  const row = await findRow(page, SEARCH_OPENING, JOB);
  await expect(row).toContainText(JOB);
  return row;
}

/** Opens the pipeline from the sidebar and narrows it to this run's vacancy. */
async function openPipeline(page: Page) {
  await openMenu(page, 'Recruitment', 'Pipeline');
  await expect(page.getByRole('heading', { name: 'Recruitment pipeline' })).toBeVisible();
  await loaded(page);
  await expect(column(page, 'Applied')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Toggle filters' }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await openSelect(filters.getByRole('combobox', { name: 'Job opening' }));
  await page.getByRole('option', { name: new RegExp(`^${JOB} \\(JOB-`) }).click();
  await filters.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toHaveCount(0);
}

/** Picks a command from the candidate's card menu in a pipeline column. */
async function cardAction(page: Page, stage: string, action: string | RegExp) {
  await card(page, stage)
    .getByRole('button', { name: `Actions for ${CANDIDATE}` })
    .click();
  await page.getByRole('menuitem', { name: action }).click();
}

/** This run's interview row (the room carries the run id, so the search finds only it). */
async function interviewRow(page: Page): Promise<Locator> {
  await openMenu(page, 'Recruitment', 'Interviews');
  await expect(page.getByRole('heading', { name: 'Interviews', level: 1 })).toBeVisible();
  await loaded(page);
  await page.getByRole('searchbox', { name: /Search location or feedback/ }).fill(ROOM);
  const row = rows(page).filter({ hasText: CANDIDATE });
  await expect(row).toHaveCount(1, { timeout: 15_000 });
  return row;
}

test('recruitment: job opening to selected candidate', async ({ page, browser }, testInfo) => {
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();

  try {
    // The guide's recruiter when she has no account yet, else any current employee without one.
    const sophiaFree = (await employeesWithoutAccount(page, [])).some(
      (e) => e.employeeCode === PREFERRED_RECRUITER,
    );
    const recruiter = await personWithRole(
      page,
      browser,
      testInfo,
      'Recruiter',
      sophiaFree ? { employeeCode: PREFERRED_RECRUITER } : {},
    );
    const r = recruiter.page;

    await test.step(`The recruiter (${recruiter.name}) creates the job opening "${JOB}" (Draft)`, async () => {
      await openMenu(r, 'Recruitment', 'Job Openings');
      await expect(r.getByRole('heading', { name: 'Job openings', level: 1 })).toBeVisible();
      await loaded(r);
      await r.getByRole('button', { name: 'Add job opening' }).click();
      await dialogFocused(r);
      const form = dialog(r);
      await form.getByLabel('Job title').fill(JOB);
      await chooseInDialog(r, 'Department', 'Human Resources');
      await chooseInDialog(r, 'Hiring manager', HIRING_MANAGER);
      await chooseInDialog(r, 'Employment type', 'Full-time');
      await form.getByLabel('Vacancies').fill('1');
      await form.getByLabel('Closing date').fill('2027-03-31');
      await form.getByLabel('Description').fill(`Fictional vacancy of normal-flow run ${RUN_ID}.`);
      await form.getByRole('button', { name: 'Create job opening' }).click();
      await expect(r.getByText(`Job opening "${JOB}" created successfully.`)).toBeVisible();
      const row = await openingRow(r);
      await expect(row).toContainText('Draft');
      await expect(row).toContainText(/JOB-\d{4}-\d{3}/);
    });

    await test.step('She publishes the opening: it is Open for applications', async () => {
      await rowMenu(await openingRow(r), 'Publish');
      await expect(r.getByText(`"${JOB}" is now open.`)).toBeVisible();
      await expect(await openingRow(r)).toContainText('Open');
    });

    await test.step(`She adds the candidate ${CANDIDATE} (the email is saved in lower case)`, async () => {
      await openMenu(r, 'Recruitment', 'Candidates');
      await expect(r.getByRole('heading', { name: 'Candidates', level: 1 })).toBeVisible();
      await loaded(r);
      await r.getByRole('button', { name: 'Add candidate' }).click();
      await dialogFocused(r);
      const form = dialog(r);
      await form.getByLabel('First name').fill(FIRST_NAME);
      await form.getByLabel('Last name').fill(LAST_NAME);
      await form.getByLabel('Email').fill(TYPED_EMAIL);
      await form.getByLabel('Phone').fill('+95 9 123 45678');
      await form.getByRole('button', { name: 'Create candidate' }).click();
      await expect(r.getByText(`Candidate "${CANDIDATE}" created successfully.`)).toBeVisible();
      const row = await findRow(r, SEARCH_CANDIDATE, EMAIL);
      await expect(row).toContainText(CANDIDATE);
      await expect(row).toContainText(EMAIL);
    });

    await test.step(`In the pipeline she adds ${CANDIDATE}'s application to "${JOB}" (Applied)`, async () => {
      await openPipeline(r);
      await expect(column(r, 'Applied')).toContainText('No applications');
      await r.getByRole('button', { name: 'Add application' }).click();
      await dialogFocused(r);
      await chooseInDialog(r, 'Job opening', new RegExp(`^${JOB} \\(JOB-`));
      await chooseInDialog(r, 'Candidate', `${CANDIDATE} (${EMAIL})`);
      await dialog(r).getByRole('button', { name: 'Create application' }).click();
      await expect(r.getByText('Application added.')).toBeVisible();
      await expect(card(r, 'Applied')).toContainText(`Applied ${todayIso()}`);
    });

    await test.step('She moves the application to Screening', async () => {
      await cardAction(r, 'Applied', 'Move to Screening');
      await expect(r.getByText(`${CANDIDATE} moved to Screening.`)).toBeVisible();
      await expect(card(r, 'Screening')).toBeVisible();
    });

    await test.step('She books an interview with Su Myat Noe for today: the stage moves to Interview by itself', async () => {
      await openMenu(r, 'Recruitment', 'Interviews');
      await expect(r.getByRole('heading', { name: 'Interviews', level: 1 })).toBeVisible();
      await loaded(r);
      await r.getByRole('button', { name: 'Add interview' }).click();
      await dialogFocused(r);
      const form = dialog(r);
      await chooseInDialog(r, 'Application', `${CANDIDATE} — ${JOB}`);
      await chooseInDialog(r, 'Round', 'HR');
      await chooseInDialog(r, 'Interviewer', INTERVIEWER);
      // Today (the form's default date): a future interview cannot be marked Completed before
      // its day, and the flow records the result right away.
      await expect(form.getByLabel('Date')).toHaveValue(shownDate(todayIso()));
      await form.getByLabel('Duration (minutes)').fill('30');
      await form.getByLabel('Room or link').fill(ROOM);
      // The interviewer cannot be double booked: on a clash with another of her interviews
      // (other runs book her too), the next slot is tried.
      const created = r.getByText(`Interview "${CANDIDATE} — ${JOB}" created successfully.`);
      const clash = form.getByText(/already has an interview/).first();
      const start = 8 * 60 + 15 * Math.floor(Math.random() * 30);
      for (let i = 0; i < 12 && !(await created.isVisible()); i++) {
        const minutes = (start + i * 35) % (9 * 60);
        const time = `${String(8 + Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
        await form.getByLabel('Start time').fill(time);
        await form.getByRole('button', { name: 'Create interview' }).click();
        await expect(created.or(clash)).toBeVisible({ timeout: 15_000 });
      }
      await expect(created).toBeVisible();
      await expect(await interviewRow(r)).toContainText('Scheduled');

      await openPipeline(r);
      await expect(card(r, 'Interview')).toBeVisible();
    });

    await test.step('Selecting her before the interview has a result is refused', async () => {
      await cardAction(r, 'Interview', 'Move to Selected');
      await expect(
        r.getByText(
          /Selecting a candidate needs a completed interview with a "Hire" recommendation/,
        ),
      ).toBeVisible();
      await expect(card(r, 'Interview')).toBeVisible();
    });

    await test.step('After the interview she records it as Completed, score 5, "Strong hire"', async () => {
      const row = await interviewRow(r);
      await rowMenu(row, 'Edit');
      await dialogFocused(r);
      const form = dialog(r);
      await chooseInDialog(r, 'Status', 'Completed');
      await form.getByLabel('Score (1–5)').fill('5');
      await chooseInDialog(r, 'Recommendation', 'Strong hire');
      await form
        .getByLabel('Feedback')
        .fill(`Fictional feedback: clear and structured answers (${RUN_ID}).`);
      await form.getByRole('button', { name: 'Save changes' }).click();
      await expect(
        r.getByText(`Interview "${CANDIDATE} — ${JOB}" updated successfully.`),
      ).toBeVisible();
      await expect(row).toContainText('Completed');
      await expect(row).toContainText('5 / 5');
    });

    await test.step(`She moves ${CANDIDATE} to Selected`, async () => {
      await openPipeline(r);
      await cardAction(r, 'Interview', 'Move to Selected');
      await expect(r.getByText(`${CANDIDATE} moved to Selected.`)).toBeVisible();
      await expect(card(r, 'Selected')).toBeVisible();
    });

    await test.step('The opening had one vacancy, so it is now Filled', async () => {
      await openMenu(r, 'Recruitment', 'Job Openings');
      await loaded(r);
      const row = await openingRow(r);
      await expect(row).toContainText('Filled');
      await expect(row).toContainText('1 / 1');
    });

    await test.step('Rejecting needs a reason; with one (the candidate declined) the vacancy is Open again', async () => {
      await openPipeline(r);
      await cardAction(r, 'Selected', /Reject/);
      await dialogFocused(r);
      await alertDialog(r).getByRole('button', { name: 'Reject' }).click();
      await expect(alertDialog(r)).toBeVisible();
      await expect(
        alertDialog(r)
          .getByText(/required/i)
          .first(),
      ).toBeVisible();
      await alertDialog(r).getByLabel('Reason').fill(`${RUN_ID} the candidate declined the offer`);
      await alertDialog(r).getByRole('button', { name: 'Reject' }).click();
      await expect(r.getByText(`${CANDIDATE} rejected.`)).toBeVisible();
      await expect(card(r, 'Rejected')).toContainText('declined the offer');

      await openMenu(r, 'Recruitment', 'Job Openings');
      await loaded(r);
      const row = await openingRow(r);
      await expect(row).toContainText('Open');
      await expect(row).toContainText('0 / 1');
    });

    await test.step('HR finds no employee for the candidate: selecting does not hire anyone', async () => {
      await openMenu(page, 'Employees', 'Employee List');
      await loaded(page);
      // Wait for the list's answer to this search, then look at what it shows.
      const answer = page.waitForResponse(
        (res) => res.url().includes('/api/employees/query') && res.url().includes(RUN_ID),
      );
      await page.getByRole('searchbox', { name: /Search by employee code/ }).fill(LAST_NAME);
      const res = await answer;
      // The list can drop a request it replaced, and then the browser keeps no body: ask again.
      const found = (await res
        .json()
        .catch(async () => (await page.request.get(res.url())).json())) as { total: number };
      expect(found.total, 'employees named like the candidate').toBe(0);
      await loaded(page);
      await expect(rows(page).filter({ hasText: CANDIDATE })).toHaveCount(0);
    });

    await test.step('The recruiter closes the opening (it has an applicant, so it cannot be deleted)', async () => {
      const row = await openingRow(r);
      await rowMenu(row, 'Close opening');
      await expect(alertDialog(r)).toContainText('will stop accepting applications');
      await alertDialog(r).getByRole('button', { name: 'Close opening' }).click();
      await expect(r.getByText(`"${JOB}" is now closed.`)).toBeVisible();
      await expect(row).toContainText('Closed');
    });
  } finally {
    await cleanUp(page);
    await endPeople(page, testInfo);
  }
});

interface JobRow extends Versioned {
  title: string;
  status: string;
}
interface ApplicationRow extends Versioned {
  jobOpeningId: number;
  candidateId: number;
  stage: string;
}
interface CandidateRow extends Versioned {
  lastName: string;
}

/**
 * Finishes the clean-up of this run when the test stopped half-way (after a full run there is
 * nothing left to do): removes applications still at Applied, rejects the others (which cancels
 * their booked interviews), deletes the vacancy and candidate when nothing uses them, and closes
 * the vacancy otherwise. Only records named with this run's id are touched.
 */
async function cleanUp(page: Page) {
  const ourJobs = async () =>
    ((await call<JobRow[]>(page, 'GET', '/api/job-openings')).json ?? []).filter((j) =>
      j.title.includes(RUN_ID),
    );
  const ourApplications = async (jobIds: Set<number>) =>
    ((await call<ApplicationRow[]>(page, 'GET', '/api/applications')).json ?? []).filter((a) =>
      jobIds.has(a.jobOpeningId),
    );

  const jobs = await ourJobs();
  for (const a of await ourApplications(new Set(jobs.map((j) => j.id)))) {
    if (a.stage === 'Applied') {
      await call(page, 'DELETE', `/api/applications/${a.id}`, { rowVersion: a.rowVersion });
    } else if (a.stage !== 'Rejected') {
      await call(page, 'POST', `/api/applications/${a.id}/stage`, {
        rowVersion: a.rowVersion,
        stage: 'Rejected',
        reason: `${RUN_ID} clean-up after a stopped test`,
      });
    }
  }

  const left = await ourJobs();
  const applications = await ourApplications(new Set(left.map((j) => j.id)));
  for (const j of left) {
    if (!applications.some((a) => a.jobOpeningId === j.id)) {
      await call(page, 'DELETE', `/api/job-openings/${j.id}`, { rowVersion: j.rowVersion });
    } else if (['Draft', 'Open', 'On Hold'].includes(j.status)) {
      await call(page, 'POST', `/api/job-openings/${j.id}/close`, { rowVersion: j.rowVersion });
    }
  }

  const candidates = (await call<CandidateRow[]>(page, 'GET', '/api/candidates')).json ?? [];
  for (const c of candidates.filter((c) => c.lastName.includes(RUN_ID))) {
    if (!applications.some((a) => a.candidateId === c.id)) {
      await call(page, 'DELETE', `/api/candidates/${c.id}`, { rowVersion: c.rowVersion });
    }
  }
}
