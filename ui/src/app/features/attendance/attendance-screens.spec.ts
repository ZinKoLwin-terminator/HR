import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { firstValueFrom, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AttendanceRecordDataService } from '../../core/services/data/attendance-data.services';
import { EmployeeDataService } from '../../core/services/data/employee-data.service';
import { provideMockDataServices } from '../../mock-services/provide-mock-data-services';
import { addDays, todayIso } from '../../shared/utilities/date.util';
import { AdjustmentsPageComponent } from './adjustments/adjustments-page.component';
import {
  AttendanceExceptionsPageComponent,
  AttendanceRecordsPageComponent,
} from './attendance-list/attendance-pages.component';
import { AttendanceOverviewComponent } from './attendance-overview/attendance-overview.component';
import { CheckInComponent } from './check-in/check-in.component';
import { OvertimePageComponent } from './overtime/overtime-page.component';
import { ShiftAssignmentComponent } from './shift-assignment/shift-assignment.component';
import { ShiftsPageComponent } from './shifts/shifts-page.component';
import { WorkSchedulesComponent } from './work-schedules/work-schedules.component';

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
  await fixture.whenStable();
}

async function render<T>(component: Type<T>, rounds?: number) {
  const fixture = TestBed.createComponent(component);
  await settle(fixture, rounds);
  return { fixture, el: fixture.nativeElement as HTMLElement, instance: fixture.componentInstance };
}

const rows = (fixture: ComponentFixture<unknown>) =>
  fixture.debugElement.queryAll(By.css('tr.mat-mdc-row'));

describe('attendance screens', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        // Overlays (the calendar) close at once instead of after an animation.
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  it('renders the dashboard for today, with a 14-day chart that opens a working day', async () => {
    const { fixture, el } = await render(AttendanceOverviewComponent, 14);
    expect(el.querySelector('h1')?.textContent).toContain('Attendance dashboard');
    expect(el.querySelectorAll('.kpi')).toHaveLength(6);
    expect(el.textContent).toContain('By department');
    expect(el.textContent).toContain('Last 14 days');
    expect(el.textContent).toContain('Late arrivals');
    const columns = fixture.debugElement.queryAll(By.css('.trend__col'));
    expect(columns).toHaveLength(14);
    // Open the busiest earlier day: its people lists fill in.
    const busiest = columns
      .slice(0, -1)
      .reduce((a, b) =>
        b.queryAll(By.css('.trend__seg')).length > a.queryAll(By.css('.trend__seg')).length ? b : a,
      );
    (busiest.nativeElement as HTMLButtonElement).click();
    await settle(fixture);
    const selected = fixture.debugElement.queryAll(By.css('.trend__col')).at(-1);
    expect(selected?.attributes['aria-pressed']).toBe('true');
    expect(fixture.debugElement.queryAll(By.css('.person')).length).toBeGreaterThan(0);
    expect(fixture.debugElement.queryAll(By.css('.dept')).length).toBeGreaterThan(0);
  }, 30_000);

  describe('attendance records and late & early', () => {
    const recordRows = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('tr.row'));
    const chip = (el: HTMLElement, group: string, text: string) =>
      Array.from(
        el.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`),
      ).find((b) => b.textContent?.trim().startsWith(text))!;
    const periodSelect = (el: HTMLElement) =>
      el.querySelector<HTMLElement>('mat-select[aria-label="Period"]')!;
    async function choosePeriod(
      fixture: ComponentFixture<unknown>,
      el: HTMLElement,
      label: string,
    ) {
      periodSelect(el).querySelector<HTMLElement>('.mat-mdc-select-trigger')!.click();
      await settle(fixture, 3);
      [...document.querySelectorAll<HTMLElement>('mat-option')]
        .find((o) => o.textContent?.trim() === label)!
        .click();
      await settle(fixture);
    }
    const dateInput = (el: HTMLElement, end: 'from' | 'to') =>
      el.querySelector<HTMLInputElement>(`app-date-range-field input[aria-label="Date ${end}"]`)!;
    const typed = (iso: string) => iso.split('-').reverse().join('/');
    const lastFilters = (query: ReturnType<typeof vi.spyOn>) =>
      (query.mock.lastCall![0] as { filters: { dateFrom: string; dateTo: string } }).filters;
    /** Records open on today, which may be a day off: widen to the last 14 days first. */
    async function renderRecords() {
      const rendered = await render(AttendanceRecordsPageComponent);
      await choosePeriod(rendered.fixture, rendered.el, 'Last 14 days');
      return rendered;
    }

    it('opens the records on today, offers presets and a custom range on the calendar', async () => {
      const { fixture, el } = await render(AttendanceRecordsPageComponent);
      const query = vi.spyOn(TestBed.inject(AttendanceRecordDataService), 'query');
      expect(periodSelect(el).textContent).toContain('Today');
      expect(el.querySelector('app-date-range-field')).toBeNull();

      await choosePeriod(fixture, el, 'Last 7 days');
      expect(lastFilters(query)).toMatchObject({
        dateFrom: addDays(todayIso(), -6),
        dateTo: todayIso(),
      });

      // Custom range: the calendar opens on the dates shown so far.
      await choosePeriod(fixture, el, 'Custom range');
      expect(document.querySelector('mat-calendar')).not.toBeNull();
      expect(dateInput(el, 'from').value).toBe(typed(addDays(todayIso(), -6)));
      expect(dateInput(el, 'to').value).toBe(typed(todayIso()));
      // Closing the calendar keeps the dates it opened on.
      document.querySelector<HTMLElement>('.mat-datepicker-close-button')!.click();
      await settle(fixture);
      expect(document.querySelector('mat-calendar')).toBeNull();

      // A typed start date applies at once while the calendar is closed.
      const from = dateInput(el, 'from');
      from.value = typed(addDays(todayIso(), -20));
      from.dispatchEvent(new Event('input'));
      from.dispatchEvent(new Event('change'));
      await settle(fixture);
      expect(lastFilters(query)).toMatchObject({
        dateFrom: addDays(todayIso(), -20),
        dateTo: todayIso(),
      });

      // Clear goes back to today and hides the calendar field.
      el.querySelector<HTMLButtonElement>('button.filters__clear')!.click();
      await settle(fixture);
      expect(periodSelect(el).textContent).toContain('Today');
      expect(el.querySelector('app-date-range-field')).toBeNull();
      expect(lastFilters(query)).toMatchObject({ dateFrom: todayIso(), dateTo: todayIso() });
    }, 20_000);

    it('lists records 10 per page with status chips counted by the summary', async () => {
      const { fixture, el } = await renderRecords();
      expect(el.querySelector('h1')?.textContent).toContain('Attendance records');
      expect(recordRows(el)).toHaveLength(10);
      expect(el.querySelector('.pager__range')?.textContent).toMatch(/Showing 1–10 of \d+/);
      const total = Number(/of (\d+)/.exec(el.querySelector('.pager__range')!.textContent!)![1]);
      expect(el.querySelector('.filters__count')?.textContent).toContain(`${total} records`);
      // Days off are hidden by default: no Weekend / Holiday chip or row.
      expect(chip(el, 'Status', 'All').textContent).toContain(String(total));
      expect(chip(el, 'Status', 'All').getAttribute('aria-pressed')).toBe('true');
      expect(chip(el, 'Status', 'Weekend')).toBeUndefined();
      expect(chip(el, 'Status', 'Holiday')).toBeUndefined();
      const counted = Array.from(
        el.querySelectorAll('[role="group"][aria-label="Status"] button .chip__count'),
      ).map((c) => Number(c.textContent));
      expect(counted.length).toBeGreaterThan(2);
      // "All" equals the sum of the status chips.
      expect(counted.slice(1).reduce((a, b) => a + b, 0)).toBe(counted[0]);

      chip(el, 'Status', 'Late').click();
      await settle(fixture);
      expect(chip(el, 'Status', 'Late').getAttribute('aria-pressed')).toBe('true');
      const late = recordRows(el);
      expect(late.length).toBeGreaterThan(0);
      expect(late.every((r) => r.querySelector('.pill')?.textContent?.includes('Late'))).toBe(true);
      expect(late.every((r) => r.querySelector('.io--late'))).toBe(true);

      // Page 2 of the unfiltered list.
      chip(el, 'Status', 'All').click();
      await settle(fixture);
      el.querySelector<HTMLButtonElement>('button[aria-label="Page 2"]')!.click();
      await settle(fixture);
      expect(el.querySelector('.pager__range')?.textContent).toContain('Showing 11–20');
      expect(el.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
    }, 20_000);

    it('shows only "All" with the list total when the summary fails', async () => {
      vi.spyOn(TestBed.inject(AttendanceRecordDataService), 'summarize').mockReturnValue(
        throwError(() => ({ code: 'NotFound', message: 'No summary' })),
      );
      const { el } = await renderRecords();
      const total = Number(/of (\d+)/.exec(el.querySelector('.pager__range')!.textContent!)![1]);
      expect(total).toBeGreaterThan(0);
      const labels = Array.from(
        el.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Status"] button'),
      ).map((b) => b.textContent!.replace(/\s+/g, ' ').trim());
      expect(labels).toEqual([`All ${total}`]);
      expect(el.querySelector('.filters__count')?.textContent).toContain(`${total} records`);
    }, 20_000);

    it('shows the late and early cards with dashes when the summary fails', async () => {
      vi.spyOn(TestBed.inject(AttendanceRecordDataService), 'summarize').mockReturnValue(
        throwError(() => ({ code: 'NotFound', message: 'No summary' })),
      );
      const { el } = await render(AttendanceExceptionsPageComponent);
      const counts = Array.from(el.querySelectorAll('.card__count')).map((c) => c.textContent);
      expect(counts).toEqual(['—', '—']);
      expect(el.querySelector('.card__people')).toBeNull();
      expect(el.querySelector('.filters__count')?.textContent).toMatch(/\d+ late arrival/);
    }, 20_000);

    it('opens the record dialog from a row by keyboard', async () => {
      const { fixture, el } = await renderRecords();
      const row = recordRows(el)[0];
      expect(row.getAttribute('tabindex')).toBe('0');
      expect(row.getAttribute('aria-label')).toMatch(/^Open attendance of .+ on /);
      row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle(fixture, 3);
      const dialog = document.querySelector('app-attendance-record-dialog');
      expect(dialog?.textContent).toContain('Check-in');
      expect(dialog?.textContent).toContain('Grace period');
      TestBed.inject(MatDialog).closeAll();
    }, 20_000);

    it('switches between late arrivals and early departures with the cards and delay chips', async () => {
      const { fixture, el } = await render(AttendanceExceptionsPageComponent);
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
      expect(el.querySelector('h1')?.textContent).toContain('Late arrivals & early departures');
      const tabs = Array.from(el.querySelectorAll<HTMLElement>('[role="tab"]'));
      expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false']);
      expect(tabs[0].textContent).toMatch(/Late arrivals.*\d+.*people/s);
      const lateCount = Number(tabs[0].querySelector('.card__count')!.textContent);
      expect(el.querySelector('.filters__count')?.textContent).toContain(
        `${lateCount} late arrival`,
      );
      expect(el.querySelector('[role="tabpanel"]')?.getAttribute('aria-labelledby')).toBe(
        'attendance-tab-late',
      );
      expect(el.textContent).toContain('Late by');
      const delays = recordRows(el).map((r) => r.querySelector('.delay--late')!.textContent!);
      expect(delays.length).toBe(Math.min(lateCount, 50));

      // 1 hour+ keeps only delays of an hour or more ("1h 05m").
      chip(el, 'Minimum delay', '1 hour+').click();
      await settle(fixture);
      expect(chip(el, 'Minimum delay', '1 hour+').getAttribute('aria-pressed')).toBe('true');
      expect(chip(el, 'Minimum delay', 'Any').getAttribute('aria-pressed')).toBe('false');
      expect(
        recordRows(el).every((r) => /^\d+h \d{2}m$/.test(r.querySelector('.delay')!.textContent!)),
      ).toBe(true);

      tabs[1].click();
      expect(navigate).toHaveBeenCalledWith(
        [],
        expect.objectContaining({ queryParams: { view: 'early' } }),
      );
      fixture.componentRef.setInput('view', 'early');
      await settle(fixture);
      expect(el.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain(
        'Early departures',
      );
      expect(el.textContent).toContain('Early by');
      expect(el.textContent).toContain('shift ends');
      expect(el.querySelector('.delay--early')).toBeTruthy();
    }, 20_000);
  });

  it('renders the check-in screen with the shift and recent attendance', async () => {
    const { fixture, el } = await render(CheckInComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Check in / out');
    expect(el.querySelector('.clock__hm')?.textContent).toMatch(/^\d{2}:\d{2}$/);
    expect(el.querySelector('.clock__sec')?.textContent).toMatch(/^\d{2}$/);
    expect(el.textContent).toContain('General Shift');
    expect(fixture.debugElement.queryAll(By.css('.recent tbody tr'))).toHaveLength(8);
    // One action button whose label follows the day: Check in → Check out → Done for today.
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('button.big'));
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toMatch(/Check in|Check out|Done for today|On leave today/);
  });

  it('lists shifts with working days and assigned employee counts', async () => {
    const { fixture, el } = await render(ShiftsPageComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Shift management');
    const shiftRows = fixture.debugElement.queryAll(By.css('tr.shift-row'));
    expect(shiftRows).toHaveLength(5);
    const general = shiftRows.find((r) =>
      (r.nativeElement.textContent as string).includes('General Shift'),
    )!;
    expect(general.nativeElement.textContent).toContain('09:00 – 18:00');
    expect(general.nativeElement.textContent).toContain('Mon–Fri');
  });

  it('assigns a shift to the selected employees', async () => {
    const { fixture, instance } = await render(ShiftAssignmentComponent);
    expect(rows(fixture)).toHaveLength(10);
    expect(fixture.debugElement.queryAll(By.css('mat-checkbox')).length).toBe(11); // header + 10 rows

    // Select via the UI.
    const headerCheckbox = fixture.debugElement.query(By.css('th mat-checkbox input'))
      .nativeElement as HTMLInputElement;
    headerCheckbox.click();
    await settle(fixture, 3);
    const internals = instance as unknown as {
      selected: { (): ReadonlySet<number>; set(v: ReadonlySet<number>): void };
      targetShiftId: { set(v: number | null): void };
      assign(): void;
    };
    expect(internals.selected().size).toBe(10);

    internals.selected.set(new Set([2, 3]));
    internals.targetShiftId.set(2);
    internals.assign();
    await settle(fixture);

    const employees = TestBed.inject(EmployeeDataService);
    expect((await firstValueFrom(employees.getById(2))).shiftId).toBe(2);
    expect((await firstValueFrom(employees.getById(3))).shiftId).toBe(2);
    expect(internals.selected().size).toBe(0);
  });

  it('shows the weekly schedule grid, groups it and moves between weeks', async () => {
    const { fixture, el, instance } = await render(WorkSchedulesComponent);
    expect(el.querySelector('h1')?.textContent).toContain('Work schedules');
    const people = () => el.querySelectorAll('table.schedule tr.person-row');
    expect(people()).toHaveLength(58);
    expect(el.querySelectorAll('table.schedule thead th')).toHaveLength(8);
    expect(el.querySelectorAll('table.schedule tr.group-row').length).toBeGreaterThan(1);
    expect(el.querySelector('.cell[data-kind="Shift"]')).not.toBeNull();
    expect(el.querySelector('.working-row')?.textContent).toContain('Working');
    expect(el.querySelector('.stats')?.textContent).toContain('Shifts this week');

    const internals = instance as unknown as {
      groupBy: { set(v: string): void };
      search: { set(v: string): void };
      shiftWeek(n: number): void;
    };
    internals.groupBy.set('none');
    await settle(fixture, 2);
    expect(el.querySelectorAll('table.schedule tr.group-row')).toHaveLength(0);
    expect(people()).toHaveLength(58);

    const firstName = el.querySelector('.who__name')!.textContent!.trim();
    internals.search.set(firstName);
    await settle(fixture, 2);
    expect(people().length).toBeGreaterThanOrEqual(1);
    expect(people().length).toBeLessThan(58);

    const before = el.querySelector('.week-label')?.textContent;
    internals.shiftWeek(1);
    await settle(fixture, 4);
    expect(el.querySelector('.week-label')?.textContent).not.toBe(before);
  });

  it('lists overtime and adjustment requests with approval actions', async () => {
    const overtime = await render(OvertimePageComponent);
    expect(overtime.el.querySelector('h1')?.textContent).toContain('Overtime');
    expect(overtime.el.querySelectorAll('.stat')).toHaveLength(4);
    // Pending first, each with inline approve / reject.
    const otRows = overtime.el.querySelectorAll('tr.ot-row');
    expect(otRows.length).toBeGreaterThan(0);
    expect(overtime.el.querySelector('.tab.is-on')?.textContent).toContain('Pending');
    expect(overtime.el.querySelectorAll('.decide__approve').length).toBeGreaterThan(0);

    const adjustments = await render(AdjustmentsPageComponent);
    expect(adjustments.el.querySelector('h1')?.textContent).toContain('Attendance adjustments');
    expect(adjustments.el.querySelectorAll('.stat')).toHaveLength(4);
    expect(adjustments.el.querySelector('.tab.is-on')?.textContent).toContain('Pending');
    expect(adjustments.el.querySelectorAll('tr.adj-row').length).toBeGreaterThan(0);
    expect(adjustments.el.textContent).toContain('Recorded');
    expect(adjustments.el.textContent).toContain('Requested');
  });
});
