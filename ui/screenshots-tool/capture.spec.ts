import { test as base, Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ADMIN_SESSION } from '../e2e/fixtures';

/**
 * Renders every page of the web app to `screenshots/<nn>-<name>.png`.
 *
 *   npx playwright test -c playwright.screenshots.config.ts
 *
 * Tooling, not a test suite: it runs against the e2e configuration (sample mock data), signed in
 * as the HR administrator, and writes one image per route. Detail pages use the first sample
 * record. A route that lands somewhere else (missing record, permission) is listed in
 * `screenshots/_misses.txt` instead of failing the run.
 */
const OUT = 'screenshots';

const signedOut: [string, string][] = [
  ['login', '/login'],
  ['forgot-password', '/forgot-password'],
  ['reset-password', '/reset-password?email=sumyat.noe@apexhorizon.example&token=sample'],
];

const crud = (base: string, name: string, id = '1'): [string, string][] => [
  [`${name}-list`, base],
  [`${name}-new`, `${base}/new`],
  [`${name}-detail`, `${base}/${id}`],
  [`${name}-edit`, `${base}/${id}/edit`],
];

const signedIn: [string, string][] = [
  ['dashboard', '/dashboard'],
  // Organization
  ...crud('/organization/companies', 'org-companies'),
  ...crud('/organization/branches', 'org-branches'),
  ...crud('/organization/departments', 'org-departments'),
  ...crud('/organization/sections', 'org-sections'),
  ...crud('/organization/positions', 'org-positions'),
  ...crud('/organization/job-grades', 'org-job-grades'),
  ['org-reporting-structure', '/organization/reporting-structure'],
  // Employees
  ['employees-list', '/employees/list'],
  ['employees-new', '/employees/new'],
  ['employees-documents', '/employees/documents'],
  ['employees-do-not-rehire', '/employees/do-not-rehire'],
  ['employees-detail', '/employees/1'],
  ['employees-letters', '/employees/1/letters'],
  ['employees-edit', '/employees/1/edit'],
  // Attendance
  ...[
    'overview',
    'dashboard',
    'check-in',
    'records',
    'exceptions',
    'punch-locations',
    'shifts',
    'rotation-patterns',
    'holidays',
    'shift-assignment',
    'schedules',
    'overtime',
    'adjustments',
  ].map((p): [string, string] => [`attendance-${p}`, `/attendance/${p}`]),
  // Leave
  ...['types', 'policies', 'balances', 'applications', 'approvals', 'calendar'].map(
    (p): [string, string] => [`leave-${p}`, `/leave/${p}`],
  ),
  // Payroll
  ...[
    'salary-structures',
    'salary-components',
    'employee-salaries',
    'overtime-policies',
    'pay-items',
    'attendance-bonus',
    'salary-proration',
    'absence-deduction',
    'processing',
  ].map((p): [string, string] => [`payroll-${p}`, `/payroll/${p}`]),
  ['payroll-processing-detail', '/payroll/processing/1'],
  ['payroll-payslips', '/payroll/payslips'],
  ['payroll-payslip-detail', '/payroll/payslips/1'],
  ['payroll-history', '/payroll/history'],
  // Performance (KPI)
  ['kpi-dashboard', '/performance/dashboard'],
  ['kpi-my-kpis', '/performance/my-kpis'],
  ['kpi-my-kpi-detail', '/performance/my-kpis/1'],
  ['kpi-reviews', '/performance/reviews'],
  ['kpi-review-detail', '/performance/reviews/1'],
  ['kpi-reports', '/performance/reports'],
  ['kpi-assignments', '/performance/assignments'],
  ['kpi-assignment-detail', '/performance/assignments/1'],
  ['kpi-templates', '/performance/templates'],
  ['kpi-categories', '/performance/categories'],
  ['kpi-periods', '/performance/periods'],
  ['kpi-rating-bands', '/performance/rating-bands'],
  // Grievances
  ['grievance-overview', '/grievances/overview'],
  ['grievance-my', '/grievances/my'],
  ['grievance-my-new', '/grievances/my/new'],
  ['grievance-my-detail', '/grievances/my/:first'],
  ['grievance-cases', '/grievances/cases'],
  ['grievance-cases-record', '/grievances/cases/new'],
  ['grievance-case-detail', '/grievances/cases/:first'],
  ['grievance-investigations', '/grievances/investigations'],
  ['grievance-investigation-detail', '/grievances/investigations/:first'],
  ['grievance-reviews', '/grievances/reviews'],
  ['grievance-review-detail', '/grievances/reviews/:first'],
  ['grievance-dashboard', '/grievances/dashboard'],
  ['grievance-reports', '/grievances/reports'],
  ['grievance-access-log', '/grievances/access-log'],
  ['grievance-review-summary', '/grievances/review-summary'],
  ['grievance-categories', '/grievances/categories'],
  // Announcements
  ...crud('/announcements', 'announcements'),
  // Fines
  ['fines-staff', '/fines/staff'],
  ['fines-types', '/fines/types'],
  ['fines-attendance-policy', '/fines/attendance-policy'],
  // Recruitment
  ...['job-openings', 'candidates', 'interviews', 'pipeline'].map((p): [string, string] => [
    `recruitment-${p}`,
    `/recruitment/${p}`,
  ]),
  // Self service
  ['my-payslips', '/my/payslips'],
  ['my-payslip-detail', '/my/payslips/:first'],
  ['my-fines', '/my/fines'],
  ['my-announcements', '/my/announcements'],
  ['my-announcement-detail', '/my/announcements/1'],
  // Data exchange, settings, help
  ['data-import', '/data-exchange/import'],
  ['data-import-history', '/data-exchange/history'],
  ['settings-general', '/settings/general'],
  ['settings-users', '/settings/users'],
  ['settings-roles', '/settings/roles'],
  ['settings-permissions', '/settings/permissions'],
  ['help-modules', '/help/modules'],
  ['help-workflows', '/help/workflows'],
  ['forbidden', '/forbidden'],
];

/** One folder per feature, numbered in sidebar order, from the URL's first segment. */
const FOLDERS: Record<string, string> = {
  login: '01-auth',
  'forgot-password': '01-auth',
  'reset-password': '01-auth',
  dashboard: '02-dashboard',
  organization: '03-organization',
  employees: '04-employees',
  attendance: '05-attendance',
  leave: '06-leave',
  payroll: '07-payroll',
  performance: '08-performance-kpi',
  grievances: '09-grievances',
  announcements: '10-announcements',
  fines: '11-fines',
  recruitment: '12-recruitment',
  my: '13-self-service',
  'data-exchange': '14-data-exchange',
  settings: '15-settings',
  help: '16-help',
};
function featureFolder(url: string): string {
  const first = url.split('?')[0].split('/')[1];
  return FOLDERS[first] ?? '17-other';
}

// Google Fonts are NOT blocked here (unlike the e2e fixture): the icons are the Material Symbols
// web font, and without it every icon renders as its ligature name ("dashboard", "expand_more").
const test = base;

/** Height of the tallest scrolling area, so the whole page fits in one image. */
async function contentHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    let max = document.documentElement.scrollHeight;
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
        const top = el.getBoundingClientRect().top;
        max = Math.max(max, top + el.scrollHeight + 24);
      }
    }
    return Math.ceil(max);
  });
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(20 * 60_000);

async function settle(page: Page) {
  await page.waitForLoadState('load');
  // Mock services answer after a short simulated latency; let lists and charts render.
  await page.waitForTimeout(1500);
  await page
    .locator('mat-progress-bar, mat-spinner, mat-progress-spinner')
    .first()
    .waitFor({ state: 'hidden', timeout: 5000 })
    .catch(() => undefined);
}

test('capture every page', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  // Forms with unsaved changes ask before unload; accept so navigation is never blocked.
  page.on('dialog', (d) => d.accept().catch(() => undefined));
  const misses: string[] = [];
  // SHOTS=name1,name2 recaptures only those (numbering is kept).
  const only = process.env['SHOTS']?.split(',');
  // FROM=n resumes an interrupted run at image n.
  const from = Number(process.env['FROM'] ?? 0);
  let n = 0;
  const shot = async (name: string, url: string) => {
    n++;
    if (only && !only.includes(name)) return;
    if (from && n < from) return;
    let wanted = url.split('?')[0];
    if (url.endsWith('/:first')) {
      // Detail page of the first record in the list: open the list and follow its first link.
      const list = url.slice(0, -'/:first'.length);
      await page.goto(list);
      await settle(page);
      const link = page.locator(`a[href^="${list}/"]`).filter({ hasNotText: /^\s*$/ });
      const href = await link
        .evaluateAll((as) =>
          as.map((a) => a.getAttribute('href') ?? '').find((h) => /\/\d+$/.test(h)),
        )
        .catch(() => undefined);
      if (href) {
        wanted = href;
        await page.goto(href);
      } else {
        const row = page.locator('tbody tr, mat-row, [role="row"]').nth(1);
        await row.click({ timeout: 5000 }).catch(() => undefined);
        wanted = new URL(page.url()).pathname;
      }
    } else {
      await page.goto(url);
    }
    await settle(page);
    const landed = new URL(page.url()).pathname;
    if (landed !== wanted) misses.push(`${name}: ${url} -> ${landed}`);
    const notFound = await page
      .getByText(/not found|could not be found|doesn't exist|does not exist/i)
      .first()
      .isVisible()
      .catch(() => false);
    if (notFound) misses.push(`${name}: ${url} shows "not found"`);
    const folder = featureFolder(url);
    mkdirSync(`${OUT}/${folder}`, { recursive: true });
    // Stretch the window to the content so inner scroll areas are captured whole.
    await page.evaluate(() => document.fonts.ready);
    const height = Math.min(Math.max(await contentHeight(page), 900), 8000);
    await page.setViewportSize({ width: 1440, height });
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${OUT}/${folder}/${String(n).padStart(3, '0')}-${name}.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
  };

  for (const [name, url] of signedOut) await shot(name, url);

  await page.addInitScript((session) => {
    sessionStorage.setItem('hrms.session', JSON.stringify(session));
  }, ADMIN_SESSION);
  for (const [name, url] of signedIn) await shot(name, url);

  writeFileSync(`${OUT}/_misses${only || from ? '-partial' : ''}.txt`, misses.join('\n') + '\n');
});
