import { expect, test as setup } from '@playwright/test';
import { existsSync } from 'node:fs';
import { SESSION_FILE } from './session';

/** How long a person has to sign in by hand in the opened browser (headed runs without credentials). */
const MANUAL_SIGN_IN_MS = 180_000;

setup('sign in to the real system', async ({ browser, page }) => {
  // Reuse the session of an earlier run while the API still accepts it: sign in once, run often.
  if (existsSync(SESSION_FILE)) {
    const saved = await browser.newContext({ storageState: SESSION_FILE });
    const probe = await saved.newPage();
    await probe.goto('/dashboard');
    // Wait for a heading (isVisible() does not wait): the dashboard's when the session is valid,
    // the sign-in page's when the app sent the browser to /login.
    const stillValid = await expect(probe.getByRole('heading', { level: 1 }).first())
      .toBeVisible({ timeout: 15_000 })
      .then(() => /\/dashboard$/.test(probe.url()))
      .catch(() => false);
    // Keep the cookie the API renewed (sliding expiration), so long sessions of runs stay signed in.
    if (stillValid) await saved.storageState({ path: SESSION_FILE });
    await saved.close();
    if (stillValid) return;
  }

  const email = process.env['HRMS_E2E_EMAIL'];
  const password = process.env['HRMS_E2E_PASSWORD'];
  await page.goto('/login');

  if (email && password) {
    await page.getByLabel('Email, employee ID or phone').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page, 'the sign-in is accepted').toHaveURL(/\/dashboard$/, { timeout: 15_000 });
  } else if (!process.env['CI']) {
    // No credentials: a person signs in by hand in the browser window (run with --headed),
    // so the password never passes through a command line, a file or a chat.
    setup.setTimeout(MANUAL_SIGN_IN_MS + 30_000);
    console.log('Sign in by hand in the opened browser window. The tests continue afterwards.');
    await expect(page, 'someone signs in by hand in the browser').toHaveURL(/\/dashboard$/, {
      timeout: MANUAL_SIGN_IN_MS,
    });
  } else {
    throw new Error('Set HRMS_E2E_EMAIL and HRMS_E2E_PASSWORD (see playwright.api.config.ts).');
  }

  await page.context().storageState({ path: SESSION_FILE });
});
