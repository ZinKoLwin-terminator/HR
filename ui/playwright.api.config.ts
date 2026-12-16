import { defineConfig, devices } from '@playwright/test';
import { SESSION_FILE } from './e2e-api/session';

/**
 * End-to-end tests against the REAL system: the UI in API mode, the .NET API and the LOCAL
 * database. Unlike `playwright.config.ts` it starts no server; start them first:
 *
 *   cd api; dotnet run --project src/Apex.Hrms.Api
 *   cd ui;  npx ng serve --configuration api --port 4201
 *
 * Two projects:
 *   real-system         read-only: opens every screen, tab and form; changes no data.
 *   real-system-write   business flows (*.flow.spec.ts) that CREATE AND CHANGE records in the
 *                       database. They run only with HRMS_E2E_ALLOW_WRITES=1. Back up the local
 *                       `HR` database first, and run the seed scripts again afterwards to reset it
 *                       (docs/LOCAL-DEV-SETUP.md steps 5 to 7).
 *
 * Watch a run and sign in by hand in the browser window it opens:
 *
 *   $env:HRMS_E2E_SLOWMO = '400'
 *   npx playwright test -c playwright.api.config.ts --headed                              # read-only
 *   $env:HRMS_E2E_ALLOW_WRITES = '1'
 *   npx playwright test -c playwright.api.config.ts --project=real-system-write --headed  # flows
 *
 * or run unattended with an account of your own (never commit credentials):
 *
 *   $env:HRMS_E2E_EMAIL = 'sumyat.noe@apexhorizon.example'; $env:HRMS_E2E_PASSWORD = '...'
 *
 * Results: npx playwright show-report playwright-report/api
 */

const baseURL = process.env['HRMS_E2E_URL'] ?? 'http://127.0.0.1:4201';

// These tests sign in and (in real-system-write) change data: never point them at a shared system.
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(baseURL)) {
  throw new Error(`HRMS_E2E_URL must be a local address (localhost or 127.0.0.1), not ${baseURL}.`);
}

const viewport = { width: 1440, height: 900 };

const desktop = {
  ...devices['Desktop Chrome'],
  viewport,
  storageState: SESSION_FILE,
};

export default defineConfig({
  testDir: './e2e-api',
  outputDir: './test-results/api',
  fullyParallel: false,
  // One worker: parallel trace writing loses files on Windows, and it keeps the load on the API low.
  workers: 1,
  retries: 0,
  // Slow-motion (HRMS_E2E_SLOWMO) and full-page screenshots of long lists need more than 30 s.
  timeout: 90_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/api' }]],
  use: {
    baseURL,
    trace: 'on',
    screenshot: 'on',
    // Record at the full viewport size. Without a size Playwright scales the video down to fit
    // 800x800 (800x500 here), which makes the text in the report's videos hard to read.
    video: { mode: 'on', size: viewport },
    // HRMS_E2E_SLOWMO=400 slows every action down so a person can follow a --headed run.
    launchOptions: { slowMo: Number(process.env['HRMS_E2E_SLOWMO'] ?? 0) },
  },
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    {
      name: 'real-system',
      testIgnore: /.*\.flow\.spec\.ts/,
      use: desktop,
      dependencies: ['setup'],
    },
    {
      name: 'real-system-write',
      testMatch: /.*\.flow\.spec\.ts/,
      use: desktop,
      dependencies: ['setup'],
    },
  ],
});
