import { WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AuthService } from '../../../core/services/auth.service';
import { CurrentUser, CurrentUserService } from '../../../core/services/current-user.service';
import { AttendanceAdjustmentDataService } from '../../../core/services/data/attendance-data.services';
import { AttendanceAdjustmentMockService } from '../../../mock-services/attendance/attendance-workflow-mock.services';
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

async function renderPage(setup?: () => void) {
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
  setup?.();
  const fixture = TestBed.createComponent(AdjustmentsPageComponent);
  await settle(fixture);
  const el = fixture.nativeElement as HTMLElement;
  // "Waiting" beside the title: the pending entries.
  const pendingCount = () =>
    Number(
      [...el.querySelectorAll('.summary__item')]
        .find((i) => i.querySelector('.summary__label')?.textContent?.trim() === 'Waiting')
        ?.querySelector('.summary__value')
        ?.textContent?.trim(),
    );
  return { fixture, el, pendingCount };
}

const button = (root: ParentNode, text: string) =>
  Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;

describe('AdjustmentsPageComponent', () => {
  afterEach(() => TestBed.inject(MatSnackBar).dismiss());

  it('opens on Pending with inline approve / reject', async () => {
    const { el, pendingCount } = await renderPage();
    expect(el.querySelector('app-filter-chips')?.textContent).toContain('Pending');
    const shown = Math.min(pendingCount(), 10); // first page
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

  describe('approving and rejecting many', () => {
    const tick = (root: ParentNode, selector: string) =>
      root.querySelector<HTMLInputElement>(`${selector} input[type="checkbox"]`)!.click();
    const prompt = () => document.querySelector('app-prompt-dialog') as HTMLElement;
    const toastText = () => document.querySelector('.mat-mdc-snack-bar-label')?.textContent ?? '';

    it('approves every decidable request on the page, one after another', async () => {
      const { fixture, el, pendingCount } = await renderPage();
      const decide = vi.spyOn(TestBed.inject(AttendanceAdjustmentDataService), 'decide');
      const before = pendingCount();
      const decidable = el.querySelectorAll('tr.adj-row td.check mat-checkbox').length;
      expect(decidable).toBeGreaterThan(1);
      expect(el.querySelector('.selection')).toBeNull();

      tick(el, 'thead th.check');
      await settle(fixture, 2);
      expect(el.querySelector('.selection__count')?.textContent).toContain(`${decidable} selected`);
      button(el, 'Approve selected').click();
      await settle(fixture, 2);
      expect(prompt().textContent).toContain(`Approve ${decidable} requests?`);
      button(prompt(), 'Approve').click();
      await settle(fixture, 6);

      expect(decide).toHaveBeenCalledTimes(decidable);
      expect(decide.mock.calls.every(([, decision]) => decision === 'Approved')).toBe(true);
      expect(toastText()).toContain(`Approved ${decidable} requests.`);
      expect(pendingCount()).toBe(before - decidable);
      expect(el.querySelector('.selection')).toBeNull();
    });

    it('needs remarks to reject the selected requests', async () => {
      const { fixture, el } = await renderPage();
      const decide = vi.spyOn(TestBed.inject(AttendanceAdjustmentDataService), 'decide');
      tick(el, 'tr.adj-row td.check');
      await settle(fixture, 2);
      button(el, 'Reject selected').click();
      await settle(fixture, 2);
      button(prompt(), 'Reject').click();
      await settle(fixture, 2);
      expect(prompt().textContent).toContain('Remarks is required.');
      expect(decide).not.toHaveBeenCalled();

      const box = prompt().querySelector('textarea')!;
      box.value = 'No evidence';
      box.dispatchEvent(new Event('input'));
      button(prompt(), 'Reject').click();
      await settle(fixture, 6);
      expect(decide).toHaveBeenCalledWith(expect.any(Number), 'Rejected', 'No evidence');
      expect(toastText()).toContain('Rejected 1 request.');
    });

    it('reports the failures in one notification', async () => {
      const { fixture, el } = await renderPage();
      const service = TestBed.inject(AttendanceAdjustmentDataService);
      const real = service.decide.bind(service);
      let calls = 0;
      vi.spyOn(service, 'decide').mockImplementation((id, decision, remarks) =>
        ++calls === 1
          ? throwError(() => ({ code: 'Conflict', message: 'This request was already approved.' }))
          : real(id, decision, remarks),
      );
      const boxes = el.querySelectorAll<HTMLInputElement>(
        'tr.adj-row td.check input[type="checkbox"]',
      );
      boxes[0].click();
      boxes[1].click();
      await settle(fixture, 2);
      button(el, 'Approve selected').click();
      await settle(fixture, 2);
      button(prompt(), 'Approve').click();
      await settle(fixture, 6);
      expect(toastText()).toContain('Approved 1, 1 failed: This request was already approved.');
    });

    it("does not offer the user's own requests for selection", async () => {
      let own = 0;
      const { el } = await renderPage(() => {
        own = TestBed.inject(AttendanceAdjustmentMockService)
          .records()
          .find((a) => a.status === 'Pending')!.employeeId;
        const auth = TestBed.inject(AuthService) as unknown as {
          state: WritableSignal<CurrentUser | null>;
        };
        auth.state.set({ ...TestBed.inject(CurrentUserService).current(), employeeId: own });
      });
      const ownRows = Array.from(el.querySelectorAll('tr.adj-row')).filter((r) =>
        TestBed.inject(AttendanceAdjustmentMockService)
          .records()
          .some(
            (a) =>
              a.employeeId === own && r.getAttribute('aria-label')?.startsWith(adjustmentRef(a)),
          ),
      );
      expect(ownRows.length).toBeGreaterThan(0);
      for (const row of ownRows) {
        expect(row.querySelector('td.check mat-checkbox')).toBeNull();
        expect(row.querySelector('.decide__approve')).toBeNull();
      }
      expect(el.querySelectorAll('tr.adj-row td.check mat-checkbox').length).toBe(
        el.querySelectorAll('tr.adj-row').length - ownRows.length,
      );
    });

    it('does not offer a request in its undo window for selection', async () => {
      const { fixture, el } = await renderPage();
      const boxes = () => el.querySelectorAll('tr.adj-row td.check mat-checkbox').length;
      const before = boxes();
      const first = el.querySelector('tr.adj-row')!;
      const label = first.getAttribute('aria-label');
      first.querySelector<HTMLButtonElement>('.decide__approve')!.click();
      await settle(fixture, 2);
      // Held as approved: it leaves the Pending tab and no checkbox remains for it.
      expect(boxes()).toBe(before - 1);
      expect(
        Array.from(el.querySelectorAll('tr.adj-row')).some(
          (r) => r.getAttribute('aria-label') === label,
        ),
      ).toBe(false);
      tick(el, 'thead th.check');
      await settle(fixture, 2);
      expect(el.querySelector('.selection__count')?.textContent).toContain(
        `${before - 1} selected`,
      );
      // On All (the Status filter) it is still listed, as approved, without a checkbox or decide
      // buttons.
      const page = fixture.componentInstance as unknown as {
        setTab(tab: string): void;
        pageSize: { set(size: number): void };
      };
      page.setTab('All');
      page.pageSize.set(100); // every request on one page
      await settle(fixture, 2);
      const held = Array.from(el.querySelectorAll('tr.adj-row')).find(
        (r) => r.getAttribute('aria-label') === label,
      )!;
      expect(held).toBeTruthy();
      expect(held.querySelector('td.check mat-checkbox')).toBeNull();
      expect(held.querySelector('.decide__approve')).toBeNull();
      document.querySelector<HTMLButtonElement>('.mat-mdc-snack-bar-action')!.click();
      await settle(fixture, 4);
    });

    it('opens the bulk adjustment dialog for HR', async () => {
      const { fixture, el } = await renderPage();
      button(el, 'Bulk adjustment').click();
      await settle(fixture, 2);
      const dialog = document.querySelector('app-adjustment-bulk-dialog') as HTMLElement;
      expect(dialog.querySelectorAll('.pick-list mat-checkbox').length).toBeGreaterThan(0);
      TestBed.inject(MatDialog).closeAll();
    });
  });

  it('asks for the required fields in a new request', async () => {
    const { fixture, el } = await renderPage();
    button(el, 'Add adjustment').click();
    await settle(fixture, 2);
    const dialog = document.querySelector('app-adjustment-form-dialog') as HTMLElement;
    // Today, before the record is known: the check-out may be left to the punch.
    expect(dialog.textContent).toContain('Enter the check-in time to see the effect');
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
    // A day without a record: only the new record (and a status), no missing punches.
    const empty = {
      currentCheckIn: null,
      currentCheckOut: null,
      requestedCheckIn: '09:00',
      requestedCheckOut: '18:00',
      requestedStatus: null,
    };
    expect(adjustmentEffects(empty, shift, true).map((e) => e.label)).toEqual([
      'Creates the attendance record',
    ]);
    expect(
      adjustmentEffects({ ...empty, requestedStatus: 'Half Day' }, shift, true).map((e) => e.label),
    ).toEqual(['Creates the attendance record', 'Half day']);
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
    // The field shows the date day first (dd/MM/yyyy); its value stays 2026-11-19.
    expect(
      document.querySelector<HTMLInputElement>('app-adjustment-form-dialog #adj-date')?.value,
    ).toBe('19/11/2026');
    TestBed.inject(MatDialog).closeAll();
  });
});
