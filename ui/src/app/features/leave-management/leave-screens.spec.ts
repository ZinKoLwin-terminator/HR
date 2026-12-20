import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { todayIso } from '../../shared/utilities/date.util';
import { LeaveApplicationsPageComponent } from './leave-applications/leave-applications-page.component';
import { LeaveApprovalsPageComponent } from './leave-approvals/leave-approvals-page.component';
import { LeaveBalancesComponent } from './leave-balances/leave-balances.component';
import { LeaveCalendarComponent } from './leave-calendar/leave-calendar.component';
import { LeavePoliciesPageComponent } from './leave-policies/leave-policies-page.component';
import { LeaveTypesPageComponent } from './leave-types/leave-types-page.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
  await fixture.whenStable();
}

async function render<T>(
  component: Type<T>,
  inputs: Record<string, unknown> = {},
  rounds?: number,
) {
  const fixture = TestBed.createComponent(component);
  for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
  await settle(fixture, rounds);
  return { fixture, el: fixture.nativeElement as HTMLElement, instance: fixture.componentInstance };
}

const text = (node: { nativeElement: HTMLElement }) => node.nativeElement.textContent ?? '';

/** The pager line of a list, e.g. "Showing 1 – 10 of 32 applications". */
const pagerText = (el: HTMLElement) =>
  (el.querySelector('app-list-pager .pager__range')?.textContent ?? '').replace(/\s+/g, ' ');

/** The "label value" pairs beside the title. */
const summaryItems = (el: HTMLElement) =>
  [...el.querySelectorAll('.summary__item')].map(
    (i) =>
      `${i.querySelector('.summary__label')?.textContent?.trim()} ${i.querySelector('.summary__value')?.textContent?.trim()}`,
  );

/** Chooses an option of a select in the Filter drawer ("All" clears it), then closes the drawer. */
async function filterBy(fixture: ComponentFixture<unknown>, label: string, option: RegExp) {
  const el = fixture.nativeElement as HTMLElement;
  el.querySelector<HTMLButtonElement>('button[aria-label="Toggle filters"]')!.click();
  await settle(fixture, 2);
  const field = [...document.querySelectorAll('app-filter-field')].find(
    (f) => f.querySelector('.label')?.textContent?.trim() === label,
  )!;
  field.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
  await settle(fixture, 2);
  [...document.querySelectorAll<HTMLElement>('mat-option')]
    .find((o) => option.test(o.textContent?.trim() ?? ''))!
    .click();
  await settle(fixture, 2);
  [...document.querySelectorAll<HTMLButtonElement>('.drawer__footer button')]
    .find((b) => b.textContent?.trim() === 'Done')!
    .click();
  // The drawer slides out before it is removed.
  await new Promise((resolve) => setTimeout(resolve, 250));
  await settle(fixture, 2);
}

/** Types into a list's search box and waits for its debounce. */
async function searchFor(fixture: ComponentFixture<unknown>, term: string) {
  const el = fixture.nativeElement as HTMLElement;
  const search = el.querySelector<HTMLInputElement>('app-search-field input')!;
  search.value = term;
  search.dispatchEvent(new Event('input'));
  await new Promise((resolve) => setTimeout(resolve, 350));
  await settle(fixture, 2);
}

describe('leave screens', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        // Overlays (the calendar) close at once instead of after an animation.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  it('lists leave types with entitlements and usage', async () => {
    const { fixture, el } = await render(LeaveTypesPageComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Leave types');
    const typeRows = fixture.debugElement.queryAll(By.css('tr.type-row'));
    expect(typeRows).toHaveLength(7);
    // Paid, open-to-everyone types first; unpaid last
    expect(text(typeRows[6])).toContain('Unpaid leave');
    const annual = typeRows.find((r) => text(r).includes('Annual leave'))!;
    expect(text(annual)).toContain('Paid');
    expect(text(annual)).toContain('Carry forward 5 days');
    expect(text(annual)).toContain('Up to 10 days at a time');
    const medical = typeRows.find((r) => text(r).includes('Medical leave'))!;
    expect(text(medical)).toContain('Document needed');
    expect(text(medical)).toContain('All at once if needed');
    const maternity = typeRows.find((r) => text(r).includes('Maternity'))!;
    expect(text(maternity)).toContain('Women only');
    expect(el.textContent).toContain(`Used in ${new Date().getFullYear()}`);
    expect(pagerText(el)).toContain('of 7 leave types');
    expect(summaryItems(el)[0]).toBe('Total leave types 7');

    // The Rule filter (in the Filter drawer) filters the list
    await filterBy(fixture, 'Rule', /^Unpaid$/);
    expect(fixture.debugElement.queryAll(By.css('tr.type-row'))).toHaveLength(1);
    expect(pagerText(el)).toContain('of 1 leave types');
  });

  it('lists leave policies grouped by leave type with targeting, days and accrual', async () => {
    const { fixture, el } = await render(LeavePoliciesPageComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Leave policies');
    const policyRows = () => fixture.debugElement.queryAll(By.css('tr.policy-row'));
    expect(policyRows()).toHaveLength(9);
    // One row group per leave type that has policies: annual, casual, medical
    expect(el.querySelectorAll('tbody.group')).toHaveLength(3);
    expect(pagerText(el)).toContain('of 9 policies');

    const standard = policyRows().find((r) => text(r).includes('standard (after 3 months)'))!;
    expect(text(standard)).toContain('Base policy');
    expect(text(standard)).toContain('3 months');
    expect(text(standard)).toContain('All grades');
    expect(text(standard)).toContain('default');
    const executives = policyRows().find((r) => text(r).includes('executives'))!;
    expect(text(executives)).toContain('+10');
    expect(text(executives)).toContain('Specific');
    expect(text(policyRows().find((r) => text(r).includes('monthly accrual'))!)).toContain(
      '0.5 days a month',
    );

    // The Leave type filter (in the Filter drawer) keeps one leave type
    await filterBy(fixture, 'Leave type', /^Casual/i);
    expect(policyRows()).toHaveLength(1);
    expect(el.querySelectorAll('tbody.group')).toHaveLength(1);
  });

  it('shows which policy applies to an employee profile', async () => {
    const { fixture } = await render(LeavePoliciesPageComponent);
    // The finder is a drawer, opened from the toolbar.
    const toggles = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        'button[aria-label="Toggle filters"]',
      ),
    ];
    toggles.find((t) => t.textContent?.includes('Which policy applies?'))!.click();
    await settle(fixture, 3);
    const answer = () => document.querySelector('.finder__result')?.textContent ?? '';
    const pick = async (label: string, option: string) => {
      const field = [...document.querySelectorAll<HTMLElement>('app-filter-field')].find(
        (f) => f.querySelector('.label')?.textContent?.trim() === label,
      )!;
      field.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
      await settle(fixture, 3);
      [...document.querySelectorAll<HTMLElement>('mat-option')]
        .find((o) => o.textContent?.trim().startsWith(option))!
        .click();
      await settle(fixture, 3);
    };
    // Annual leave, a senior manager: the grade policy wins over the base policy
    await pick('Job grade', 'G7');
    expect(answer()).toContain('20');
    expect(answer()).toContain('senior managers');
    // A new joiner on a grade without its own policy is not yet entitled (needs 3 months)
    await pick('Job grade', 'G1');
    await pick('Length of service', 'New joiner');
    expect(answer()).toMatch(/not yet entitled \(needs 3 months\)/i);
  });

  it('lists applications with a status filter, search and the Apply button', async () => {
    const { fixture, el } = await render(LeaveApplicationsPageComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Leave applications');
    const appRows = () => fixture.debugElement.queryAll(By.css('tr.app-row'));
    const period = el.querySelector<HTMLElement>('mat-select[aria-label="Leave dates"]')!;
    const choose = async (label: string) => {
      period.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
      await settle(fixture, 3);
      [...document.querySelectorAll<HTMLElement>('mat-option')]
        .find((o) => o.textContent?.trim() === label)!
        .click();
      await settle(fixture);
    };
    // An approver opens on today's leave: fewer rows than seeded, no calendar field yet
    expect(period.textContent).toContain('Today');
    expect(appRows().length).toBeLessThan(32);
    expect(el.querySelector('app-date-range-field')).toBeNull();
    // Custom range opens the calendar on today
    await choose('Custom range');
    const dateInputs = el.querySelectorAll<HTMLInputElement>('app-date-range-field input');
    const [y, m, d] = todayIso().split('-');
    expect(dateInputs[0].value).toBe(`${d}/${m}/${y}`);
    expect(dateInputs[1].value).toBe(`${d}/${m}/${y}`);
    expect(document.querySelector('mat-calendar')).not.toBeNull();
    // Closing the calendar keeps the dates it opened on.
    document.querySelector<HTMLElement>('.mat-datepicker-close-button')!.click();
    await settle(fixture);
    // "All dates" shows every application
    await choose('All dates');
    expect(el.querySelector('app-date-range-field')).toBeNull();
    // Every seeded application, ten to a page
    expect(pagerText(el)).toContain('of 32 applications');
    expect(appRows()).toHaveLength(10);
    // Newest first, with the number under the name and the days under the dates
    expect(text(appRows()[0])).toMatch(/LV-\d{4}-0032/);
    expect(text(appRows()[0])).toMatch(/\d+(\.5)? days?/);
    expect(el.querySelector('button[mat-flat-button]')?.textContent).toContain('Apply for leave');

    // Waiting = submitted requests, counted beside the title
    expect(summaryItems(el)).toContain('Waiting 9');
    await filterBy(fixture, 'Status', /^Waiting\b/);
    expect(appRows()).toHaveLength(9);
    expect(appRows().every((r) => text(r).includes('Waiting'))).toBe(true);

    await filterBy(fixture, 'Status', /^Cancelled\b/);
    expect(appRows()).toHaveLength(2);
    expect(appRows().every((r) => r.nativeElement.classList.contains('is-cancelled'))).toBe(true);

    // Search by reason
    await filterBy(fixture, 'Status', /^All$/);
    await searchFor(fixture, 'Ngapali');
    expect(appRows()).toHaveLength(1);
  }, 20_000); // the Filter drawer three times, then the search debounce

  it('shows the waiting queue beside a review panel with balance and team cover', async () => {
    const { fixture, el } = await render(LeaveApprovalsPageComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Leave approvals');
    const cards = () => fixture.debugElement.queryAll(By.css('button.q'));
    expect(cards()).toHaveLength(9); // seeded waiting requests
    // The soonest start first, and that one is under review
    expect(text(cards()[0])).toContain('Pwint Phyu Thu');
    expect(el.querySelector('.p-head__name')?.textContent).toContain('Pwint Phyu Thu');
    expect(el.querySelector('.p-foot__count')?.textContent).toContain('1 of 9 waiting');

    // Two Engineering teammates are off on Pyae Phyo Kyaw's days
    const pyae = cards().find((c) => text(c).includes('Pyae Phyo Kyaw'))!;
    expect(text(pyae)).toContain('2 teammates off then');
    pyae.nativeElement.click();
    await settle(fixture, 2);
    const panel = el.querySelector('.panel')!;
    expect(panel.textContent).toContain('Engineering cover');
    expect(panel.textContent).toContain('2 of 13 teammates also off');
    expect(panel.textContent).toContain('Phyu Sin Thant');
    expect(panel.textContent).toContain('Hla Hla Win');
    expect(panel.querySelector('.balance__figures')?.textContent).toMatch(/\d+ → \d+ days/);
    expect(panel.querySelectorAll('app-leave-day-cells li').length).toBeGreaterThan(0);

    // Rejecting needs remarks
    el.querySelector<HTMLButtonElement>('button.reject')!.click();
    await settle(fixture, 1);
    expect(el.querySelector('.remarks__error')?.textContent).toContain('Give a reason');
    expect(cards()).toHaveLength(9);

    // Approving moves on to the next request at once (sent when the Undo window closes)
    el.querySelector<HTMLButtonElement>('button.approve')!.click();
    await settle(fixture, 1);
    expect(cards()).toHaveLength(8);
    expect(el.querySelector('.p-head__name')?.textContent).not.toContain('Pyae Phyo Kyaw');
  });

  it('shows decision history with a decision filter, who decided and remarks', async () => {
    const { fixture, el } = await render(LeaveApprovalsPageComponent, { tab: 'history' });
    const histRows = () => fixture.debugElement.queryAll(By.css('tr.h-row'));
    // 21 decisions, ten to a page
    expect(pagerText(el)).toContain('of 21 decisions');
    expect(histRows().length).toBe(10);
    expect(
      histRows()
        .map(text)
        .every((t) => /Approved|Rejected|Cancelled/.test(t)),
    ).toBe(true);
    // No "Approved." filler: approvals without remarks say so
    expect(el.textContent).toContain('No remarks');
    expect(el.textContent).not.toContain('Approved.');

    await filterBy(fixture, 'Decision', /^Cancelled\b/);
    expect(histRows()).toHaveLength(2);
    // Employees cancelled these themselves
    expect(histRows().every((r) => text(r).includes('Employee'))).toBe(true);
  });

  it('shows company-wide use, then days left per employee with a details modal', async () => {
    const { fixture, el } = await render(LeaveBalancesComponent);
    const balRows = () => fixture.debugElement.queryAll(By.css('tr.bal-row'));
    expect(el.querySelector('h1')?.textContent).toContain('Leave balances');

    // Beside the title: employees, annual, casual and medical use, then the low-balance count
    const stats = summaryItems(el);
    expect(stats).toHaveLength(5);
    expect(stats[0]).toBe('Employees 58');
    expect(stats[1]).toMatch(/^Annual leave used \d+%$/);
    expect(stats[4]).toMatch(/^Low balance \d+$/);

    // Columns: types open to everyone, with short names
    const headers = [...el.querySelectorAll('.bal-table thead th')].map((t) =>
      t.textContent?.trim(),
    );
    expect(headers.slice(0, 3)).toEqual(['Employee', 'Annual', 'Casual']);
    expect(headers).not.toContain('Maternity');

    // Ten rows to a page
    expect(balRows()).toHaveLength(10);
    expect(pagerText(el)).toContain('of 58 employees');
    const first = text(balRows()[0]);
    expect(first).toContain('Thura Aung');
    expect(first).toContain('/ 30'); // executive annual leave: 25 of its own and 5 carried forward

    // Low balance: every row left has an orange annual or casual cell
    await filterBy(fixture, 'Balance', /^Low balance$/);
    // As many rows as the low-balance count beside the title
    const low = stats[4].replace('Low balance ', '');
    expect(pagerText(el)).toContain(`of ${low} employees`);
    expect(balRows().every((r) => r.query(By.css('.cell--low')) !== null)).toBe(true);
    await filterBy(fixture, 'Balance', /^All$/);

    // Details: a card per leave type with where its days come from
    (balRows()[0].nativeElement as HTMLElement).click();
    await settle(fixture, 2);
    const modal = document.querySelector('app-leave-balance-details-dialog')!;
    expect(modal.textContent).toContain('Thura Aung');
    expect(modal.querySelectorAll('.card').length).toBeGreaterThanOrEqual(5);
    const annual = [...modal.querySelectorAll('.card')].find((c) =>
      c.textContent?.includes('Annual leave'),
    )!;
    expect(annual.textContent).toContain('Carry forward up to 5');
    expect(annual.textContent).toContain('Policy: executives (default 15)');
    expect(modal.textContent).toContain('View Thura’s applications');
  }, 20_000); // renders the rows, the filter drawer, then the details modal

  it('draws the calendar for the current month with leave bars, a day panel and a compact list', async () => {
    const { fixture, el } = await render(LeaveCalendarComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Leave calendar');
    expect(el.querySelectorAll('[role="grid"] [role="columnheader"]')).toHaveLength(7);
    expect(fixture.debugElement.queryAll(By.css('.week')).length).toBeGreaterThanOrEqual(5);
    expect(fixture.debugElement.queryAll(By.css('.bar')).length).toBeGreaterThan(3);
    expect(fixture.debugElement.queryAll(By.css('.agenda__day')).length).toBeGreaterThan(0);
    expect(el.querySelector('.month-label')?.textContent?.trim()).toMatch(/^[A-Z][a-z]+ \d{4}$/);
    // Today is selected and described in the side panel
    expect(el.querySelectorAll('.cell--selected')).toHaveLength(1);
    expect(el.querySelector('.panel__kind')?.textContent).toContain('Today');
    expect(el.querySelector('.panel .tag--away')?.textContent).toMatch(/\d+ (person|people) away/);
  });

  it('shows only waiting leave, outlined, when Waiting is chosen', async () => {
    const { fixture, el } = await render(LeaveCalendarComponent);
    const waiting = [...el.querySelectorAll<HTMLButtonElement>('.pill')].find(
      (b) => b.textContent?.trim() === 'Waiting',
    )!;
    waiting.click();
    await settle(fixture);
    expect(waiting.getAttribute('aria-pressed')).toBe('true');
    const bars = fixture.debugElement.queryAll(By.css('.bar'));
    expect(bars.length).toBeGreaterThan(0);
    expect(bars.every((b) => b.nativeElement.classList.contains('bar--waiting'))).toBe(true);
  });
});
