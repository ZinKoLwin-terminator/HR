/**
 * Flow 10: announcements (normal flow).
 *
 * Su Myat Noe (HR Administrator) writes an announcement as a Draft for one person (EMP005 Daniel
 * Carter), asks for a read confirmation and publishes it (Draft -> Published): Daniel gets a
 * notification. Daniel reads it in My Announcements and confirms. Su Myat Noe sees "1 of 1 read",
 * schedules a second draft for later (Draft -> Scheduled -> back to Draft) and finally withdraws
 * the first one (Published -> Withdrawn), which Daniel then no longer sees.
 *
 * Guide: Flow 10
 */
import { Page } from '@playwright/test';
import { chooseFilter, expect, openMenu, PEOPLE, startAs, switchTo, test } from './helpers';

// A step that cannot act fails within 15 s instead of waiting for the 10-minute test timeout.
test.use({ actionTimeout: 15_000 });

const TITLE = 'Lift maintenance on Saturday';
const SCHEDULED_TITLE = 'Lift maintenance, second visit';

/** The confirm box of an action (a plain dialog, or an alert dialog for a destructive one). */
const confirmBox = (page: Page) => page.getByRole('alertdialog').or(page.getByRole('dialog'));

async function chooseOption(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** Writes a draft for EMP005 Daniel Carter and saves it; the app then shows its edit page. */
async function writeDraftForDaniel(page: Page, title: string, summary: string, body: string) {
  await page.getByRole('link', { name: 'New announcement' }).click();
  await expect(page.getByRole('heading', { name: 'New announcement' })).toBeVisible();
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Summary').fill(summary);
  await page.getByLabel('Message').fill(body);
  await chooseOption(page, 'Category', 'Safety');
  await chooseOption(page, 'Priority', 'Important');
  await page.getByRole('checkbox', { name: 'Ask people to confirm they read it' }).check();
  await page.getByRole('radio', { name: 'Chosen groups or people' }).check();
  // The person picker opens with its first page of people; wait for the one match.
  const person = page.getByRole('combobox', { name: 'Add a person' });
  await person.fill('EMP005');
  const options = page.getByRole('option');
  await expect(options).toHaveText([/^\s*EMP005 ·/]);
  await options.first().click();
  await expect(page.getByRole('list', { name: 'Chosen' })).toContainText(
    'Employee: Daniel Carter (EMP005)',
  );
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByText('Draft saved. Publish it from its page.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Edit announcement' })).toBeVisible();
}

/** A date and time two days from now, for a datetime-local field (yyyy-MM-ddTHH:mm). */
function inTwoDays(): string {
  const d = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
}

test('Flow 10: announcements, from a draft to read, confirmed and withdrawn', async ({ page }) => {
  await test.step('Su Myat Noe signs in', async () => {
    await startAs(page, PEOPLE.suMyatNoe);
  });

  await test.step('Open Announcements: the three sample announcements', async () => {
    await openMenu(page, 'Announcements', 'Announcements');
    // The list is a table in the list card now (it was a region).
    const list = page.getByRole('table', { name: 'Announcements' });
    await expect(list.getByRole('link', { name: /Updated leave policy/ })).toBeVisible();
    await expect(list.getByRole('link', { name: /Fire drill on Friday/ })).toBeVisible();
    await expect(list.getByRole('link', { name: /Year-end gathering/ })).toBeVisible();
    // The leave policy one is pinned on top; the year-end gathering is still a draft.
    await expect(
      list.getByRole('link', { name: /Updated leave policy/ }).getByRole('img', { name: 'Pinned' }),
    ).toBeVisible();
    await expect(list.getByRole('row').filter({ hasText: 'Year-end gathering' })).toContainText(
      'Draft',
    );
  });

  await test.step('Write the lift maintenance announcement for Daniel Carter and save the draft', async () => {
    await writeDraftForDaniel(
      page,
      TITLE,
      'The lift is out of service on Saturday from 08:00 to 12:00.',
      'Please use the stairs on Saturday morning while the lift is serviced. Fictional sample text.',
    );
  });

  await test.step('Open the announcement page and publish it now', async () => {
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
    await page.getByRole('button', { name: 'Publish now' }).click();
    await expect(confirmBox(page)).toContainText('Publish now?');
    await expect(confirmBox(page)).toContainText('1 people will see it and get a notification');
    await confirmBox(page).getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Published. People have been notified.')).toBeVisible();
    // Published: no Edit and no Delete any more.
    await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
    await expect(page.getByText('0 of 1 read')).toBeVisible();
  });

  await test.step('Pin it on top, then unpin it', async () => {
    await page.getByRole('button', { name: 'Pin', exact: true }).click();
    await expect(page.getByText('Pinned on top.')).toBeVisible();
    await page.getByRole('button', { name: 'Unpin' }).click();
    await expect(page.getByText('Unpinned.')).toBeVisible();
  });

  await test.step('Daniel Carter sees it in his notifications', async () => {
    await switchTo(page, PEOPLE.danielCarter);
    await page.getByRole('button', { name: /^Notifications, [1-9]\d* unread$/ }).click();
    // PRODUCT BUG (new shell, 1d70b79): the notification list now lives in the root-provided
    // ShellActionsService and is loaded once per app session, so after signing out and in as
    // someone else (no reload) the bell still shows the previous person's list and this new
    // notification never appears. Soft check: the test still fails, and the rest of the flow runs.
    await expect.soft(page.getByRole('menuitem').filter({ hasText: TITLE })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  await test.step('Daniel opens My Announcements: it is unread and asks to be confirmed', async () => {
    await openMenu(page, 'My Announcements', 'My Announcements');
    // The All / Unread buttons became the Show select of the Filter drawer, and the list a table.
    await chooseFilter(page, 'Show', 'Unread');
    const item = page
      .getByRole('table', { name: 'Announcements' })
      .getByRole('row')
      .filter({ hasText: TITLE });
    await expect(item).toContainText('New');
    await expect(item).toContainText('Please confirm');
  });

  await test.step('Daniel reads it and confirms: I have read it', async () => {
    await page.getByRole('link', { name: TITLE }).click();
    await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
    await page.getByRole('button', { name: 'I have read it' }).click();
    await expect(page.getByText('Thank you. Your confirmation was recorded.')).toBeVisible();
    await expect(page.getByText(/You confirmed it on/)).toBeVisible();
  });

  await test.step('Su Myat Noe sees 1 of 1 read, Daniel confirmed', async () => {
    await switchTo(page, PEOPLE.suMyatNoe);
    await openMenu(page, 'Announcements', 'Announcements');
    await page.getByRole('link', { name: TITLE }).click();
    await expect(page.getByText('1 of 1 read')).toBeVisible();
    await expect(page.getByText('1 confirmed')).toBeVisible();
    const readers = page.getByRole('region', { name: 'Who has read it' });
    await readers.getByRole('combobox', { name: 'Show' }).selectOption({ label: 'Confirmed' });
    await expect(readers.getByRole('row').filter({ hasText: 'Daniel Carter' })).toBeVisible();
  });

  await test.step('Write a second draft and schedule it for a later day', async () => {
    await openMenu(page, 'Announcements', 'Announcements');
    await writeDraftForDaniel(
      page,
      SCHEDULED_TITLE,
      'The lift company comes back next week for a final check.',
      'A short follow-up visit. The lift may stop for a few minutes. Fictional sample text.',
    );
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { level: 1, name: SCHEDULED_TITLE })).toBeVisible();
    await page.getByLabel('Or publish later').fill(inTwoDays());
    await page.getByRole('button', { name: 'Schedule' }).click();
    await expect(page.getByText('Scheduled. It goes out at the chosen time.')).toBeVisible();
    await expect(page.getByText(/^Goes out /)).toBeVisible();
  });

  await test.step('Take the scheduled announcement back to a draft', async () => {
    await page.getByRole('button', { name: 'Back to draft' }).click();
    await expect(page.getByText('Back to a draft.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish now' })).toBeVisible();
  });

  await test.step('Withdraw the first announcement', async () => {
    await openMenu(page, 'Announcements', 'Announcements');
    await page.getByRole('link', { name: TITLE }).click();
    await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
    await page.getByRole('button', { name: 'Withdraw' }).click();
    await expect(confirmBox(page)).toContainText('Withdraw this announcement?');
    await confirmBox(page).getByRole('button', { name: 'Withdraw' }).click();
    await expect(page.getByText('Withdrawn.')).toBeVisible();
  });

  await test.step('Daniel no longer sees the withdrawn announcement', async () => {
    await switchTo(page, PEOPLE.danielCarter);
    await openMenu(page, 'My Announcements', 'My Announcements');
    await expect(page.getByRole('heading', { name: 'Announcements' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Fire drill on Friday' })).toBeVisible();
    await expect(page.getByRole('link', { name: TITLE })).toHaveCount(0);
  });
});
