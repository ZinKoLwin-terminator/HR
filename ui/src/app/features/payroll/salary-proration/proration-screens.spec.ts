import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { ProrationPolicyDataService } from '../../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { ProrationPolicyPageComponent } from './proration-policy-page.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

/** The "Try it" drawer is opened from the page header; its fields render in the overlay. */
async function openTry(fixture: ComponentFixture<unknown>) {
  const toggles = [
    ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      'button[aria-label="Toggle filters"]',
    ),
  ];
  toggles.find((b) => b.textContent?.includes('Try it'))!.click();
  await settle(fixture, 3);
}

/** Nothing is open at first: choose the saved rule from the Rules list. */
async function openRule(fixture: ComponentFixture<unknown>) {
  (fixture.nativeElement as HTMLElement)
    .querySelector<HTMLButtonElement>('button[aria-label^="Open the rule for"]')!
    .click();
  await settle(fixture, 3);
}

function configure() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
    ],
  });
}

function type(el: HTMLElement, selector: string, value: string) {
  const input = el.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

describe('ProrationPolicyPageComponent', () => {
  it('shows the rule, tries the customer example and saves a change', async () => {
    configure();
    const fixture = TestBed.createComponent(ProrationPolicyPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    await openRule(fixture);
    await openTry(fixture);

    // The sample: 330,000 basic, employed 5 of 31 days, on a fixed 30-day month.
    expect(document.querySelector('.result')?.textContent).toContain(
      '330,000 × (30 − 26) ÷ 30 = MMK 44,000 basic',
    );
    expect(el.querySelector('.formula')?.textContent).toContain(
      'Basic paid = basic salary × (30 − days not employed) ÷ 30',
    );
    type(document.body, 'input[formcontrolname="daysEmployed"]', '31');
    await settle(fixture, 2);
    expect(document.querySelector('.result')?.textContent).toContain(
      '330,000 (full month) = MMK 330,000 basic',
    );

    type(el, 'input[formcontrolname="fixedDays"]', '31');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 4);

    const [policy] = await firstValueFrom(TestBed.inject(ProrationPolicyDataService).getAll());
    expect(policy.fixedDays).toBe(31);
  });

  it('tries days employed for a joiner and a leaver as payroll pays them', async () => {
    configure();
    const fixture = TestBed.createComponent(ProrationPolicyPageComponent);
    await settle(fixture);
    await openRule(fixture);
    await openTry(fixture);
    const page = fixture.componentInstance;

    expect(document.querySelector('[formcontrolname="partMonth"]')).toBeNull();
    page['form'].controls.method.setValue('DaysEmployed');
    await settle(fixture, 2);

    // Joined on the 27th of July (5 of 31 days): the 31st is past the 30 fixed days, so 4 are paid.
    expect(document.querySelector('[formcontrolname="partMonth"]')).not.toBeNull();
    expect(document.querySelector('.result')?.textContent).toContain(
      '330,000 × 4 ÷ 30 = MMK 44,000 basic',
    );

    // Left on the 5th: all 5 days fall in the first 30.
    page['sample'].controls.partMonth.setValue('Left');
    await settle(fixture, 2);
    expect(document.querySelector('.result')?.textContent).toContain(
      '330,000 × 5 ÷ 30 = MMK 55,000 basic',
    );
  });

  it('refuses a fixed month outside 28 to 31 days', async () => {
    configure();
    const fixture = TestBed.createComponent(ProrationPolicyPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    await openRule(fixture);

    type(el, 'input[formcontrolname="fixedDays"]', '26');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 2);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Please fix');
    expect(el.textContent).toContain('Enter the days from 28 to 31.');
    const [policy] = await firstValueFrom(TestBed.inject(ProrationPolicyDataService).getAll());
    expect(policy.fixedDays).toBe(30);
  });
});
