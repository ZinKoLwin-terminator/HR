import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { firstValueFrom, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { PayrollRunDataService } from '../../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { PayrollReviewComponent } from './payroll-review.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

const button = (root: ParentNode, text: string) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.includes(text),
  )!;

describe('PayrollReviewComponent', () => {
  afterEach(() => TestBed.inject(MatSnackBar).dismiss());

  // Separation of duties is the server's (the demo does not enforce it): both refusals are shown as sent.
  it.each([
    'You processed this payroll period, so you cannot approve it. Another approver must do it.',
    'You set an overtime policy this payroll uses, so someone else must approve it.',
  ])('shows why the server refuses an approval: %s', async (message) => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    const runs = TestBed.inject(PayrollRunDataService);
    const draft = (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
    await firstValueFrom(runs.process(draft.id));
    const approve = vi
      .spyOn(runs, 'approve')
      .mockReturnValue(throwError(() => ({ code: 'Conflict', message })));

    const fixture = TestBed.createComponent(PayrollReviewComponent);
    fixture.componentRef.setInput('id', String(draft.id));
    await settle(fixture);
    button(fixture.nativeElement as HTMLElement, 'Approve payroll').click();
    await settle(fixture, 2);
    button(document.querySelector('app-payroll-action-dialog')!, 'Approve payroll').click();
    await settle(fixture, 4);

    expect(approve).toHaveBeenCalledWith(draft.id);
    expect(document.querySelector('mat-snack-bar-container')?.textContent).toContain(message);
    // Nothing changed: the period still waits for an approval.
    expect(button(fixture.nativeElement as HTMLElement, 'Approve payroll')).toBeTruthy();
  });

  it('tags Cash payslips, filters them and counts them by payment method', async () => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    const employees = TestBed.inject(EmployeeDataService);
    const empty = { bankName: '', branchName: '', accountName: '', accountNumber: '' };
    await firstValueFrom(employees.update(60, { bank: empty }));
    const runs = TestBed.inject(PayrollRunDataService);
    const draft = (await firstValueFrom(runs.getAll())).find((r) => r.status === 'Draft')!;
    await firstValueFrom(runs.process(draft.id));

    const fixture = TestBed.createComponent(PayrollReviewComponent);
    fixture.componentRef.setInput('id', String(draft.id));
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;

    // Employee 60 (Bank, account removed) and the two fictional Cash employees of the sample data.
    expect(root.querySelector('[data-testid="cash-summary"]')?.textContent).toContain(
      '3 payslips are paid in cash',
    );
    const chip = Array.from(root.querySelectorAll<HTMLButtonElement>('button.pill')).find((b) =>
      b.textContent?.trim().startsWith('Cash'),
    )!;
    expect(chip.textContent).toContain('3');
    chip.click();
    await settle(fixture, 2);
    const tags = Array.from(root.querySelectorAll('.tag')).map((t) => t.textContent?.trim());
    expect(tags).toContain('Cash');
  });
});
