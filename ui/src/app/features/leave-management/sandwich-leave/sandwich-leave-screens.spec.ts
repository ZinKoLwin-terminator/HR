import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { provideRouter } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { LeaveApplication } from '../../../core/models/leave.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  LeaveApplicationDataService,
  SandwichLeaveRuleDataService,
} from '../../../core/services/data/leave-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { UnpaidDaysNoticeComponent } from '../leave-applications/unpaid-days-notice.component';
import { UnpaidDaysPanelComponent } from '../leave-applications/unpaid-days-panel.component';
import { SandwichLeavePageComponent } from './sandwich-leave-page.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

const text = (fixture: ComponentFixture<unknown>) =>
  (fixture.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ');

describe('sandwich leave screens', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  it('shows the rule as off and turns it on for weekends', async () => {
    const fixture = TestBed.createComponent(SandwichLeavePageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button[aria-label^="Open the rule for"]')!.click();
    await settle(fixture, 3);
    expect(text(fixture)).toContain('Off: leave around holidays and weekends stays paid');

    el.querySelector<HTMLButtonElement>(
      'mat-slide-toggle[formcontrolname="weekendEnabled"] button',
    )!.click();
    await settle(fixture, 2);
    expect(text(fixture)).toContain('On: weekends');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 4);

    const [rule] = await firstValueFrom(TestBed.inject(SandwichLeaveRuleDataService).getAll());
    expect([rule.holidayEnabled, rule.weekendEnabled, rule.exemptFromDays]).toEqual([
      false,
      true,
      5,
    ]);
  });

  it('names the days a request makes unpaid, and those of a finished month', async () => {
    const fixture = TestBed.createComponent(UnpaidDaysNoticeComponent);
    fixture.componentRef.setInput('days', [
      { date: '2026-10-30', applicationNo: null, monthClosed: true },
      { date: '2026-11-02', applicationNo: 'LV-2026-0007', monthClosed: false },
    ]);
    await settle(fixture, 1);
    expect(text(fixture)).toContain('1 day will become unpaid when you approve');
    expect(text(fixture)).toContain('Mon 2 Nov · in LV-2026-0007');
    expect(text(fixture)).toContain('Fri 30 Oct would be unpaid too, but stays paid');

    fixture.componentRef.setInput('days', []);
    await settle(fixture, 1);
    expect(text(fixture).trim()).toBe('');
  });

  it('keeps an unpaid day paid with the reason asked for', async () => {
    const api = TestBed.inject(LeaveApplicationDataService);
    const [sample] = await firstValueFrom(api.getAll());
    const day = { date: '2026-11-20', reason: null, waivedByName: null, waivedOn: null };
    const application: LeaveApplication = {
      ...sample,
      status: 'Approved',
      unpaidDays: [{ ...day, outcome: 'Unpaid' }],
    };
    vi.spyOn(TestBed.inject(ConfirmDialogService), 'prompt').mockReturnValue(of('Funeral'));
    const waive = vi.spyOn(api, 'waiveUnpaidDays').mockReturnValue(
      of({
        ...application,
        unpaidDays: [{ ...day, outcome: 'Waived', reason: 'Funeral', waivedByName: 'HR' }],
      }),
    );
    const fixture = TestBed.createComponent(UnpaidDaysPanelComponent);
    fixture.componentRef.setInput('application', application);
    await settle(fixture, 1);
    expect(text(fixture)).toContain('unpaid, deducted by payroll');

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button[aria-label^="Keep"]')!
      .click();
    await settle(fixture, 1);
    expect(waive).toHaveBeenCalledWith(application.id, ['2026-11-20'], 'Funeral');
    expect(text(fixture)).toContain('kept paid by HR: Funeral');
  });
});
