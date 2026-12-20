import { expect, mainNav, test } from './fixtures';

test.describe('announcements overview', () => {
  test.skip(({ isMobile }) => isMobile, 'Desktop flow');

  test('the module opens on its overview, with figures and the latest announcements', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await expect(mainNav(page)).toBeVisible();
    await mainNav(page).getByRole('link', { name: 'Announcements', exact: true }).click();
    await expect(page).toHaveURL(/\/announcements\/overview$/);

    await expect(page.getByRole('heading', { name: 'Announcements Overview' })).toBeVisible();
    await expect(page.getByLabel('Key figures')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Recently published' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Coming up' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Drafts' })).toBeVisible();

    // A row opens the announcement.
    await page
      .getByRole('region', { name: 'Recently published' })
      .getByRole('link')
      .first()
      .click();
    await expect(page).toHaveURL(/\/announcements\/\d+$/);
  });

  test('"All announcements" opens the list', async ({ page }) => {
    await page.goto('/announcements/overview');
    await page.getByRole('link', { name: /All announcements/ }).click();
    await expect(page).toHaveURL(/\/announcements$/);
    await expect(page.getByRole('table', { name: 'Announcements' })).toBeVisible();
  });
});
