import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

/**
 * Normal-flow tests (`e2e/normal-flow/`): one spec per business flow of
 * docs/BUSINESS-FLOW-LEARNING-GUIDE.md, happy path only, in the people's order (who does what).
 * They run on the mock data (`e2e` configuration, port 4300, nothing saved), so every run starts
 * from the same sample data and a flow can go all the way (approve, pay, close). They are for
 * learning a flow by watching it: videos are always kept, and HRMS_E2E_SLOWMO slows the actions.
 *
 *   npm run e2e:normal-flow                      # all flows, headless
 *   npm run e2e:normal-flow -- --headed          # watch them
 *   npm run e2e:normal-flow -- 04-payroll        # one flow
 *
 * Reports: HRMS_E2E_REPORT_ROOT\normal-flow\<date_time>\{report,results} (default: test-reports).
 * The default `npx playwright test` (and CI) leaves this folder out.
 */
process.env['TZ'] = 'Asia/Yangon';

const stamp = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` +
  `_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}-${String(d.getSeconds()).padStart(2, '0')}`;
// Fixed once in the main process; workers inherit it, so every worker writes to the same folder.
process.env['HRMS_NORMAL_FLOW_RUN_FOLDER'] ??= path.join(
  process.env['HRMS_E2E_REPORT_ROOT'] || 'test-reports',
  'normal-flow',
  stamp(new Date()) +
    (process.env['HRMS_E2E_RUN_NAME'] ? `_${process.env['HRMS_E2E_RUN_NAME']}` : ''),
);
const runFolder = process.env['HRMS_NORMAL_FLOW_RUN_FOLDER'];
const viewport = { width: 1440, height: 900 };

export default defineConfig({
  testDir: './e2e/normal-flow',
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 10 * 60_000,
  outputDir: path.join(runFolder, 'results'),
  reporter: [['list'], ['html', { open: 'never', outputFolder: path.join(runFolder, 'report') }]],
  use: {
    baseURL: 'http://127.0.0.1:4300',
    timezoneId: 'Asia/Yangon',
    ...devices['Desktop Chrome'],
    viewport,
    video: { mode: 'on', size: viewport },
    screenshot: 'on',
    // Always: the trace holds a picture of every step (the report's step-by-step view).
    trace: 'on',
    launchOptions: { slowMo: Number(process.env['HRMS_E2E_SLOWMO'] ?? 0) },
  },
  webServer: {
    command: 'npm start -- --configuration e2e --port 4300',
    url: 'http://127.0.0.1:4300',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
