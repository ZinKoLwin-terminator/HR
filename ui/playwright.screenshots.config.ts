import { defineConfig } from '@playwright/test';

/**
 * Screenshot capture of every page (`screenshots-tool/`). Separate from playwright.config.ts so
 * the normal E2E run never picks it up:
 *
 *   npx playwright test -c playwright.screenshots.config.ts
 */
process.env['TZ'] = 'Asia/Yangon';

export default defineConfig({
  testDir: './screenshots-tool',
  workers: 1,
  reporter: [['list']],
  use: {
    actionTimeout: 10_000,
    navigationTimeout: 30_000,
    baseURL: 'http://127.0.0.1:4300',
    timezoneId: 'Asia/Yangon',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  },
  webServer: {
    command: 'npm start -- --configuration e2e --port 4300',
    url: 'http://127.0.0.1:4300',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
