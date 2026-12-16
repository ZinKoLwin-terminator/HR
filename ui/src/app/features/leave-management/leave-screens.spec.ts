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
    expect(el.querySelector('.bar__count')?.textContent).toContain('7 of 7 leave types');

    // The rule chips filter the list
    const chip = [...el.querySelectorAll<HTMLButtonElement>('.chip-btn')].find(
      (b) => b.textContent?.trim() === 'Unpaid',
    )!;
    chip.click();
    fixture.detectChanges();
    expect(fixture.debugElement.queryAll(By.css('tr.type-row'))).toHaveLength(1);
  });

  it('lists leave policies grouped by leave type with targeting, days and accrual', async () => {
    const { fixture, el } = await render(LeavePoliciesPageComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Leave policies');
    const policyRows = () => fixture.debugElement.queryAll(By.css('tr.policy-row'));
    expect(policyRows()).toHaveLength(9);
    // One card per leave type that has policies: annual, casual, medical
    expect(el.querySelectorAll('section.group')).toHaveLength(3);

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

    // The leave type tabs filter the cards
    const casual = [...el.querySelectorAll<HTMLButtonElement>('button.tab')].find((b) =>
      /casual/i.test(b.textContent ?? ''),
    )!;
    casual.click();
    fixture.detectChanges();
    expect(policyRows()).toHaveLength(1);
  });

  it('shows which policy applies to an employee profile', async () => {
    const { fixture, el } = await render(LeavePoliciesPageComponent);
    const answer = () => el.querySelector('.finder__result')?.textContent ?? '';
    const pick = (label: string, value: string) => {
      const select = el.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };
    // Annual leave, a senior manager: the grade policy wins over the base policy
    pick('Job grade', '7');
    expect(answer()).toContain('20');
    expect(answer()).toContain('senior managers');
    // A new joiner on a grade without its own policy is not yet entitled (needs 3 months)
    pick('Job grade', '1');
    pick('Length of service', '0');
    expect(answer()).toMatch(/not yet entitled \(needs 3 months\)/i);
  });

  it('lists applications with status tabs, search and the Apply button', async () => {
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
    expect(appRows()).toHaveLength(32); // every seeded application
    // Newest first, with the number under the name and the days under the dates
    expect(text(appRows()[0])).toMatch(/LV-\d{4}-0032/);
    expect(text(appRows()[0])).toMatch(/\d+(\.5)? days?/);
    expect(el.querySelector('.foot__count')?.textContent).toContain('32 of 32 applications');
    expect(el.querySelector('button[mat-flat-button]')?.textContent).toContain('Apply for leave');

    const tab = (label: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button.tab')].find((b) =>
        b.textContent?.trim().startsWith(label),
      )!;
    // Waiting = submitted requests; its count is highlighted
    expect(tab('Waiting').querySelector('.count--alert')?.textContent?.trim()).toBe('9');
    tab('Waiting').click();
    fixture.detectChanges();
    expect(appRows()).toHaveLength(9);
    expect(appRows().every((r) => text(r).includes('Waiting'))).toBe(true);

    tab('Cancelled').click();
    fixture.detectChanges();
    expect(appRows()).toHaveLength(2);
    expect(appRows().every((r) => r.nativeElement.classList.contains('is-cancelled'))).toBe(true);

    // Search by reason
    tab('All').click();
    const search = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'Ngapali';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(appRows()).toHaveLength(1);
  });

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

  it('shows decision history with status chips, who decided and remarks', async () => {
    const { fixture, el } = await render(LeaveApprovalsPageComponent, { tab: 'history' });
    const histRows = () => fixture.debugElement.queryAll(By.css('tr.h-row'));
    expect(histRows().length).toBe(21);
    expect(
      histRows()
        .map(text)
        .every((t) => /Approved|Rejected|Cancelled/.test(t)),
    ).toBe(true);
    // No "Approved." filler: approvals without remarks say so
    expect(el.textContent).toContain('No remarks');
    expect(el.textContent).not.toContain('Approved.');

    const chip = (label: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('.chip')].find((b) =>
        b.textContent?.trim().startsWith(label),
      )!;
    chip('Cancelled').click();
    await settle(fixture, 1);
    expect(histRows()).toHaveLength(2);
    // Employees cancelled these themselves
    expect(histRows().every((r) => text(r).includes('Employee'))).toBe(true);
  });

  it('shows company-wide use, then days left per employee with a details modal', async () => {
    const { fixture, el } = await render(LeaveBalancesComponent);
    const balRows = () => fixture.debugElement.queryAll(By.css('tr.bal-row'));
    expect(el.querySelector('h1')?.textContent).toContain('Leave balances');

    // Cards: annual, casual and medical use, then the low-balance count
    const stats = [...el.querySelectorAll('.stat')].map((s) => s.textContent ?? '');
    expect(stats).toHaveLength(4);
    expect(stats[0]).toMatch(/Annual leave\s*\d+%\s*used/);
    expect(stats[0]).toMatch(/[\d.]+ of [\d.]+ days taken company-wide/);
    expect(stats[3]).toContain('Low balance');

    // Columns: types open to everyone, with short names
    const headers = [...el.querySelectorAll('.bal-table thead th')].map((t) =>
      t.textContent?.trim(),
    );
    expect(headers.slice(0, 3)).toEqual(['Employee', 'Annual', 'Casual']);
    expect(headers).not.toContain('Maternity');

    // 50 rows first, then "Show more"
    expect(balRows()).toHaveLength(50);
    expect(el.querySelector('.foot__count')?.textContent).toContain('50 of 58 employees');
    const first = text(balRows()[0]);
    expect(first).toContain('Thura Aung');
    expect(first).toContain('/ 25'); // executive annual leave entitlement

    // Low balance: every row left has an orange annual or casual cell
    const chip = (label: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('.chip')].find(
        (b) => b.textContent?.trim() === label,
      )!;
    chip('Low balance').click();
    await settle(fixture, 1);
    expect(balRows().every((r) => r.query(By.css('.cell--low')) !== null)).toBe(true);
    chip('All employees').click();
    await settle(fixture, 1);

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
  }, 20_000); // renders 50 rows, then the details modal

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
