import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import {
  PayItemDataService,
  PayrollRunDataService,
  SalaryComponentDataService,
} from '../../../core/services/data/payroll-data.services';
import { MOCK_PAY_ITEMS } from '../../../mock-data/payroll/pay-items.mock';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { todayIso } from '../../../shared/utilities/date.util';
import { PayItemFormData, PayItemFormDialogComponent } from './pay-item-form-dialog.component';
import { PayItemsPageComponent } from './pay-items-page.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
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

describe('PayItemsPageComponent', () => {
  it('lists the items of the current month with the totals', async () => {
    configure();
    const fixture = TestBed.createComponent(PayItemsPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('tbody tr:not(:has(.none))')).toHaveLength(MOCK_PAY_ITEMS.length);
    expect(el.querySelector('app-list-summary')?.textContent).toContain(
      String(MOCK_PAY_ITEMS.length),
    );
    expect(el.querySelector('app-list-pager')?.textContent).toContain(
      `of ${MOCK_PAY_ITEMS.length} pay items`,
    );
    expect(el.textContent).toContain('Pay difference (+)');
    expect(el.querySelector('.note--lock')).toBeNull();
  });

  it('shows the lock once the month is processed', async () => {
    configure();
    const runs = TestBed.inject(PayrollRunDataService);
    const run = (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
    await firstValueFrom(runs.process(run.id));

    const fixture = TestBed.createComponent(PayItemsPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.note--lock')?.textContent).toContain(
      'locked (Pending Approval). Return the period to draft first.',
    );
    expect(el.querySelectorAll('tbody button[aria-label^="Actions"]')).toHaveLength(0);
  });

  it('shows an empty month', async () => {
    configure();
    const fixture = TestBed.createComponent(PayItemsPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button[aria-label="Previous month"]')!.click();
    await settle(fixture);
    expect(el.querySelector('tbody .none')?.textContent).toContain('No pay items in');
  });
});

describe('PayItemFormDialogComponent', () => {
  it('checks the fields before saving and saves a change of amount', async () => {
    const close = vi.fn();
    const data = {} as PayItemFormData;
    configure(data, close);
    const page = await firstValueFrom(
      TestBed.inject(PayItemDataService).query({ pageIndex: 0, pageSize: 1, filters: {} }),
    );
    const item = page.items[0];
    Object.assign(data, {
      item,
      employeeLabel: 'Sample person (E1)',
      month: todayIso().slice(0, 7),
      components: await firstValueFrom(TestBed.inject(SalaryComponentDataService).getAll()),
      currency: 'MMK',
    } satisfies PayItemFormData);
    const fixture = TestBed.createComponent(PayItemFormDialogComponent);
    await settle(fixture, 2);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Never printed on the payslip.');

    const amount = el.querySelector<HTMLInputElement>('input[type="number"]')!;
    amount.value = '0';
    amount.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 2);
    expect(el.textContent).toContain('Enter an amount greater than 0');
    expect(close).not.toHaveBeenCalled();

    amount.value = '1500.25';
    amount.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle(fixture, 4);
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ id: item.id, amount: 1500.25 }));
  });
});
