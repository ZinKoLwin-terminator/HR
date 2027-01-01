import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { CurrentUser, CurrentUserService } from '../../../core/services/current-user.service';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { HolidaysPageComponent } from './holidays-page.component';
import { groupHolidays, workingDaysOff } from './holiday-utils';

function user(permissions?: string[]): CurrentUser {
  return {
    id: 1,
    employeeId: null,
    displayName: 'Test User',
    email: 'test@example.test',
    jobTitle: '',
    roles: ['Tester'],
    permissions,
  };
}

function setup(permissions?: string[]) {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      { provide: CurrentUserService, useValue: { current: signal(user(permissions)) } },
      {
        provide: ActivatedRoute,
        useValue: { snapshot: { data: { permission: 'attendance:View' }, parent: null } },
      },
    ],
  });
  return TestBed.createComponent(HolidaysPageComponent);
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 4; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

describe('HolidaysPageComponent', () => {
  // The sample calendar has fixed dates, so the year shown must not follow the real clock.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-24T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('lists the year by month, grouping a multi-day holiday into one row', async () => {
    const fixture = setup();
    await settle(fixture);
    // The sample calendar is of 2026 (and the first days of 2027): look at 2026 whatever the year it is now.
    (fixture.componentInstance as unknown as { year: { set(y: number): void } }).year.set(2026);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Holiday calendar');
    expect(el.textContent).toContain("aren't counted as leave days or payable working days");
    const rows = [...el.querySelectorAll<HTMLElement>('.row')].map((r) => r.textContent ?? '');
    expect(rows.some((r) => r.includes('Independence Day'))).toBe(true);
    // The four Water Festival days are one holiday.
    const festival = rows.filter((r) => r.includes('Water Festival'));
    expect(festival).toHaveLength(1);
    expect(festival[0]).toContain('4 days');
  });

  it('offers Add holiday only with attendance:Edit', async () => {
    const addShown = async (permissions: string[]) => {
      const fixture = setup(permissions);
      await settle(fixture);
      return ((fixture.nativeElement as HTMLElement).textContent ?? '').includes('Add holiday');
    };
    expect(await addShown(['attendance:View', 'attendance:Create'])).toBe(false);
    TestBed.resetTestingModule();
    expect(await addShown(['attendance:View', 'attendance:Edit'])).toBe(true);
  });

  it('marks a calendar day with two company holidays and lists both in its details', async () => {
    const fixture = setup(['attendance:View', 'attendance:Edit', 'attendance:Delete']);
    await settle(fixture);
    const page = fixture.componentInstance as unknown as {
      year: { set(y: number): void };
      view: { set(v: string): void };
    };
    page.year.set(2026);
    page.view.set('calendar');
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const day = [...el.querySelectorAll<HTMLButtonElement>('.cal__day--holiday')].find((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith('24 December'),
    )!;
    expect(day).toBeTruthy();
    expect(day.querySelector('.cal__more')?.textContent?.trim()).toBe('2');
    expect(day.getAttribute('aria-label')).toContain('Logistics Family Day (APEX Logistics)');
    expect(day.getAttribute('aria-label')).toContain('Technologies Team Day (APEX Technologies)');

    day.click();
    await settle(fixture);
    const dialog = document.querySelector('app-holiday-details-dialog') as HTMLElement;
    expect(dialog.textContent).toContain('2 holidays');
    const items = [...dialog.querySelectorAll('.item')].map((i) => i.textContent ?? '');
    expect(items).toHaveLength(2);
    expect(
      items.some((t) => t.includes('Logistics Family Day') && t.includes('APEX Logistics')),
    ).toBe(true);
    expect(
      dialog.querySelector('[aria-label="Edit Logistics Family Day (APEX Logistics)"]'),
    ).not.toBeNull();
    // No holiday for every company on the date: another company may still add one.
    expect(dialog.textContent).toContain('Add company holiday');
  });

  it('shows the company of a company holiday in the list', async () => {
    const fixture = setup();
    await settle(fixture);
    (fixture.componentInstance as unknown as { year: { set(y: number): void } }).year.set(2026);
    await settle(fixture);
    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.row')].map(
      (r) => r.textContent ?? '',
    );
    expect(rows.find((r) => r.includes('Logistics Family Day'))).toContain('APEX Logistics');
    expect(rows.find((r) => r.includes('Year-End Holiday'))).toContain('All companies');
  });

  it('creates, refuses a second holiday on the same date, and deletes through the mock', async () => {
    setup();
    const service = TestBed.inject(HolidayDataService);
    const created = await firstValueFrom(
      service.create({
        date: '2027-03-02',
        name: 'Fictional Day',
        type: 'Company',
        companyId: null,
      }),
    );
    expect(created.id).toBeGreaterThan(0);
    expect((await firstValueFrom(service.getAll())).some((h) => h.name === 'Fictional Day')).toBe(
      true,
    );
    await expect(
      firstValueFrom(
        service.create({ date: '2027-03-02', name: 'Another', type: 'Public', companyId: null }),
      ),
    ).rejects.toMatchObject({ code: 'Validation' });
    await firstValueFrom(service.delete(created.id));
    expect((await firstValueFrom(service.getAll())).some((h) => h.id === created.id)).toBe(false);
  });
});

describe('groupHolidays', () => {
  it("keeps different companies' holidays on the same dates apart", () => {
    const groups = groupHolidays([
      { id: 1, date: '2026-12-24', name: 'Team Day', type: 'Company', companyId: 1 },
      { id: 2, date: '2026-12-24', name: 'Team Day', type: 'Company', companyId: 2 },
      { id: 3, date: '2026-12-25', name: 'Team Day', type: 'Company', companyId: 1 },
      { id: 4, date: '2026-12-25', name: 'Team Day', type: 'Company', companyId: 2 },
    ]);
    expect(groups.map((g) => [g.companyId, g.days.map((d) => d.id)])).toEqual([
      [1, [1, 3]],
      [2, [2, 4]],
    ]);
  });

  it('joins consecutive days with the same name and type, and nothing else', () => {
    const groups = groupHolidays([
      { id: 3, date: '2026-04-15', name: 'Water Festival', type: 'Public', companyId: null },
      { id: 1, date: '2026-04-13', name: 'Water Festival', type: 'Public', companyId: null },
      { id: 2, date: '2026-04-14', name: 'Water Festival', type: 'Public', companyId: null },
      { id: 4, date: '2026-04-17', name: 'Water Festival', type: 'Public', companyId: null },
      { id: 5, date: '2026-04-18', name: 'Water Festival', type: 'Company', companyId: null },
    ]);
    expect(groups.map((g) => [g.start, g.end, g.days.length])).toEqual([
      ['2026-04-13', '2026-04-15', 3],
      ['2026-04-17', '2026-04-17', 1],
      ['2026-04-18', '2026-04-18', 1],
    ]);
    expect(workingDaysOff(groups[0])).toBe(3);
  });
});
