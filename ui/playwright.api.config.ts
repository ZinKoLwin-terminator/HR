import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { SESSION_FILE } from './e2e-api/session';

/**
 * End-to-end tests against the REAL system: the UI in API mode, the .NET API and the LOCAL
 * database. Unlike `playwright.config.ts` it starts no server; start them first:
 *
 *   cd api; dotnet run --project src/Apex.Hrms.Api
 *   cd ui;  npx ng serve --configuration api --port 4201
 *
 * Three projects:
 *   real-system         read-only: opens every screen, tab and form; changes no data.
 *   real-system-write   business flows (*.flow.spec.ts) that CREATE AND CHANGE records in the
 *                       database. They run only with HRMS_E2E_ALLOW_WRITES=1. Back up the local
 *                       `HR` database first, and run the seed scripts again afterwards to reset it
 *                       (docs/LOCAL-DEV-SETUP.md steps 5 to 7).
 *   normal-flow         e2e-api/normal-flow/: the happy path of each business flow of
 *                       docs/BUSINESS-FLOW-LEARNING-GUIDE.md on the real system (the mock version
 *                       is e2e/normal-flow/). Writes too, so the same HRMS_E2E_ALLOW_WRITES=1 rule.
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
 * Every run keeps its own folder, per module; nothing from an earlier run is deleted or overwritten:
 *
 *   <root>/<module>/<run>/report/    HTML report
 *   <root>/<module>/<run>/results/   screenshots, videos, traces, error-context.md
 *
 * <root>    HRMS_E2E_REPORT_ROOT (e.g. D:\HR-test-reports, outside the repository); without it,
 *           ui/test-reports/api (git-ignored).
 * <module>  HRMS_E2E_MODULE, or the spec file given on the command line (employees.flow.spec.ts →
 *           employees, real-system.spec.ts → read-only); "sign-in" for the setup project alone;
 *           "all" for several specs or none.
 * <run>     the start time (2026-12-17_14-05-09), plus HRMS_E2E_RUN_NAME when it is set
 *           (e.g. 'prompt2-final' gives 2026-12-17_14-05-09_prompt2-final).
 * Open one with: npx playwright show-report <root>/<module>/<run>/report
 * Delete old run folders by hand when they are no longer needed.
 */

const baseURL = process.env['HRMS_E2E_URL'] ?? 'http://127.0.0.1:4201';

// These tests sign in and (in real-system-write) change data: never point them at a shared system.
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(baseURL)) {
  throw new Error(`HRMS_E2E_URL must be a local address (localhost or 127.0.0.1), not ${baseURL}.`);
}

// The runner loads this file again in each worker, whose command line differs. Fix the folder once
// in the environment, which workers inherit, so every process writes into the same run folder.
process.env['HRMS_E2E_RUN_FOLDER'] ??= path.join(
  // A relative root resolves against this file's folder (ui/), like every path in this config.
  process.env['HRMS_E2E_REPORT_ROOT'] || path.join('test-reports', 'api'),
  safeName(process.env['HRMS_E2E_MODULE'] ?? '') || moduleFromCommandLine(process.argv),
  runFolderName(new Date(), process.env['HRMS_E2E_RUN_NAME']),
);
const runFolder = process.env['HRMS_E2E_RUN_FOLDER'];

/** The module a run is for: the one spec file named on the command line, else "all". */
function moduleFromCommandLine(argv: readonly string[]): string {
  const specs = new Set(
    argv
      .map((arg) => /([A-Za-z0-9-]+)(\.flow)?\.spec\.ts$/.exec(arg)?.[1])
      .filter((name): name is string => Boolean(name))
      .map((name) => (name === 'real-system' ? 'read-only' : name)),
  );
  if (specs.size === 1) return [...specs][0];
  if (specs.size === 0 && argv.includes('--project=setup')) return 'sign-in';
  return 'all';
}

function safeName(name: string): string {
  return name.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
}

function runFolderName(start: Date, name?: string): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${start.getFullYear()}-${two(start.getMonth() + 1)}-${two(start.getDate())}_` +
    `${two(start.getHours())}-${two(start.getMinutes())}-${two(start.getSeconds())}`;
  const label = safeName(name ?? '');
  return label ? `${stamp}_${label}` : stamp;
}

const viewport = { width: 1440, height: 900 };

const desktop = {
  ...devices['Desktop Chrome'],
  viewport,
  storageState: SESSION_FILE,
};

export default defineConfig({
  testDir: './e2e-api',
  outputDir: path.join(runFolder, 'results'),
  fullyParallel: false,
  // One worker: parallel trace writing loses files on Windows, and it keeps the load on the API low.
  workers: 1,
  retries: 0,
  // Slow-motion (HRMS_E2E_SLOWMO) and full-page screenshots of long lists need more than 30 s.
  timeout: 90_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: path.join(runFolder, 'report') }]],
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
      testIgnore: [/.*\.flow\.spec\.ts/, /normal-flow[\\/]/],
      use: desktop,
      dependencies: ['setup'],
    },
    {
      name: 'real-system-write',
      testMatch: /.*\.flow\.spec\.ts/,
      testIgnore: /normal-flow[\\/]/,
      use: desktop,
      dependencies: ['setup'],
    },
    {
      name: 'normal-flow',
      testMatch: /normal-flow[\\/].*\.spec\.ts/,
      use: desktop,
      dependencies: ['setup'],
    },
  ],
});
