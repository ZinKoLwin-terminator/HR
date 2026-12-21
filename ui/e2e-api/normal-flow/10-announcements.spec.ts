/**
 * Flow 10: announcements (normal flow) on the real system (UI → API → local database).
 *
 * Su Myat Noe (HR Administrator, the saved session) writes an announcement as a Draft for one
 * person, asks for a read confirmation and publishes it (Draft -> Published): the person gets a
 * notification. The person reads it in My Announcements and confirms. Su Myat Noe sees "1 of 1
 * read", schedules a second draft for later (Draft -> Scheduled -> back to Draft) and finally
 * withdraws the first one (Published -> Withdrawn), which the person then no longer sees.
 *
 * Where the real system differs from the demo: the guide's reader, EMP005 Daniel Carter, has a
 * real account whose password the test never uses, so a current employee without an account gets
 * a throwaway Employee account (generated password, never printed) and stands in for him. The real
 * database has no sample announcements. Nothing is published for everybody (that would notify
 * every account): both announcements are for the one person only.
 *
 * What stays in the database: the withdrawn announcement (a published one cannot be deleted, only
 * withdrawn) with its audience, its read and confirmation receipt and the person's notification,
 * and app.ActivityLog entries. Removed at the end: the second draft (deleted on the screen) and
 * the person's account (endPeople). A safety net (afterAll) deletes or withdraws this run's
 * announcements (the run id is in their titles) if the test stopped half-way.
 *
 * Guide: Flow 10
 */
import { Browser, Locator, Page } from '@playwright/test';
import { loaded, openSelect } from '../helpers';
import { call } from '../payroll-support';
import { SESSION_FILE } from '../session';
import {
  chooseFilter,
  endPeople,
  expect,
  openMenu,
  Person,
  personWithRole,
  requireWritesForNormalFlow,
  RUN_ID,
  test,
} from './helpers';

requireWritesForNormalFlow();
test.describe.configure({ mode: 'serial' });
test.use({ actionTimeout: 15_000 });

const TITLE = `Lift maintenance on Saturday ${RUN_ID}`;
const SCHEDULED_TITLE = `Lift maintenance, second visit ${RUN_ID}`;

interface AnnouncementDto {
  id: number;
  title: string;
  state: string;
  rowVersion: string;
}

/** The confirm box of an action (a plain dialog, or an alert dialog for a destructive one). */
const confirmBox = (page: Page) => page.getByRole('alertdialog').or(page.getByRole('dialog'));

async function chooseOption(page: Page, label: string, option: string) {
  await openSelect(page.getByRole('combobox', { name: label }));
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Opens Announcements from the sidebar and waits for the list. */
async function openAnnouncements(page: Page) {
  await openMenu(page, '', 'Announcements');
  await expect(page).toHaveURL(/\/announcements$/);
  await expect(page.getByRole('heading', { name: 'Announcements', level: 1 })).toBeVisible();
  await loaded(page);
}

/** Opens one of this run's announcements from the list (searched by its title). */
async function openFromList(page: Page, title: string) {
  await openAnnouncements(page);
  await page.getByRole('searchbox', { name: /Search announcements/ }).fill(title);
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible({
    timeout: 15_000,
  });
  await loaded(page);
}

/** Writes a draft for the person and saves it; the app then shows its edit page. */
async function writeDraftFor(
  page: Page,
  person: Person,
  texts: { title: string; summary: string; body: string },
) {
  await page.getByRole('link', { name: 'New announcement' }).click();
  await expect(page.getByRole('heading', { name: 'New announcement' })).toBeVisible();
  await loaded(page);
  await page.getByRole('textbox', { name: 'Title' }).fill(texts.title);
  await page.getByRole('textbox', { name: 'Summary' }).fill(texts.summary);
  await page.getByRole('textbox', { name: 'Message' }).fill(texts.body);
  await chooseOption(page, 'Category', 'Safety');
  await chooseOption(page, 'Priority', 'Important');
  await page.getByRole('checkbox', { name: 'Ask people to confirm they read it' }).check();
  await page.getByRole('radio', { name: 'Chosen groups or people' }).check();
  await page.getByRole('combobox', { name: 'Add a person' }).fill(person.employeeCode);
  await page
    .getByRole('option', { name: new RegExp(`^\\s*${person.employeeCode} · ${person.name}`) })
    .click();
  await expect(page.getByRole('list', { name: 'Chosen' })).toContainText(
    `Employee: ${person.name} (${person.employeeCode})`,
  );
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved. Publish it from its page.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Edit announcement' })).toBeVisible();
  await loaded(page);
}

/** A date and time two days from now, for a datetime-local field (yyyy-MM-ddTHH:mm). */
function inTwoDays(): string {
  const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
}

/** Deletes this run's drafts and scheduled announcements and withdraws its published ones. */
async function cleanUp(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ storageState: SESSION_FILE, baseURL });
  const page = await context.newPage();
  try {
    await page.goto('/announcements');
    const found = await call<{ items: AnnouncementDto[] }>(
      page,
      'GET',
      `/api/announcements/query?pageIndex=0&pageSize=50&search=${encodeURIComponent(RUN_ID)}`,
    );
    for (const item of (found.json?.items ?? []).filter((a) => a.title.includes(RUN_ID))) {
      let current = (await call<AnnouncementDto>(page, 'GET', `/api/announcements/${item.id}`))
        .json;
      if (!current) continue;
      if (current.state === 'Scheduled') {
        const back = await call<AnnouncementDto>(
          page,
          'POST',
          `/api/announcements/${item.id}/unschedule`,
          { rowVersion: current.rowVersion },
        );
        if (back.status !== 200) continue;
        current = back.json;
      }
      if (current.state === 'Draft') {
        await call(page, 'DELETE', `/api/announcements/${item.id}`, {
          rowVersion: current.rowVersion,
        });
      } else if (current.state === 'Published' || current.state === 'Expired') {
        await call(page, 'POST', `/api/announcements/${item.id}/withdraw`, {
          rowVersion: current.rowVersion,
        });
      }
    }
  } finally {
    await context.close();
  }
}

test.afterAll(async ({ browser }, testInfo) => {
  if (process.env['HRMS_E2E_ALLOW_WRITES'] !== '1') return;
  await cleanUp(browser, String(testInfo.project.use.baseURL));
});

/** The person's "My Announcements" row of an announcement (the list became a table). */
const myItem = (page: Page, title: string): Locator =>
  page.getByRole('table', { name: 'Announcements' }).getByRole('row').filter({
    hasText: title,
  });

test('Flow 10: announcements, from a draft to read, confirmed and withdrawn', async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(300_000);
  let reader!: Person;
  try {
    await test.step('An employee without an account gets an Employee account and signs in (stands in for Daniel Carter)', async () => {
      await page.goto('/dashboard');
      await loaded(page);
      reader = await personWithRole(page, browser, testInfo, 'Employee');
    });

    await test.step('Su Myat Noe opens Announcements', async () => {
      await openAnnouncements(page);
      await expect(page.getByRole('link', { name: 'New announcement' })).toBeVisible();
    });

    await test.step('Save draft on an empty form shows what is missing', async () => {
      await page.getByRole('link', { name: 'New announcement' }).click();
      await expect(page.getByRole('heading', { name: 'New announcement' })).toBeVisible();
      await loaded(page);
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page.getByText('Title is required.')).toBeVisible();
      await expect(page.getByText('Summary is required.')).toBeVisible();
      await expect(page.getByText('Message is required.')).toBeVisible();
      await page.getByRole('link', { name: 'Cancel', exact: true }).click();
      await expect(page).toHaveURL(/\/announcements$/);
    });

    await test.step('Write the lift maintenance announcement for the employee and save the draft', async () => {
      await writeDraftFor(page, reader, {
        title: TITLE,
        summary: 'The lift is out of service on Saturday from 08:00 to 12:00.',
        body: 'Please use the stairs on Saturday morning while the lift is serviced. Fictional sample text.',
      });
    });

    await test.step('Open the announcement page and publish it now', async () => {
      await page.getByRole('link', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
      await expect(
        page.getByText(`For Employee: ${reader.name} (${reader.employeeCode})`),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Publish now' }).click();
      await expect(confirmBox(page)).toContainText('Publish now?');
      await expect(confirmBox(page)).toContainText('1 people will see it and get a notification');
      await confirmBox(page).getByRole('button', { name: 'Publish', exact: true }).click();
      await expect(page.getByText('Published. People have been notified.')).toBeVisible();
      // Published: no Edit and no Delete any more.
      await expect(page.getByRole('link', { name: 'Edit', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
      await expect(page.getByText('0 of 1 read')).toBeVisible();
    });

    await test.step('Pin it on top, then unpin it', async () => {
      await page.getByRole('button', { name: 'Pin', exact: true }).click();
      await expect(page.getByText('Pinned on top.')).toBeVisible();
      await page.getByRole('button', { name: 'Unpin', exact: true }).click();
      await expect(page.getByText('Unpinned.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pin', exact: true })).toBeVisible();
    });

    const person = () => reader.page;

    await test.step('The employee sees it in the notifications', async () => {
      // The bell reads the notifications when the app opens: the employee opens it again.
      await person().goto('/dashboard');
      await loaded(person());
      await person()
        .getByRole('button', { name: /^Notifications, [1-9]\d* unread$/ })
        .click();
      await expect(person().getByRole('menuitem').filter({ hasText: TITLE })).toBeVisible();
      await person().keyboard.press('Escape');
      await expect(person().getByRole('menu')).toHaveCount(0);
    });

    await test.step('The employee opens My Announcements: it is unread and asks to be confirmed', async () => {
      await openMenu(person(), '', 'My Announcements');
      await expect(person()).toHaveURL(/\/my\/announcements$/);
      await loaded(person());
      // The All / Unread buttons became the Show select of the Filter drawer.
      await chooseFilter(person(), 'Show', 'Unread');
      await loaded(person());
      await expect(myItem(person(), TITLE)).toContainText('New');
      await expect(myItem(person(), TITLE)).toContainText('Please confirm');
    });

    await test.step('The employee reads it and confirms: I have read it', async () => {
      await person().getByRole('link', { name: TITLE }).click();
      await expect(person().getByRole('heading', { name: TITLE })).toBeVisible();
      await person().getByRole('button', { name: 'I have read it' }).click();
      await expect(person().getByText('Thank you. Your confirmation was recorded.')).toBeVisible();
      await expect(person().getByText(/You confirmed it on/)).toBeVisible();
    });

    await test.step(`Su Myat Noe sees 1 of 1 read, ${reader.name} confirmed`, async () => {
      await openFromList(page, TITLE);
      await expect(page.getByText('1 of 1 read')).toBeVisible();
      await expect(page.getByText('1 confirmed')).toBeVisible();
      const readers = page.getByRole('region', { name: 'Who has read it' });
      await readers.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Confirmed' });
      await expect(readers.getByRole('row').filter({ hasText: reader.name })).toBeVisible();
    });

    await test.step('Write a second draft and schedule it for a later day', async () => {
      await openAnnouncements(page);
      await writeDraftFor(page, reader, {
        title: SCHEDULED_TITLE,
        summary: 'The lift company comes back next week for a final check.',
        body: 'A short follow-up visit. The lift may stop for a few minutes. Fictional sample text.',
      });
      await page.getByRole('link', { name: 'Cancel', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: SCHEDULED_TITLE })).toBeVisible();
      await loaded(page);
      await page.getByLabel('Publish at').fill(inTwoDays());
      await page.getByRole('button', { name: 'Schedule', exact: true }).click();
      await expect(page.getByText('Scheduled. It goes out at the chosen time.')).toBeVisible();
      await expect(page.locator('.facts')).toContainText('Goes out');
    });

    await test.step('Take the scheduled announcement back to a draft', async () => {
      await page.getByRole('button', { name: 'Back to draft' }).click();
      await expect(page.getByText('Back to a draft.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Publish now' })).toBeVisible();
    });

    await test.step('Withdraw the first announcement', async () => {
      await openFromList(page, TITLE);
      await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await expect(confirmBox(page)).toContainText('Withdraw this announcement?');
      await confirmBox(page).getByRole('button', { name: 'Withdraw', exact: true }).click();
      await expect(page.getByText('Withdrawn.', { exact: true })).toBeVisible();
    });

    await test.step('The employee no longer sees the withdrawn announcement', async () => {
      await person().goto('/my/announcements');
      await expect(person().getByRole('heading', { name: 'Announcements' })).toBeVisible();
      await loaded(person());
      await expect(person().getByRole('link', { name: TITLE })).toHaveCount(0);
    });

    await test.step('Clean-up: Su Myat Noe deletes the second draft', async () => {
      await openFromList(page, SCHEDULED_TITLE);
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(confirmBox(page)).toContainText('Delete this draft?');
      await confirmBox(page).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText('Draft deleted.')).toBeVisible();
      const left = await call<{ items: AnnouncementDto[] }>(
        page,
        'GET',
        `/api/announcements/query?pageIndex=0&pageSize=50&search=${encodeURIComponent(RUN_ID)}`,
      );
      expect(left.json.items.map((a) => `${a.title}: ${a.state}`)).toEqual([`${TITLE}: Withdrawn`]);
    });
  } finally {
    await endPeople(page, testInfo);
    if (reader) {
      const account = await call(page, 'GET', `/api/users/${reader.id}`);
      expect(account.status, `the throwaway account of ${reader.employeeCode} is deleted`).toBe(
        404,
      );
    }
  }
});
