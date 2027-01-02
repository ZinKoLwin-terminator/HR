import { Page } from '@playwright/test';
import { dialogFocused, expect, openModulePage, test } from './fixtures';

/**
 * Until when leave may be submitted (the apply cutoff of a leave type) on the sample data. "Now" is Wednesday 18 November 2026,
 * 10:00; the signed-in HR administrator Su Myat Noe works from 09:00. HR may submit late for someone else, not for themselves.
 */
const dialog = (page: Page) => page.getByRole('dialog');
const banner = (page: Page) => dialog(page).locator('.banner');
const MINE = 'Su Myat Noe (EMP002)';

async function choose(page: Page, field: string, option: string) {
  const select = dialog(page).getByRole('combobox', { name: field });
  await select.scrollIntoViewIfNeeded();
  const box = (await select.boundingBox())!;
  await select.click({ position: { x: box.width - 22, y: box.height / 2 } });
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

async function editCasualLeave(page: Page) {
  await openModulePage(page, 'Leave', 'Leave Types');
  await page.locator('tr.type-row').filter({ hasText: 'Casual leave' }).click();
  await dialogFocused(page);
  await dialog(page).getByRole('button', { name: 'Edit leave type' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Save changes' })).toBeVisible();
  await dialogFocused(page);
}

async function saveType(page: Page) {
  await dialog(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Leave type "Casual leave" updated successfully.')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
}

async function fillRequest(page: Page, employee: string, date: string) {
  await openModulePage(page, 'Leave', 'Leave Applications');
  await page.getByRole('button', { name: 'Apply for leave' }).click();
  await dialogFocused(page);
  await choose(page, 'Employee', employee);
  await dialog(page)
    .getByRole('radio', { name: /^Casual leave/i })
    .click();
  await dates(page, date);
  await dialog(page).getByLabel('Reason').fill('Apply cutoff check');
}

async function dates(page: Page, date: string) {
  await dialog(page).getByLabel('First day').fill(date);
  await dialog(page).getByLabel('Last day').fill(date);
  await expect(dialog(page).locator('.summary strong')).toHaveText('1');
}

const send = (page: Page) => dialog(page).getByRole('button', { name: 'Submit request' }).click();

async function accepted(page: Page) {
  await expect(page.getByText(/LV-\d{4}-\d{4} submitted for approval\./)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
}

test.describe('leave apply cutoff', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flows');

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-18T10:00:00'));
    await page.goto('/leave/types');
    await expect(page.getByRole('heading', { name: /^Leave types/, level: 1 })).toBeVisible();
  });

  test('once the shift has started, today and earlier days are too late, except through HR', async ({
    page,
  }) => {
    await editCasualLeave(page);
    await choose(page, 'Employees can apply', 'Until the shift starts');
    await expect(dialog(page).getByRole('spinbutton', { name: /^Hours/ })).toHaveCount(0);
    await saveType(page);
    // The list may still show the type as it was before the save.
    await expect(async () => {
      await page.locator('tr.type-row').filter({ hasText: 'Casual leave' }).click();
      const shown = dialog(page).getByText('Apply by: at shift start');
      const found = await shown.isVisible();
      if (!found) await dialog(page).getByRole('button', { name: 'Close' }).last().click();
      expect(found).toBe(true);
    }).toPass({ timeout: 10_000 });
    await dialog(page).getByRole('button', { name: 'Close' }).last().click();

    await fillRequest(page, MINE, '2026-11-18');
    await send(page);
    await expect(banner(page)).toContainText(
      'Casual leave must be requested before 09:00 on 18/11/2026.',
    );
    await dates(page, '2026-11-17');
    await send(page);
    await expect(banner(page)).toContainText('before 09:00 on 17/11/2026.');
    // The next working day is still in time: the same form goes through.
    await dates(page, '2026-11-19');
    await send(page);
    await accepted(page);

    await fillRequest(page, 'Hnin Ei Phyu (EMP006)', '2026-11-18');
    await send(page);
    await accepted(page);
  });

  test('hours before or after the shift start move the deadline', async ({ page }) => {
    test.setTimeout(60_000); // three edits of the type and three requests
    await editCasualLeave(page);
    await choose(page, 'Employees can apply', 'Until some hours after the shift starts');
    const hours = dialog(page).getByRole('spinbutton', { name: /^Hours after/ });
    await hours.fill('');
    await dialog(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog(page).getByText(/is required/)).toBeVisible();
    await hours.fill('0.5');
    await saveType(page);

    await fillRequest(page, MINE, '2026-11-18');
    await send(page);
    await expect(banner(page)).toContainText('before 09:30 on 18/11/2026.');
    await dialog(page).getByRole('button', { name: 'Close' }).click();
    await expect(dialog(page)).toHaveCount(0);

    await editCasualLeave(page);
    await expect(hours).toHaveValue('0.5');
    await hours.fill('2');
    await saveType(page);
    await fillRequest(page, MINE, '2026-11-18');
    await send(page);
    await accepted(page);

    // Four days ahead: Thursday had to be requested by Sunday.
    await editCasualLeave(page);
    await choose(page, 'Employees can apply', 'Until some hours before the shift');
    await dialog(page)
      .getByRole('spinbutton', { name: /^Hours before/ })
      .fill('96');
    await saveType(page);
    await fillRequest(page, MINE, '2026-11-19');
    await send(page);
    await expect(banner(page)).toContainText('before 09:00 on 15/11/2026.');
  });
});
