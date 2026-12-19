import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import {
  AttendanceBonusPolicyDataService,
  PayItemDataService,
} from '../../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { todayIso } from '../../../shared/utilities/date.util';
import { GenerateAttendanceBonusDialogComponent } from '../pay-items/generate-attendance-bonus-dialog.component';
import { PayItemsPageComponent } from '../pay-items/pay-items-page.component';
import { AttendanceBonusPolicyPageComponent } from './attendance-bonus-policy-page.component';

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

function configure(dialogData: object = {}, close = vi.fn()) {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      { provide: MAT_DIALOG_DATA, useValue: dialogData },
      { provide: MatDialogRef, useValue: { close } },
    ],
  });
}

const month = todayIso().slice(0, 7);

describe('GenerateAttendanceBonusDialogComponent', () => {
  it('previews the month as provisional and saves it', async () => {
    const close = vi.fn();
    configure({ month, currency: 'MMK' }, close);
    const fixture = TestBed.createComponent(GenerateAttendanceBonusDialogComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
    expect(el.textContent).toContain('Provisional');
    expect(el.textContent).toContain('New');
    const save = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Save'))!;
    expect(save.disabled).toBe(false);

    save.click();
    await settle(fixture, 4);
    expect(close).toHaveBeenCalledWith(expect.any(Number));
    expect(close.mock.calls[0][0]).toBeGreaterThan(0);
    const [year, m] = month.split('-').map(Number);
    const page = await firstValueFrom(
      TestBed.inject(PayItemDataService).query({
        pageIndex: 0,
        pageSize: 500,
        filters: { year, month: m },
      }),
    );
    expect(page.items.some((i) => i.source === 'AttendanceBonus')).toBe(true);
  });

  it('shows why a month cannot be generated', async () => {
    configure({ month: '2999-01', currency: 'MMK' });
    const fixture = TestBed.createComponent(GenerateAttendanceBonusDialogComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'Choose the current or an earlier month.',
    );
  });
});

describe('PayItemsPageComponent with the attendance bonus', () => {
  it('offers the generator and marks generated items', async () => {
    configure();
    const [year, m] = month.split('-').map(Number);
    await firstValueFrom(TestBed.inject(PayItemDataService).generateAttendanceBonus(year, m, true));
    const fixture = TestBed.createComponent(PayItemsPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.textContent).toContain('Generate attendance bonus');
    expect(el.querySelector('tbody')?.textContent).toContain('Generated');
  });
});

describe('AttendanceBonusPolicyPageComponent', () => {
  it('shows the rule, tries a count and saves a change', async () => {
    configure();
    const fixture = TestBed.createComponent(AttendanceBonusPolicyPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    // By default nothing is chosen: the cards show, but with no tiers and nothing to save.
    expect(el.querySelector('#tiers-heading')).not.toBeNull();
    expect(el.querySelector('#formula-heading')).not.toBeNull();
    expect(el.querySelector('.tier')).toBeNull();
    expect(el.textContent).toContain('Select company');
    await openRule(fixture);
    await openTry(fixture);

    expect(el.textContent).toContain('0.5–1 day');
    expect(el.textContent).toContain('1.5+ days');
    expect(document.querySelector('.result')?.textContent).toContain(
      '1 day counted is in the tier 0.5–1 day → MMK 30,000',
    );
    expect(el.querySelector('.steps')?.textContent).toContain('0.5–1 day counted → MMK 30,000');

    const amounts = el.querySelectorAll<HTMLInputElement>('.tier input[formcontrolname="amount"]');
    amounts[1].value = '35000';
    amounts[1].dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 4);

    const [policy] = await firstValueFrom(
      TestBed.inject(AttendanceBonusPolicyDataService).getAll(),
    );
    expect(policy.tiers[1].amount).toBe(35000);
  });

  it('refuses tiers that do not start at 0 days', async () => {
    configure();
    const fixture = TestBed.createComponent(AttendanceBonusPolicyPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    await openRule(fixture);

    const from = el.querySelector<HTMLInputElement>('.tier input[formcontrolname="fromDays"]')!;
    from.value = '1';
    from.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 2);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Please fix');
    expect(el.textContent).toContain('The first tier starts at 0 days.');
    const [policy] = await firstValueFrom(
      TestBed.inject(AttendanceBonusPolicyDataService).getAll(),
    );
    expect(policy.tiers[0].fromDays).toBe(0);
  });
});
