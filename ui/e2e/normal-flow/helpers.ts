import { expect, Locator, Page } from '@playwright/test';
import { mainNav, openModulePage, signedOutTest } from '../fixtures';

/**
 * Shared steps of the normal-flow tests. Each flow starts signed out and signs in as the person
 * who does the first step, as in docs/BUSINESS-FLOW-LEARNING-GUIDE.md. The mock data lives in
 * memory: navigate inside the app (menu links, buttons), never `page.goto` after signing in,
 * which reloads the app and resets the data.
 */
export const test = signedOutTest;
export { expect };

/** The sample accounts of the guide (mock mode; the demo password, not a real one). */
export const PEOPLE = {
  suMyatNoe: {
    name: 'Su Myat Noe',
    email: 'sumyat.noe@apexhorizon.example',
    role: 'HR Administrator',
  },
  thuraAung: {
    name: 'Thura Aung',
    email: 'thura.aung@apexhorizon.example',
    role: 'Department Manager',
  },
  mayThuKyaw: {
    name: 'May Thu Kyaw',
    email: 'maythu.kyaw@apexhorizon.example',
    role: 'Payroll Officer',
  },
  sophiaBennett: {
    name: 'Sophia Bennett',
    email: 'sophia.bennett@apexhorizon.example',
    role: 'Recruiter',
  },
  yeYintNaing: {
    name: 'Ye Yint Naing',
    email: 'yeyint.naing@apexhorizon.example',
    role: 'HR Officer',
  },
  danielCarter: {
    name: 'Daniel Carter',
    email: 'daniel.carter@apexhorizon.example',
    role: 'Employee',
  },
} as const;
export type Person = (typeof PEOPLE)[keyof typeof PEOPLE];

const DEMO_PASSWORD = 'Welcome@123';

/** Opens the app at the sign-in page and signs in. Use once, at the start of a flow. */
export async function startAs(page: Page, who: Person) {
  await page.goto('/login');
  await signInAs(page, who);
}

/** Signs in on the sign-in page that is already open. */
export async function signInAs(page: Page, who: Person) {
  await page.getByLabel('Email', { exact: true }).fill(who.email);
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

/** Signs out from the user menu and signs in as someone else, keeping the in-memory data. */
export async function switchTo(page: Page, who: Person) {
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await signInAs(page, who);
}

/** Self-service entries, and the ribbon module they sit in. */
const MODULE_OF_LINK: Record<string, string> = {
  'My Payslips': 'My Workspace',
  'My Fines': 'My Workspace',
  'My Announcements': 'My Workspace',
};
/** Modules with one page: the ribbon link opens it (no Overview, no contextual sidebar). */
const SINGLE_PAGE_MODULES = new Set(['Dashboard', 'Announcements']);

/**
 * Opens a page inside the app through the module ribbon (`openModulePage` of e2e/fixtures.ts): the
 * module in the ribbon, then the page in its contextual sidebar or on its Overview page, so a
 * "Dashboard", "Reviews" or "Reports" link is always the one of that module. `group` is the
 * module's label. The self-service pages (My Payslips, My Fines, My Announcements) are in "My
 * Workspace" whatever group is passed, and a single-page module (Dashboard, Announcements) opens
 * from the ribbon. Group '' finds the module from the link.
 */
export async function openMenu(page: Page, group: string, link: string) {
  const module = MODULE_OF_LINK[link] ?? (group || link);
  if (SINGLE_PAGE_MODULES.has(module)) {
    await expect(mainNav(page)).toBeVisible();
    await mainNav(page).getByRole('link', { name: module, exact: true }).click();
    return;
  }
  await openModulePage(page, module, link);
}

/** The open dialog (the newest one). */
export const dialog = (page: Page): Locator => page.getByRole('dialog').last();
