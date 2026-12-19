import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AbsenceDeductionPolicyDataService } from '../../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { AbsenceDeductionPolicyPageComponent } from './absence-deduction-policy-page.component';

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

describe('AbsenceDeductionPolicyPageComponent', () => {
  it('shows the rule, tries an example and saves a change', async () => {
    configure();
    const fixture = TestBed.createComponent(AbsenceDeductionPolicyPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    await openRule(fixture);
    await openTry(fixture);

    // The sample: 450,000 basic, 1 absent day, ÷ 30.
    expect(document.querySelector('.result')?.textContent).toContain(
      '450,000 ÷ 30 × 1 day = MMK 15,000 deducted',
    );
    expect(el.querySelector('.formula')?.textContent).toContain(
      'Absence deduction = basic salary ÷ 30 × absent days',
    );
    // The rules table lists the saved rule and marks it as the one in the form.
    const rule = el.querySelector('app-policy-rules li.card');
    expect(rule?.textContent).toContain('basic ÷ 30 a day');
    expect(rule?.textContent).toContain('Shown beside');
    type(document.body, 'input[formcontrolname="days"]', '3');
    await settle(fixture, 2);
    expect(document.querySelector('.result')?.textContent).toContain('45,000 deducted');

    type(el, 'input[formcontrolname="divisorDays"]', '26');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 4);

    const [policy] = await firstValueFrom(
      TestBed.inject(AbsenceDeductionPolicyDataService).getAll(),
    );
    expect(policy.divisorDays).toBe(26);
  });

  it('refuses a fixed divisor without days', async () => {
    configure();
    const fixture = TestBed.createComponent(AbsenceDeductionPolicyPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    await openRule(fixture);

    type(el, 'input[formcontrolname="divisorDays"]', '40');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 2);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Please fix');
    expect(el.textContent).toContain('Enter the days from 1 to 31.');
    const [policy] = await firstValueFrom(
      TestBed.inject(AbsenceDeductionPolicyDataService).getAll(),
    );
    expect(policy.divisorDays).toBe(30);
  });
});
