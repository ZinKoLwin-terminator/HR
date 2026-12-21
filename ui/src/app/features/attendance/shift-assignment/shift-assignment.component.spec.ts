import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { EmployeeFilter } from '../../../core/models/employee.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ShiftAssignmentDataService } from '../../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../../core/services/data/employee-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { ListQuery } from '../../../shared/utilities/list-query';
import { addDays, todayIso } from '../../../shared/utilities/date.util';
import { ShiftAssignmentComponent } from './shift-assignment.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
  await fixture.whenStable();
}

/** The component's protected members the tests drive (the UI path is covered by E2E). */
interface Internals {
  selected: { (): ReadonlySet<number>; set(v: ReadonlySet<number>): void };
  targetShiftId: { set(v: number | null): void };
  targetPatternId: { set(v: number | null): void };
  setKind(kind: 'shift' | 'rotation'): void;
  setAnchor(value: string | null): void;
  setEffectiveFrom(value: string | null): void;
  query: ListQuery<EmployeeFilter>;
  assign(): void;
}

const rows = (fixture: ComponentFixture<unknown>) =>
  fixture.debugElement
    .queryAll(By.css('tr.mat-mdc-row'))
    .map((r) => r.nativeElement as HTMLTableRowElement);

// Each test renders the whole screen (filters, table, menus): allow for a busy machine.
describe('ShiftAssignmentComponent', { timeout: 15_000 }, () => {
  let toast: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    toast = { success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        {
          provide: UiNotificationService,
          useValue: { ...toast, info: vi.fn() },
        },
      ],
    });
  });

  async function render() {
    const fixture = TestBed.createComponent(ShiftAssignmentComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    return { fixture, el, internals: fixture.componentInstance as unknown as Internals };
  }

  /** The value of a count beside the title. */
  const summaryValue = (el: HTMLElement, label: string) =>
    [...el.querySelectorAll('.summary__item')]
      .find((i) => i.querySelector('.summary__label')?.textContent?.trim() === label)
      ?.querySelector('.summary__value')
      ?.textContent?.trim();
  /** Chooses an option of the Filter drawer's Shift select, then closes the drawer. */
  async function chooseShift(fixture: ComponentFixture<unknown>, option: RegExp) {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button[aria-label="Toggle filters"]')!.click();
    await settle(fixture, 2);
    const field = [...document.querySelectorAll('app-filter-field')].find(
      (f) => f.querySelector('.label')?.textContent?.trim() === 'Shift',
    )!;
    field.querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
    await settle(fixture, 2);
    const options = [...document.querySelectorAll<HTMLElement>('mat-option')];
    const labels = options.map((o) => o.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    options.find((o) => option.test(o.textContent?.trim() ?? ''))!.click();
    await settle(fixture, 2);
    [...document.querySelectorAll<HTMLButtonElement>('.drawer__footer button')]
      .find((b) => b.textContent?.trim() === 'Done')!
      .click();
    // The drawer slides out before it is removed.
    await new Promise((resolve) => setTimeout(resolve, 250));
    await settle(fixture);
    return labels;
  }
  const assignButton = (el: HTMLElement) =>
    el.querySelector<HTMLButtonElement>('section.assign button.assign__go')!;

  it('assigning from today changes the shift at once and says "from today"', async () => {
    const { fixture, el, internals } = await render();
    const employees = TestBed.inject(EmployeeDataService);
    const before = await firstValueFrom(employees.getById(2));
    expect(before.shiftId).not.toBe(3);

    internals.selected.set(new Set([2]));
    internals.targetShiftId.set(3);
    await settle(fixture, 2);
    expect(assignButton(el).textContent).toContain('Assign to 1 employee');
    assignButton(el).click();
    await settle(fixture);

    expect((await firstValueFrom(employees.getById(2))).shiftId).toBe(3);
    expect(toast.success).toHaveBeenCalledWith('1 employee moves to Warehouse Evening from today');
    const row = rows(fixture).find((r) => r.textContent?.includes('EMP002'))!;
    expect(row.textContent).toContain('Updated');
    expect(row.textContent).toContain('Warehouse Evening');
    expect(row.querySelector('.since__next')).toBeNull();
  });

  it('a later start date keeps the current shift and shows "Moves to … on …"', async () => {
    const { fixture, el, internals } = await render();
    const employees = TestBed.inject(EmployeeDataService);
    const before = await firstValueFrom(employees.getById(2));
    const from = addDays(todayIso(), 9);
    const shown = TestBed.inject(AppSettingsService).formatDate(from);

    internals.selected.set(new Set([2]));
    internals.targetShiftId.set(3);
    internals.setEffectiveFrom(from);
    await settle(fixture, 2);
    assignButton(el).click();
    await settle(fixture);

    const after = await firstValueFrom(employees.getById(2));
    expect(after.shiftId).toBe(before.shiftId);
    expect(toast.success).toHaveBeenCalledWith(
      `1 employee moves to Warehouse Evening from ${shown}`,
    );
    const row = rows(fixture).find((r) => r.textContent?.includes('EMP002'))!;
    const next = row.querySelector('.since__next')!;
    expect(next.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      `Moves to Warehouse Evening on ${shown}`,
    );
    expect(row.textContent).toContain('Updated');
    // The bar closes and the date goes back to today for the next selection.
    expect(internals.selected().size).toBe(0);
    expect(el.querySelector('section.assign')).toBeNull();
  });

  it('adds the skipped count to the message', async () => {
    const { fixture, el, internals } = await render();
    const page = await firstValueFrom(
      TestBed.inject(EmployeeDataService).query({
        pageIndex: 0,
        pageSize: 500,
        filters: { employmentStatus: 'Active' },
      }),
    );
    const onTwo = page.items.find((e) => e.shiftId === 2)!;
    const notOnTwo = page.items.find((e) => e.shiftId !== 2)!;
    // The preview knows the shift of employees on pages already shown: show both first.
    internals.query.setFilter('shiftId', 2);
    await settle(fixture);
    internals.query.setFilter('shiftId', null);
    internals.query.setSearch(notOnTwo.employeeCode);
    await settle(fixture);
    internals.selected.set(new Set([onTwo.id, notOnTwo.id]));
    internals.targetShiftId.set(2);
    await settle(fixture, 2);
    // The preview counts only the employee who would change.
    expect(assignButton(el).textContent).toContain('Assign to 1 employee');
    // The server (mock) gets the whole selection and decides the skip itself.
    internals.assign();
    await settle(fixture);
    expect(toast.success).toHaveBeenCalledWith(
      '1 employee moves to Warehouse Morning from today · 1 skipped, already on it',
    );
  });

  it('the "No shift yet" filter lists employees without a shift; a shift replaces it', async () => {
    const employees = TestBed.inject(EmployeeDataService);
    await firstValueFrom(employees.update(5, { shiftId: null }));
    const { fixture, internals } = await render();
    const el = fixture.nativeElement as HTMLElement;

    expect(summaryValue(el, 'No shift yet')).toBe('1');
    expect(
      el.querySelector('.summary__item[data-tone="warning"] .summary__label')?.textContent,
    ).toContain('No shift yet');

    const labels = await chooseShift(fixture, /^No shift yet/);
    expect(labels[0]).toMatch(/^All \(\d+\)$/);
    expect(labels).toContain('No shift yet (1)');
    expect(internals.query.filters().withoutShift).toBe(true);
    expect(internals.query.filters().shiftId ?? null).toBeNull();
    expect(el.querySelector('app-filter-chips')?.textContent).toContain('No shift yet');
    expect(rows(fixture)).toHaveLength(1);
    expect(rows(fixture)[0].textContent).toContain('EMP005');
    expect(rows(fixture)[0].textContent).toContain('No shift assigned');
    // The row action offers "Assign" rather than "Change".
    expect(rows(fixture)[0].querySelector('button.change')?.textContent?.trim()).toBe('Assign');

    await chooseShift(fixture, /^Warehouse Morning/);
    expect(internals.query.filters().withoutShift ?? null).toBeNull();
    expect(internals.query.filters().shiftId).toBe(2);
    expect(rows(fixture).length).toBeGreaterThan(0);
    expect(rows(fixture).every((r) => r.textContent?.includes('Warehouse Morning'))).toBe(true);

    // "All" clears both.
    await chooseShift(fixture, /^All/);
    expect(internals.query.filters().withoutShift ?? null).toBeNull();
    expect(internals.query.filters().shiftId ?? null).toBeNull();
    expect(el.querySelector('app-filter-chips .chip')).toBeNull();
  });

  it('refuses more than 200 employees at a time with a hint', async () => {
    const { fixture, el, internals } = await render();
    internals.selected.set(new Set(Array.from({ length: 201 }, (_, i) => i + 1)));
    internals.targetShiftId.set(2);
    await settle(fixture, 2);
    expect(el.querySelector('.assign__hint')?.textContent?.trim()).toBe(
      'Select at most 200 employees at a time.',
    );
    expect(assignButton(el).disabled).toBe(true);

    internals.selected.set(new Set(Array.from({ length: 200 }, (_, i) => i + 1)));
    await settle(fixture, 2);
    expect(el.querySelector('.assign__hint')).toBeNull();
  });

  it('shows the server’s start date error under the field, not as a toast', async () => {
    const { fixture, el, internals } = await render();
    internals.selected.set(new Set([2]));
    internals.targetShiftId.set(3);
    internals.setEffectiveFrom(addDays(todayIso(), -1));
    await settle(fixture, 2);
    assignButton(el).click();
    await settle(fixture);

    const error = el.querySelector('#shift-starts-on-error');
    expect(error?.textContent?.trim()).toBe('The start date cannot be before today.');
    expect(error?.getAttribute('role')).toBe('alert');
    const input = el.querySelector<HTMLInputElement>('#shift-starts-on')!;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('shift-starts-on-error');
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    // The selection stays so the user can correct the date.
    expect(internals.selected().size).toBe(1);

    // A new date clears the message.
    internals.setEffectiveFrom(todayIso());
    await settle(fixture, 2);
    expect(el.querySelector('#shift-starts-on-error')).toBeNull();
    expect(input.getAttribute('aria-invalid')).not.toBe('true');
  });

  it('checks the start date before submitting', async () => {
    const { fixture, el, internals } = await render();
    internals.selected.set(new Set([2]));
    internals.targetShiftId.set(3);
    await settle(fixture, 2);
    const input = el.querySelector<HTMLInputElement>('#shift-starts-on')!;
    const message = () => el.querySelector('#shift-starts-on-error')?.textContent?.trim();
    expect(message()).toBeUndefined();

    internals.setEffectiveFrom(addDays(todayIso(), 366));
    await settle(fixture, 2);
    expect(message()).toBe('The start date cannot be more than a year ahead.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('#shift-starts-on-error')?.getAttribute('role')).toBe('alert');

    internals.setEffectiveFrom(addDays(todayIso(), -1));
    await settle(fixture, 2);
    expect(message()).toBe('The start date cannot be before today.');

    // An empty or half-typed date is reported once the field has been left.
    internals.setEffectiveFrom(null);
    await settle(fixture, 2);
    expect(message()).toBeUndefined();
    input.dispatchEvent(new Event('blur'));
    await settle(fixture, 2);
    expect(message()).toBe('Enter the date the shift starts.');
    expect(assignButton(el).disabled).toBe(true);

    internals.setEffectiveFrom(addDays(todayIso(), 30));
    await settle(fixture, 2);
    expect(message()).toBeUndefined();
    expect(input.getAttribute('aria-invalid')).not.toBe('true');
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says a scheduled move was cancelled, not that the employee moves', async () => {
    const employees = TestBed.inject(EmployeeDataService);
    const current = (await firstValueFrom(employees.getById(2))).shiftId!;
    const elsewhere = current === 3 ? 2 : 3;
    const from = addDays(todayIso(), 5);
    await firstValueFrom(
      TestBed.inject(ShiftAssignmentDataService).assign({
        employeeIds: [2],
        shiftId: elsewhere,
        effectiveFrom: from,
      }),
    );
    const { fixture, el, internals } = await render();
    internals.selected.set(new Set([2]));
    internals.targetShiftId.set(current);
    await settle(fixture, 2);
    // From today nothing would change (the move stays); from its own date the move is cancelled.
    expect(assignButton(el).disabled).toBe(true);
    internals.setEffectiveFrom(from);
    await settle(fixture, 2);
    internals.assign();
    await settle(fixture);
    expect(toast.success).toHaveBeenCalledWith('1 scheduled move cancelled');
    expect((await firstValueFrom(employees.getById(2))).shiftId).toBe(current);
  });

  /** EMP002 with two moves waiting: to the shift they are not on, then back. */
  async function twoMoves() {
    const employees = TestBed.inject(EmployeeDataService);
    const api = TestBed.inject(ShiftAssignmentDataService);
    const current = (await firstValueFrom(employees.getById(2))).shiftId!;
    const elsewhere = current === 3 ? 2 : 3;
    const dates = [addDays(todayIso(), 5), addDays(todayIso(), 12)];
    await firstValueFrom(
      api.assign({ employeeIds: [2], shiftId: elsewhere, effectiveFrom: dates[0] }),
    );
    await firstValueFrom(
      api.assign({ employeeIds: [2], shiftId: current, effectiveFrom: dates[1] }),
    );
    return { dates, current, elsewhere };
  }
  const movesOf = (fixture: ComponentFixture<unknown>) =>
    [
      ...rows(fixture)
        .find((r) => r.textContent?.includes('EMP002'))!
        .querySelectorAll<HTMLElement>('.moves__item'),
    ].map((item) => ({
      text: item.querySelector('.since__next')!.textContent!.replace(/\s+/g, ' ').trim(),
      button: item.querySelector<HTMLButtonElement>('button'),
    }));

  it('lists every scheduled move and cancels one of them after a confirmation', async () => {
    const { dates } = await twoMoves();
    const shown = dates.map((d) => TestBed.inject(AppSettingsService).formatDate(d));
    const { fixture } = await render();
    const moves = movesOf(fixture);
    expect(moves.map((m) => m.text)).toEqual([
      expect.stringMatching(new RegExp(`^Moves to .+ on ${shown[0]}$`)),
      expect.stringMatching(new RegExp(`^Moves to .+ on ${shown[1]}$`)),
    ]);
    // The button names the employee, the shift and the date.
    expect(moves[0].button!.getAttribute('aria-label')).toMatch(
      new RegExp(`^Cancel the move of .+ to .+ on ${shown[0]}$`),
    );

    const dialogButton = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('mat-dialog-container button')].find(
        (b) => b.textContent?.trim() === name,
      )!;
    moves[0].button!.click();
    await settle(fixture, 2);
    dialogButton('Keep move').click();
    await settle(fixture);
    expect(movesOf(fixture)).toHaveLength(2);

    movesOf(fixture)[0].button!.click();
    await settle(fixture, 2);
    dialogButton('Cancel move').click();
    await settle(fixture);
    expect(toast.success).toHaveBeenCalledWith('1 scheduled move cancelled');
    expect(movesOf(fixture).map((m) => m.text)).toEqual([moves[1].text]);
  });

  it('says that a later move stays when a new shift is assigned before it', async () => {
    const { dates } = await twoMoves();
    const { fixture, el, internals } = await render();
    const summary = () => el.querySelector('.assign__summary')?.textContent;
    internals.selected.set(new Set([2]));
    internals.targetShiftId.set(4);
    internals.setEffectiveFrom(addDays(dates[0], 2));
    await settle(fixture, 2);
    expect(summary()).toContain('1 has a later move that stays');
    internals.setEffectiveFrom(addDays(dates[1], 2));
    await settle(fixture, 2);
    expect(summary()).not.toContain('later move');
  });

  it('shows the scheduled moves without cancel buttons to a user who cannot edit employees', async () => {
    await twoMoves();
    const permissions = TestBed.inject(PermissionService);
    vi.spyOn(permissions, 'can').mockReturnValue(false);
    const { fixture } = await render();
    const moves = movesOf(fixture);
    expect(moves).toHaveLength(2);
    expect(moves.every((m) => m.button === null)).toBe(true);
  });

  it('other assignment errors are shown as a toast', async () => {
    const { fixture, internals } = await render();
    const employees = TestBed.inject(EmployeeDataService);
    const left = (
      await firstValueFrom(employees.query({ pageIndex: 0, pageSize: 500, filters: {} }))
    ).items.find((e) => e.employmentStatus === 'Resigned')!;
    internals.selected.set(new Set([left.id]));
    internals.targetShiftId.set(2);
    await settle(fixture, 2);
    internals.assign();
    await settle(fixture);
    expect(toast.error).toHaveBeenCalledTimes(1);
    const [error] = toast.error.mock.calls[0] as [{ fieldErrors?: Record<string, string> }];
    expect(error.fieldErrors?.['employeeIds']).toBe(`${left.employeeCode} has left.`);
  });

  it('assigns a rotation (the cycle starts on the start date by default) and lists it', async () => {
    const { fixture, el, internals } = await render();
    internals.selected.set(new Set([2, 3]));
    internals.setKind('rotation');
    internals.targetPatternId.set(2);
    await settle(fixture, 2);
    expect(el.querySelector('section.assign')?.textContent).toContain('SUP 4d · Off 2d');
    expect(assignButton(el).textContent).toContain('Assign to 2 employees');
    assignButton(el).click();
    await settle(fixture);

    expect(toast.success).toHaveBeenCalledWith(
      '2 employees move to rotation 4ON2OFF · Four on, two off from today',
    );
    const row = rows(fixture).find((r) => r.textContent?.includes('EMP002'))!;
    expect(row.querySelector('.shift-pill--rotation')?.textContent).toContain('4ON2OFF');
    expect(row.textContent).toContain('Rotation, cycle from');
    const employee = await firstValueFrom(TestBed.inject(EmployeeDataService).getById(2));
    // D3: the employee's shift is the pattern's first working shift (Support Rotational).
    expect(employee.shiftId).toBe(4);

    // The same rotation again is skipped: the preview says so before saving.
    internals.selected.set(new Set([2]));
    internals.setKind('rotation');
    internals.targetPatternId.set(2);
    await settle(fixture, 2);
    expect(assignButton(el).disabled).toBe(true);
    expect(el.querySelector('.assign__summary')?.textContent).toContain('1 skipped');
  });

  it('refuses a cycle start after the start date before calling the server', async () => {
    const { fixture, el, internals } = await render();
    const assign = vi.spyOn(TestBed.inject(ShiftAssignmentDataService), 'assign');
    internals.selected.set(new Set([2]));
    internals.setKind('rotation');
    internals.targetPatternId.set(1);
    internals.setAnchor(addDays(todayIso(), 2));
    await settle(fixture, 2);
    expect(el.querySelector('#rotation-cycle-start-error')?.textContent).toContain(
      'The cycle start cannot be after the start date.',
    );
    expect(assignButton(el).disabled).toBe(true);
    internals.assign();
    expect(assign).not.toHaveBeenCalled();

    internals.setAnchor(addDays(todayIso(), -3));
    await settle(fixture, 2);
    expect(el.querySelector('#rotation-cycle-start-error')).toBeNull();
    expect(assignButton(el).disabled).toBe(false);
  });

  it('prefills the cycle start that keeps the current cycle when the pattern is the same', async () => {
    const anchor = addDays(todayIso(), -3);
    await firstValueFrom(
      TestBed.inject(ShiftAssignmentDataService).assign({
        employeeIds: [2],
        shiftId: null,
        rotationPatternId: 2,
        rotationAnchorDate: anchor,
        effectiveFrom: todayIso(),
      }),
    );
    const { fixture, el, internals } = await render();

    // The same pattern from a later date: the field shows the employee's cycle start, so
    // nothing would change (skipped) rather than the cycle restarting.
    internals.selected.set(new Set([2]));
    internals.setEffectiveFrom(addDays(todayIso(), 10));
    internals.setKind('rotation');
    internals.targetPatternId.set(2);
    await settle(fixture, 2);
    const input = el.querySelector<HTMLInputElement>('#rotation-cycle-start')!;
    expect(input.value).not.toBe('');
    expect(el.querySelector('#rotation-cycle-start-hint')?.textContent).toContain(
      'Keeps the current cycle',
    );
    expect(el.querySelector('.assign__summary')?.textContent).toContain('1 skipped');
    expect(assignButton(el).disabled).toBe(true);

    // Another pattern: no suggestion, the start date is day 1 again.
    internals.targetPatternId.set(1);
    await settle(fixture, 2);
    expect(input.value).toBe('');
    expect(el.querySelector('#rotation-cycle-start-hint')?.textContent).toContain(
      'Empty: the start date is day 1',
    );
    expect(assignButton(el).disabled).toBe(false);
  });
});
