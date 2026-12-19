import { expect, Locator, Page } from '@playwright/test';
import { signedOutTest } from '../fixtures';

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

/**
 * Opens a sidebar link inside the app, looking only inside its group (several groups have a
 * "Dashboard", "Reviews" or "Reports" link) and expanding the group first when needed.
 */
export async function openMenu(page: Page, group: string, link: string) {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const button = nav.getByRole('button', { name: group }).first();
  // Wait for the menu to render (count() does not wait): the group's button, or a top-level link.
  await expect(button.or(nav.getByRole('link', { name: link, exact: true })).first()).toBeVisible();
  // A top-level link (e.g. "My Payslips") has no group button: look in the whole menu.
  const groupId = (await button.count()) ? await button.getAttribute('aria-controls') : null;
  const scope = groupId ? page.locator(`#${groupId}`) : nav;
  const target = scope.getByRole('link', { name: link, exact: true }).first();
  if (groupId && !(await target.isVisible())) await button.click();
  await target.click();
}

/** The open dialog (the newest one). */
export const dialog = (page: Page): Locator => page.getByRole('dialog').last();
