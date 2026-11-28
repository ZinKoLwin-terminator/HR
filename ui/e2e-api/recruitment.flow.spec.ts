import { expect, Locator, Page, test } from '@playwright/test';
import {
  alertDialog,
  blockWebFonts,
  chooseInDialog,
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
 * Recruitment flows on the real system (UI → API → local database), signed in as an HR
 * Administrator who acts as the recruiter. Every test opens its own vacancy and its own fictional
 * candidates, all named with the run id (RS-...), and never touches the seeded openings or
 * candidates. Interviews are booked with Thura Aung (EMP001) as the interviewer; in reality he
 * would record the outcome himself, here the recruiter records it for him.
 *
 * The system has no Offer or Hire stage: Selected is the last stage, and it does NOT create an
 * employee (HR adds the new hire under Employees, scenario X-08). So these flows end at Selected.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 10 (REC-..) where one exists.
 */

const SEARCH_OPENING = /Search by code or title/;
const SEARCH_CANDIDATE = /Search by name, email or employer/;
const DEPARTMENT = 'Human Resources';
const HIRING_MANAGER = 'Su Myat Noe (EMP002)';
const INTERVIEWER = 'Thura Aung (EMP001)';
const NEXT_YEAR = new Date().getFullYear() + 1;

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

/** Today in the browser's time zone, as yyyy-MM-dd (the form's default date). */
function isoDay(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface Opening {
  title: string;
  code: string;
}
interface Candidate {
  name: string;
  email: string;
}

const column = (page: Page, stage: string) =>
  page.getByRole('region', { name: new RegExp(`^${stage} \\d+$`) });
const card = (page: Page, stage: string, name: string) =>
  column(page, stage).getByRole('listitem').filter({ hasText: name });

async function createOpening(page: Page, title: string, vacancies = 1): Promise<Opening> {
  return step(`The recruiter drafts the vacancy "${title}"`, async () => {
    await page.goto('/recruitment/job-openings');
    await openDialog(page, 'Add job opening');
    await dialog(page).getByLabel('Job title').fill(title);
    await chooseInDialog(page, 'Department', DEPARTMENT);
    await chooseInDialog(page, 'Hiring manager', HIRING_MANAGER);
    await dialog(page).getByLabel('Vacancies').fill(String(vacancies));
    await dialog(page).getByLabel('Closing date').fill(`${NEXT_YEAR}-03-31`);
    await dialog(page).getByLabel('Description').fill(`Fictional vacancy for test run ${RUN_ID}.`);
    await dialog(page).getByRole('button', { name: 'Create job opening' }).click();
    await expect(page.getByText(`Job opening "${title}" created successfully.`)).toBeVisible();
    const row = await findOne(page, SEARCH_OPENING, title);
    await expect(row, 'a new vacancy starts as a draft').toContainText('Draft');
    const code = /JOB-\d{4}-\d{3}/.exec(await row.innerText())?.[0];
    expect(code, 'the vacancy gets a JOB-yyyy-nnn code').toBeTruthy();
    return { title, code: code! };
  });
}

async function publish(page: Page, opening: Opening) {
  await step(`The recruiter publishes ${opening.code} so it accepts applications`, async () => {
    const row = await findOne(page, SEARCH_OPENING, opening.title);
    await rowMenu(row, 'Publish');
    await expect(page.getByText(`"${opening.title}" is now open.`)).toBeVisible();
    await expect(row).toContainText('Open');
  });
}

async function createCandidate(page: Page, firstName: string, typedEmail?: string) {
  const lastName = RUN_ID;
  const name = `${firstName} ${lastName}`;
  const email = `${firstName}.${RUN_ID}@candidate.example`.toLowerCase();
  return step(`The recruiter records the fictional candidate ${name}`, async () => {
    await page.goto('/recruitment/candidates');
    await openDialog(page, 'Add candidate');
    await dialog(page).getByLabel('First name').fill(firstName);
    await dialog(page).getByLabel('Last name').fill(lastName);
    await dialog(page)
      .getByLabel('Email')
      .fill(typedEmail ?? email);
    await dialog(page).getByLabel('Phone').fill('+95 9 123 45678');
    await dialog(page).getByLabel('Years of experience').fill('3');
    await dialog(page).getByLabel('Current employer').fill('Fictional Trading Co.');
    await dialog(page).getByRole('button', { name: 'Create candidate' }).click();
    await expect(page.getByText(`Candidate "${name}" created successfully.`)).toBeVisible();
    return { name, email } satisfies Candidate;
  });
}

/** Opens the pipeline narrowed to one vacancy. */
async function openPipeline(page: Page, opening: Opening) {
  await page.goto('/recruitment/pipeline');
  await loaded(page);
  await expect(column(page, 'Applied')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Toggle filters' }).click();
  const filters = page.getByRole('dialog', { name: 'Filters' });
  await openSelect(filters.getByRole('combobox', { name: 'Job opening' }));
  await page.getByRole('option', { name: `${opening.title} (${opening.code})` }).click();
  await filters.getByRole('button', { name: 'Done' }).click();
  await expect(filters).toHaveCount(0);
}

async function addApplication(page: Page, opening: Opening, candidate: Candidate) {
  await step(
    `${candidate.name} applies for ${opening.code} (recorded by the recruiter)`,
    async () => {
      await page.goto('/recruitment/pipeline');
      await loaded(page);
      await expect(async () => {
        if (!(await dialog(page).isVisible())) {
          await page.getByRole('button', { name: 'Add application' }).click();
        }
        await expect(dialog(page)).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 20_000 });
      await dialogFocused(page);
      await chooseInDialog(page, 'Job opening', `${opening.title} (${opening.code})`);
      await chooseInDialog(page, 'Candidate', `${candidate.name} (${candidate.email})`);
      await dialog(page).getByRole('button', { name: 'Create application' }).click();
      await expect(page.getByText('Application added.')).toBeVisible();
    },
  );
}

async function cardAction(page: Page, stage: string, name: string, action: string | RegExp) {
  const c = card(page, stage, name);
  await c.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: action }).click();
}

async function moveTo(
  page: Page,
  opening: Opening,
  candidate: Candidate,
  from: string,
  to: string,
) {
  await step(`The recruiter moves ${candidate.name} from ${from} to ${to}`, async () => {
    await openPipeline(page, opening);
    await cardAction(page, from, candidate.name, `Move to ${to}`);
    await expect(page.getByText(`${candidate.name} moved to ${to}.`)).toBeVisible();
    await expect(card(page, to, candidate.name)).toBeVisible();
  });
}

/**
 * Books an interview with Thura Aung. The interviewer cannot be double booked, so a time that
 * clashes with one of his other interviews is skipped for the next free slot.
 */
async function scheduleInterview(
  page: Page,
  opening: Opening,
  candidate: Candidate,
  date: string,
): Promise<string> {
  return step(`The recruiter books an interview for ${candidate.name} on ${date}`, async () => {
    await page.goto('/recruitment/interviews');
    await openDialog(page, 'Add interview');
    await chooseInDialog(page, 'Application', `${candidate.name} — ${opening.title}`);
    await chooseInDialog(page, 'Round', 'Technical');
    await chooseInDialog(page, 'Interviewer', INTERVIEWER);
    await dialog(page).getByLabel('Date').fill(date);
    await dialog(page).getByLabel('Duration (minutes)').fill('30');
    await dialog(page).getByLabel('Room or link').fill(`Fictional room ${RUN_ID}`);
    const created = page.getByText(/Interview ".*" created successfully\./);
    const clash = dialog(page)
      .getByText(/already has an interview/)
      .first();
    // Start somewhere in the working day, then try later slots on a clash.
    const start = 8 * 60 + 15 * Math.floor(Math.random() * 30);
    for (let i = 0; i < 12; i++) {
      const minutes = (start + i * 35) % (9 * 60);
      const time = `${String(8 + Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
      await dialog(page).getByLabel('Start time').fill(time);
      await dialog(page).getByRole('button', { name: 'Create interview' }).click();
      await expect(created.or(clash)).toBeVisible({ timeout: 15_000 });
      if (await created.isVisible()) return time;
    }
    throw new Error('No free interview slot for the interviewer.');
  });
}

async function interviewRow(page: Page, candidate: Candidate): Promise<Locator> {
  await page.goto('/recruitment/interviews');
  await listLoaded(page);
  return rows(page).filter({ hasText: candidate.name }).first();
}

async function closeOpening(page: Page, opening: Opening) {
  await step(
    `The recruiter closes ${opening.code} (clean-up: a vacancy with applicants cannot be deleted)`,
    async () => {
      await page.goto('/recruitment/job-openings');
      const row = await findOne(page, SEARCH_OPENING, opening.title);
      await rowMenu(row, 'Close opening');
      await expect(alertDialog(page)).toContainText('will stop accepting applications');
      await alertDialog(page).getByRole('button', { name: 'Close opening' }).click();
      await expect(page.getByText(`"${opening.title}" is now closed.`)).toBeVisible();
      await expect(row).toContainText('Closed');
    },
  );
}

test(
  'REC-RS-01: vacancy → candidate → screening → interview → selected fills the vacancy',
  flow(
    'REC-RS-01',
    'A department needs one new person. The recruiter drafts a vacancy and publishes it, records ' +
      'a candidate and his application, screens him and books an interview with the interviewer ' +
      '(Thura Aung). The business expects that nobody is selected without a completed interview ' +
      'that recommends hiring. After the interviewer gives "Strong hire" (here recorded by the ' +
      'recruiter on his behalf), the candidate is selected, and because the only vacancy is now ' +
      'taken, the opening becomes Filled by itself. Selecting does not create an employee: HR adds ' +
      'the new hire under Employees separately (not done here). Finally the selection is undone ' +
      '(the candidate declines), which opens the vacancy again, and the recruiter closes it.',
  ),
  async ({ page }) => {
    // A long flow with its own clean-up: under slow-mo it needs more than the 90 s default.
    test.slow();
    const opening = await createOpening(page, `RS Test Analyst ${RUN_ID}`); // REC-01
    await publish(page, opening); // REC-05

    // REC-10: the email is stored trimmed and in lower case.
    const typed = `  Mya.${RUN_ID}@Candidate.Example `;
    const candidate = await createCandidate(page, 'Mya', typed);
    await step('The candidate email is stored trimmed and in lower case', async () => {
      const row = await findOne(page, SEARCH_CANDIDATE, candidate.email);
      await expect(row).toContainText(candidate.email);
    });

    await addApplication(page, opening, candidate); // REC-13
    await step('The new application waits at Applied with today as its date', async () => {
      await openPipeline(page, opening);
      await expect(card(page, 'Applied', candidate.name)).toContainText(`Applied ${isoDay()}`);
    });

    await moveTo(page, opening, candidate, 'Applied', 'Screening'); // REC-16

    // REC-26: booking an interview moves a screened candidate to the Interview stage.
    await scheduleInterview(page, opening, candidate, isoDay());
    await step('Booking the interview moved the candidate to the Interview stage', async () => {
      await openPipeline(page, opening);
      await expect(card(page, 'Interview', candidate.name)).toBeVisible();
    });

    // REC-18: no selection without a completed "Hire" interview.
    await step('Selecting before the interview has a result is refused', async () => {
      await cardAction(page, 'Interview', candidate.name, 'Move to Selected');
      await expect(
        page.getByText(
          /Selecting a candidate needs a completed interview with a "Hire" recommendation/,
        ),
      ).toBeVisible();
      await expect(card(page, 'Interview', candidate.name)).toBeVisible();
    });

    await step('The interviewer records the result: score 5, "Strong hire"', async () => {
      const row = await interviewRow(page, candidate);
      await expect(row).toContainText('Scheduled');
      await rowMenu(row, 'Edit');
      await dialogFocused(page);
      await chooseInDialog(page, 'Status', 'Completed');
      await dialog(page).getByLabel('Score (1–5)').fill('5');
      await chooseInDialog(page, 'Recommendation', 'Strong hire');
      await dialog(page)
        .getByLabel('Feedback')
        .fill(`Fictional: strong analytical skills (${RUN_ID}).`);
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByText(/Interview ".*" updated successfully\./)).toBeVisible();
      await expect(row).toContainText('Completed');
      await expect(row).toContainText('5 / 5');
    });

    await moveTo(page, opening, candidate, 'Interview', 'Selected'); // REC-19

    // REC-21: the last vacancy taken → Filled by itself.
    await step('With its only vacancy taken, the opening is Filled by itself', async () => {
      await page.goto('/recruitment/job-openings');
      const row = await findOne(page, SEARCH_OPENING, opening.title);
      await expect(row).toContainText('Filled');
      await expect(row).toContainText('1 / 1');
      await row.getByRole('button', { name: /^Actions for/ }).click();
      await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveCount(0);
      await expect(page.getByRole('menuitem', { name: 'Close opening' })).toHaveCount(0);
      await page.keyboard.press('Escape');
    });

    await step(
      'The candidate declines, so the recruiter rejects the selection with a reason',
      async () => {
        await openPipeline(page, opening);
        await cardAction(page, 'Selected', candidate.name, /Reject/);
        await dialogFocused(page);
        await alertDialog(page).getByLabel('Reason').fill(`${RUN_ID} candidate declined the offer`);
        await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
        await expect(page.getByText(`${candidate.name} rejected.`)).toBeVisible();
        await expect(card(page, 'Rejected', candidate.name)).toContainText('declined the offer');
      },
    );

    await step('The vacancy is open again for other candidates', async () => {
      await page.goto('/recruitment/job-openings');
      const row = await findOne(page, SEARCH_OPENING, opening.title);
      await expect(row).toContainText('Open');
      await expect(row).toContainText('0 / 1');
    });

    await closeOpening(page, opening); // REC-05
  },
);

test(
  'REC-RS-02: rejecting needs a reason and cancels the booked interview',
  flow(
    'REC-RS-02',
    'After screening, the recruiter books an interview for next week, then decides the ' +
      'candidate does not fit. A rejection must give a reason, so the hiring record explains the ' +
      'decision. Rejecting is final for that application, and the interview that was still booked ' +
      'is cancelled by itself, so the interviewer does not keep a slot for nobody.',
  ),
  async ({ page }) => {
    // A long flow with its own clean-up: under slow-mo it needs more than the 90 s default.
    test.slow();
    const opening = await createOpening(page, `RS Test Coordinator ${RUN_ID}`);
    await publish(page, opening);
    const candidate = await createCandidate(page, 'Kyaw');
    await addApplication(page, opening, candidate);
    await moveTo(page, opening, candidate, 'Applied', 'Screening');
    const nextWeek = isoDay(7);
    await scheduleInterview(page, opening, candidate, nextWeek);

    // REC-20: a rejection needs a reason.
    await step('The recruiter tries to reject without a reason and is stopped', async () => {
      await openPipeline(page, opening);
      await expect(card(page, 'Interview', candidate.name)).toContainText(`on ${nextWeek}`);
      await cardAction(page, 'Interview', candidate.name, /Reject/);
      await dialogFocused(page);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(alertDialog(page)).toBeVisible();
      await expect(
        alertDialog(page)
          .getByText(/required/i)
          .first(),
      ).toBeVisible();
    });

    await step('The recruiter gives a reason and rejects the application', async () => {
      await alertDialog(page).getByLabel('Reason').fill(`${RUN_ID} skills do not match the role`);
      await alertDialog(page).getByRole('button', { name: 'Reject' }).click();
      await expect(page.getByText(`${candidate.name} rejected.`)).toBeVisible();
      const rejected = card(page, 'Rejected', candidate.name);
      await expect(rejected).toContainText('skills do not match the role');
      await rejected.getByRole('button', { name: `Actions for ${candidate.name}` }).click();
      await expect(page.getByRole('menuitem')).toHaveText([/No actions available/]);
      await page.keyboard.press('Escape');
    });

    // REC-23: rejection cancels scheduled interviews.
    await step('The booked interview was cancelled by the rejection', async () => {
      const row = await interviewRow(page, candidate);
      await expect(row).toContainText('Cancelled');
      await rowMenu(row, 'View details');
      await expect(dialog(page)).toContainText('Cancelled: the application was rejected.');
      await page.keyboard.press('Escape');
    });

    await closeOpening(page, opening);
  },
);

test(
  'REC-RS-03: house rules — no double applications, protected records, clean removal',
  flow(
    'REC-RS-03',
    'The recruiter keeps the hiring records clean. A candidate is known by one email address, so ' +
      'the same address cannot be recorded twice. A candidate applies to a vacancy only once. A ' +
      'vacancy on hold takes no new applications. Records that others depend on are protected: ' +
      'a vacancy or a candidate with an application cannot be deleted. An application entered by ' +
      'mistake can be removed while it is still at Applied, after which the candidate and the ' +
      'vacancy can be deleted too, leaving nothing behind.',
  ),
  async ({ page }) => {
    // A long flow with its own clean-up: under slow-mo it needs more than the 90 s default.
    test.slow();
    const opening = await createOpening(page, `RS Test Assistant ${RUN_ID}`);

    await step('A closing date before the posting date is refused', async () => {
      const row = await findOne(page, SEARCH_OPENING, opening.title);
      await rowMenu(row, 'Edit');
      await dialogFocused(page);
      await dialog(page).getByLabel('Closing date').fill('2020-01-01');
      await dialog(page).getByRole('button', { name: 'Save changes' }).click();
      await expect(
        dialog(page)
          .getByText(/closing date cannot be before the posting date/i)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      const discard = alertDialog(page).getByRole('button', { name: /Discard/ });
      if (await discard.isVisible()) await discard.click();
    });

    await publish(page, opening);
    const candidate = await createCandidate(page, 'Aye');

    // REC-11: one candidate per email address, whatever the letter case.
    await step('The same email in other letters is refused as a second candidate', async () => {
      await openDialog(page, 'Add candidate');
      await dialog(page).getByLabel('First name').fill('Aye');
      await dialog(page).getByLabel('Last name').fill(`${RUN_ID} Copy`);
      await dialog(page).getByLabel('Email').fill(candidate.email.toUpperCase());
      await dialog(page).getByLabel('Phone').fill('+95 9 123 45678');
      await dialog(page).getByRole('button', { name: 'Create candidate' }).click();
      await expect(
        dialog(page)
          .getByText(/already exists/)
          .first(),
      ).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      const discard = alertDialog(page).getByRole('button', { name: /Discard/ });
      if (await discard.isVisible()) await discard.click();
    });

    // REC-14: a vacancy on hold takes no applications.
    await step('A vacancy on hold is not offered for new applications', async () => {
      await page.goto('/recruitment/job-openings');
      const row = await findOne(page, SEARCH_OPENING, opening.title);
      await rowMenu(row, 'Put on hold');
      await expect(page.getByText(`"${opening.title}" is now on hold.`)).toBeVisible();
      await page.goto('/recruitment/pipeline');
      await loaded(page);
      await page.getByRole('button', { name: 'Add application' }).click();
      await dialogFocused(page);
      await openSelect(dialog(page).getByRole('combobox', { name: 'Job opening' }));
      await expect(page.getByRole('option', { name: new RegExp(opening.code) })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    });

    await step('The recruiter resumes the vacancy', async () => {
      await page.goto('/recruitment/job-openings');
      const row = await findOne(page, SEARCH_OPENING, opening.title);
      await rowMenu(row, 'Resume');
      await expect(page.getByText(`"${opening.title}" is now open.`)).toBeVisible();
    });

    await addApplication(page, opening, candidate);

    // REC-15: one application per candidate and vacancy.
    await step(
      'A second application of the same candidate to the same vacancy is refused',
      async () => {
        await page.getByRole('button', { name: 'Add application' }).click();
        await dialogFocused(page);
        await chooseInDialog(page, 'Job opening', `${opening.title} (${opening.code})`);
        await chooseInDialog(page, 'Candidate', `${candidate.name} (${candidate.email})`);
        await dialog(page).getByRole('button', { name: 'Create application' }).click();
        await expect(
          page.getByText('This candidate has already applied for this job.').first(),
        ).toBeVisible();
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
        const discard = alertDialog(page).getByRole('button', { name: /Discard/ });
        if (await discard.isVisible()) await discard.click();
      },
    );

    // REC-17 / REC-25: only the next stage is offered, and no interview before screening.
    await step(
      'At Applied the only way forward is Screening, and no interview can be booked yet',
      async () => {
        await openPipeline(page, opening);
        await card(page, 'Applied', candidate.name)
          .getByRole('button', { name: `Actions for ${candidate.name}` })
          .click();
        await expect(page.getByRole('menuitem', { name: /^Move to/ })).toHaveText([
          /Move to Screening/,
        ]);
        await page.keyboard.press('Escape');
        await page.goto('/recruitment/interviews');
        await openDialog(page, 'Add interview');
        await openSelect(dialog(page).getByRole('combobox', { name: 'Application' }));
        await expect(page.getByRole('option', { name: new RegExp(candidate.name) })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await dialog(page).getByRole('button', { name: 'Cancel' }).click();
      },
    );

    // REC-34: records in use are protected.
    await step(
      'The vacancy and the candidate cannot be deleted while the application exists',
      async () => {
        await page.goto('/recruitment/job-openings');
        const job = await findOne(page, SEARCH_OPENING, opening.title);
        await job.getByRole('button', { name: /^Actions for/ }).click();
        await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await page.goto('/recruitment/candidates');
        const person = await findOne(page, SEARCH_CANDIDATE, candidate.email);
        await person.getByRole('button', { name: /^Actions for/ }).click();
        await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
        await page.keyboard.press('Escape');
      },
    );

    await step('The application entered by mistake is removed after confirmation', async () => {
      await openPipeline(page, opening);
      await cardAction(page, 'Applied', candidate.name, 'Remove application');
      await expect(alertDialog(page)).toContainText('permanently removed');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Application of ${candidate.name} removed.`)).toBeVisible();
      await expect(card(page, 'Applied', candidate.name)).toHaveCount(0);
    });

    await step('Now the candidate and the vacancy can be deleted', async () => {
      await page.goto('/recruitment/candidates');
      const person = await findOne(page, SEARCH_CANDIDATE, candidate.email);
      await rowMenu(person, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Candidate "${candidate.name}" deleted.`)).toBeVisible();

      await page.goto('/recruitment/job-openings');
      const job = await findOne(page, SEARCH_OPENING, opening.title);
      await rowMenu(job, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Job opening "${opening.title}" deleted.`)).toBeVisible();
      await expect(rows(page).filter({ hasText: opening.title })).toHaveCount(0);
    });
  },
);
