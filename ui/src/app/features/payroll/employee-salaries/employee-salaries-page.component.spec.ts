import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import {
  SalaryAssignmentDataService,
  SalaryStructureDataService,
} from '../../../core/services/data/payroll-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { todayIso } from '../../../shared/utilities/date.util';
import { EmployeeSalariesPageComponent } from './employee-salaries-page.component';
import {
  EmployeeSalaryFormDialogComponent,
  SalaryFormData,
  SalaryPerson,
} from './employee-salary-form-dialog.component';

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

const button = (root: ParentNode, text: string) =>
  Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

describe('EmployeeSalariesPageComponent', () => {
  it('shows one current row per employee, and every row under All history', async () => {
    configure();
    const fixture = TestBed.createComponent(EmployeeSalariesPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const all = await firstValueFrom(TestBed.inject(SalaryAssignmentDataService).getAll());
    const today = todayIso();
    const withCurrent = new Set(
      all.filter((a) => a.effectiveFrom <= today).map((a) => a.employeeId),
    );

    const rows = () => el.querySelectorAll('tbody tr:not(:has(.none))');
    const pager = () => el.querySelector('app-list-pager')?.textContent ?? '';
    // Current rows at first (no filter applied); ten to a page.
    expect(el.querySelector('app-filter-popup .toggle__count')).toBeNull();
    expect(pager()).toContain(`of ${withCurrent.size} salary rows`);
    expect(rows()).toHaveLength(Math.min(withCurrent.size, 10));
    expect(el.querySelectorAll('tbody .state--Current')).toHaveLength(rows().length);

    // "All history" is chosen in the Filter drawer.
    (fixture.componentInstance as unknown as { setTab(tab: string): void }).setTab('all');
    await settle(fixture, 2);
    expect(rows()).toHaveLength(Math.min(all.length, 10));
    expect(pager()).toContain(`of ${all.length} salary rows`);
  });

  it('opens the details of a row with its history', async () => {
    configure();
    const fixture = TestBed.createComponent(EmployeeSalariesPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLElement>('tbody tr.salary-row')!.click();
    await settle(fixture);
    const dialog = document.querySelector('app-employee-salary-details-dialog')!;
    expect(dialog.textContent).toContain('Salary history');
    expect(dialog.querySelectorAll('.tl').length).toBeGreaterThan(0);
    expect(dialog.textContent).toContain('Net pay');
    expect(button(dialog, 'Revise salary')).toBeTruthy();
  });
});

describe('EmployeeSalaryFormDialogComponent', () => {
  async function renderForm(mode: SalaryFormData['mode']) {
    const holder = {} as SalaryFormData;
    const close = vi.fn();
    configure(holder, close);
    const api = TestBed.inject(SalaryAssignmentDataService);
    const structures = await firstValueFrom(TestBed.inject(SalaryStructureDataService).getAll());
    const mine = (await firstValueFrom(api.getAll()))
      .filter((a) => a.employeeId === 15)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
    // Employee 15 is in grade G3 (900,000 – 1,500,000) in the sample data.
    const person: SalaryPerson = {
      id: 15,
      name: 'Sample Person',
      code: 'EMP015',
      position: 'Accountant',
      photoUrl: null,
      gradeCode: 'G3',
      bandMin: 900_000,
      bandMax: 1_500_000,
    };
    const data: SalaryFormData = {
      mode,
      assignment: mine[0],
      employeeId: 15,
      people: new Map([[15, person]]),
      pickable: [person],
      structures,
      currency: 'MMK',
      today: todayIso(),
    };
    Object.assign(holder, data);
    const fixture = TestBed.createComponent(EmployeeSalaryFormDialogComponent);
    await settle(fixture);
    return { fixture, el: fixture.nativeElement as HTMLElement, close, latest: mine[0], api };
  }

  async function type(fixture: ComponentFixture<unknown>, el: HTMLElement, value: string) {
    const input = el.querySelector<HTMLInputElement>('#es-basic')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle(fixture, 30);
  }

  it('revises from the latest row: shows the previous salary, the change and the band error', async () => {
    const { fixture, el, latest } = await renderForm('revise');
    expect(el.textContent).toContain('Revise salary');
    expect(el.querySelector('.reason.is-on')?.textContent).toContain('Annual revision');

    await type(fixture, el, String(latest.basicSalary + 100_000));
    expect(el.querySelector('.change')?.textContent).toContain('+');
    expect(el.textContent).toContain('Net pay');
    expect(el.textContent).toContain('applies until');

    await type(fixture, el, '5000000');
    expect(el.textContent).toContain('Above the G3 band');
    expect(el.querySelector('.band__dot.is-out')).toBeTruthy();
  });

  it('saves an edit with the reason written into the remarks', async () => {
    const { fixture, el, close, latest, api } = await renderForm('edit');
    const update = vi.spyOn(api, 'update');
    expect(el.textContent).toContain('Edit salary row');

    button(el, 'Correction').click();
    await settle(fixture, 2);
    const note = el.querySelector<HTMLInputElement>('input[aria-label="Remarks"]')!;
    note.value = 'Typo in amount';
    note.dispatchEvent(new Event('input'));
    await settle(fixture, 2);
    button(el, 'Save changes').click();
    await settle(fixture);

    expect(update).toHaveBeenCalledWith(
      latest.id,
      expect.objectContaining({ remarks: 'Correction · Typo in amount' }),
    );
    expect(close).toHaveBeenCalled();
  });
});
