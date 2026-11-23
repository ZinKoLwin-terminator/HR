import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AttendanceAdjustmentDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { adjustmentChanges, adjustmentEffects, adjustmentRef } from './adjustment-utils';
import { AdjustmentFormData } from './adjustment-form-dialog.component';
import { AdjustmentsPageComponent } from './adjustments-page.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

async function renderPage() {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      // The toast closes at once, so its Undo / timeout result arrives within the test.
      { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
    ],
  });
  const fixture = TestBed.createComponent(AdjustmentsPageComponent);
  await settle(fixture);
  const el = fixture.nativeElement as HTMLElement;
  const pendingCount = () =>
    Number(el.querySelector('.tab__count[data-tab="Pending"]')?.textContent?.trim());
  return { fixture, el, pendingCount };
}

const button = (root: ParentNode, text: string) =>
  Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

describe('AdjustmentsPageComponent', () => {
  afterEach(() => TestBed.inject(MatSnackBar).dismiss());

  it('opens on Pending with inline approve / reject', async () => {
    const { el, pendingCount } = await renderPage();
    expect(el.querySelector('.tab.is-on')?.textContent).toContain('Pending');
    const shown = Math.min(pendingCount(), 25);
    expect(el.querySelectorAll('tr.adj-row')).toHaveLength(shown);
    expect(el.querySelectorAll('tr.adj-row .decide__approve')).toHaveLength(shown);
  });

  it('can undo an approval before it is sent, and sends it when the toast closes', async () => {
    const { fixture, el, pendingCount } = await renderPage();
    const decide = vi.spyOn(TestBed.inject(AttendanceAdjustmentDataService), 'decide');
    const before = pendingCount();

    el.querySelector<HTMLButtonElement>('tr.adj-row .decide__approve')!.click();
    await settle(fixture, 2);
    expect(pendingCount()).toBe(before - 1);
    document.querySelector<HTMLButtonElement>('.mat-mdc-snack-bar-action')!.click();
    await settle(fixture, 4);
    expect(pendingCount()).toBe(before);
    expect(decide).not.toHaveBeenCalled();

    el.querySelector<HTMLButtonElement>('tr.adj-row .decide__approve')!.click();
    await settle(fixture, 2);
    TestBed.inject(MatSnackBar).dismiss();
    await settle(fixture, 4);
    expect(decide).toHaveBeenCalledWith(expect.any(Number), 'Approved', '');
    expect(pendingCount()).toBe(before - 1);
  });

  it('needs remarks to reject', async () => {
    const { fixture, el } = await renderPage();
    el.querySelector<HTMLButtonElement>('tr.adj-row .decide__reject')!.click();
    await settle(fixture, 2);
    const dialog = document.querySelector('app-adjustment-details-dialog') as HTMLElement;
    expect(dialog.textContent).toContain('Recorded');
    button(dialog, 'Reject').click();
    await settle(fixture, 2);
    expect(dialog.textContent).toContain('Add a reason so the employee knows why.');
  });

  it('asks for the required fields in a new request', async () => {
    const { fixture, el } = await renderPage();
    button(el, 'Add adjustment').click();
    await settle(fixture, 2);
    const dialog = document.querySelector('app-adjustment-form-dialog') as HTMLElement;
    expect(dialog.textContent).toContain('Enter both times to see the effect');
    button(dialog, 'Submit adjustment').click();
    await settle(fixture, 2);
    expect(dialog.textContent).toContain('Employee is required.');
    expect(dialog.textContent).toContain('Reason is required.');
  });
});

describe('adjustment helpers', () => {
  const base = {
    currentCheckIn: '09:39',
    currentCheckOut: '18:10',
    requestedCheckIn: '08:58',
    requestedCheckOut: null,
    requestedStatus: null,
  };
  const shift = { startTime: '09:00', graceMinutes: 15 };

  it('compares recorded and requested values', () => {
    expect(adjustmentChanges(base)).toEqual([
      { label: 'Check-in', recorded: '09:39', requested: '08:58', changed: true, note: '−41 min' },
      {
        label: 'Check-out',
        recorded: '18:10',
        requested: '18:10',
        changed: false,
        note: 'no change',
      },
      {
        label: 'Time at work',
        recorded: '8h 31m',
        requested: '9h 12m',
        changed: true,
        note: '',
      },
    ]);
    const missing = adjustmentChanges({
      ...base,
      currentCheckIn: null,
      requestedStatus: 'Present',
    });
    expect(missing[0]).toEqual({
      label: 'Check-in',
      recorded: 'no check-in',
      requested: '08:58',
      changed: true,
      note: 'added',
    });
    expect(missing[2].recorded).toBe('—');
    expect(missing[3]).toMatchObject({ label: 'Status', requested: 'Present' });
  });

  it('describes the effect of a request', () => {
    const labels = (a: Parameters<typeof adjustmentEffects>[0], s = shift) =>
      adjustmentEffects(a, s).map((e) => e.label);
    expect(labels(base)).toEqual(['Removes late mark', '+41 min worked']);
    expect(labels(base, null as never)).toEqual(['+41 min worked']);
    expect(labels({ ...base, currentCheckIn: null })).toEqual(['Missing check-in']);
    expect(
      labels({
        ...base,
        currentCheckOut: null,
        requestedCheckIn: null,
        requestedCheckOut: '22:35',
      }),
    ).toEqual(['Missing check-out']);
    expect(
      labels({
        ...base,
        currentCheckIn: '05:43',
        currentCheckOut: '14:33',
        requestedCheckIn: '06:05',
        requestedCheckOut: '14:30',
      }),
    ).toEqual(['−25 min worked']);
    expect(labels({ ...base, requestedStatus: 'Half Day' })).toEqual([
      'Removes late mark',
      'Half day',
    ]);
  });

  it('names a request', () => {
    expect(adjustmentRef({ id: 7 })).toBe('ADJ-0007');
  });

  it('opens the request form for ?employeeId=&date= and then drops the parameters', async () => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ employeeId: '3', date: '2026-11-19' }) },
          },
        },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const open = vi.spyOn(TestBed.inject(MatDialog), 'open');
    const fixture = TestBed.createComponent(AdjustmentsPageComponent);
    await settle(fixture);
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { employeeId: null, date: null }, replaceUrl: true }),
    );
    expect(open).toHaveBeenCalledTimes(1);
    expect((open.mock.calls[0][1]?.data as AdjustmentFormData).initial).toEqual({
      employeeId: 3,
      date: '2026-11-19',
    });
    expect(
      document.querySelector<HTMLInputElement>('app-adjustment-form-dialog #adj-date')?.value,
    ).toBe('2026-11-19');
    TestBed.inject(MatDialog).closeAll();
  });
});
