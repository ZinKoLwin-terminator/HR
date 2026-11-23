import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of } from 'rxjs';
import { AttendanceOverview, AttendanceTrendDay } from '../../../core/models/attendance.models';
import { AttendanceOverviewDataService } from '../../../core/services/data/attendance-data.services';
import { addDays, todayIso } from '../../../shared/utilities/date.util';
import { AttendanceOverviewComponent } from './attendance-overview.component';

const today = todayIso();
const WORKED = { scheduled: 10, present: 5, late: 2, halfDay: 1, absent: 1, onLeave: 1 };
const NOBODY = { scheduled: 0, present: 0, late: 0, halfDay: 0, absent: 0, onLeave: 0 };

/** Everyone works every day except today and the day three days before today. */
const dayOf = (date: string): AttendanceTrendDay => ({
  date,
  ...(date === today || date === addDays(today, -3) ? NOBODY : WORKED),
});

class FakeOverview extends AttendanceOverviewDataService {
  readonly requests: string[] = [];

  getOverview(date: string): Observable<AttendanceOverview> {
    this.requests.push(date);
    const day = dayOf(date);
    const worked = day.scheduled > 0;
    return of({
      summary: { ...day, attendanceRate: worked ? 80 : 0 },
      byDepartment: worked
        ? [
            {
              departmentId: 1,
              department: 'Engineering',
              present: 4,
              late: 2,
              halfDay: 0,
              absent: 0,
              onLeave: 0,
              total: 6,
            },
            {
              departmentId: 2,
              department: 'IT',
              present: 1,
              late: 0,
              halfDay: 1,
              absent: 1,
              onLeave: 0,
              total: 3,
            },
          ]
        : [],
      late: worked
        ? [
            {
              employeeId: 7,
              employeeCode: 'E007',
              name: 'Kyaw Zin Htet',
              department: 'Engineering',
              detail: '',
              checkIn: '10:09',
              lateMinutes: 69,
              shiftStart: '09:00',
              shiftEnd: '18:00',
            },
          ]
        : [],
      absent: worked
        ? [
            {
              employeeId: 8,
              employeeCode: 'E008',
              name: 'Nay Lin Aung',
              department: 'IT',
              detail: '',
              checkIn: null,
              lateMinutes: 0,
              shiftStart: '09:00',
              shiftEnd: '18:00',
            },
          ]
        : [],
      onLeave: worked
        ? [
            {
              employeeId: 9,
              employeeCode: 'E009',
              name: 'Su Myat Noe',
              department: 'HR',
              kind: 'Leave',
              detail: 'Annual Leave',
            },
            {
              employeeId: 10,
              employeeCode: 'E010',
              name: 'May Thu Kyaw',
              department: 'HR',
              kind: 'HalfDay',
              detail: 'In 09:01 · out 13:21',
            },
          ]
        : [],
      trend: Array.from({ length: 14 }, (_, i) => dayOf(addDays(date, i - 13))),
    });
  }
}

async function settle(fixture: ComponentFixture<unknown>) {
  for (let i = 0; i < 4; i++) {
    await fixture.whenStable();
    fixture.detectChanges();
  }
}

describe('AttendanceOverviewComponent', () => {
  let fake: FakeOverview;
  let fixture: ComponentFixture<AttendanceOverviewComponent>;
  let el: HTMLElement;
  const text = (selector: string) =>
    el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const columns = () => [...el.querySelectorAll<HTMLButtonElement>('.trend__col')];

  beforeEach(async () => {
    fake = new FakeOverview();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AttendanceOverviewDataService, useValue: fake }],
    });
    fixture = TestBed.createComponent(AttendanceOverviewComponent);
    el = fixture.nativeElement;
    await settle(fixture);
  });

  it('explains a day nobody was scheduled and jumps to the latest earlier working day', async () => {
    expect(fake.requests).toEqual([today]);
    expect(text('.banner__text')).toContain('Nobody was scheduled');
    const jump = el.querySelector<HTMLButtonElement>('.banner__action')!;
    expect(jump.textContent).toContain('Show');
    // Empty day: zeros, a dash for the rate and the empty states.
    expect(text('.kpi[data-kind="scheduled"] .kpi__value')).toBe('0');
    expect(el.querySelector('.rate__dash')).not.toBeNull();
    expect(text('.rate__sub')).toBe('No one scheduled');
    expect(el.textContent).toContain('Nobody was scheduled on this day.');
    expect(el.textContent).toContain('Nobody was late.');
    expect(el.textContent).toContain('Everyone scheduled checked in.');
    expect(el.textContent).toContain('Nobody is on leave.');
    expect(el.querySelector<HTMLButtonElement>('[aria-label="Next day"]')!.disabled).toBe(true);
    // The selected empty day is a small outlined box in the chart.
    expect(columns().at(-1)!.querySelector('.trend__placeholder')).not.toBeNull();

    jump.click();
    await settle(fixture);
    expect(fake.requests.at(-1)).toBe(addDays(today, -1));
    expect(el.querySelector('.banner')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('[aria-label="Next day"]')!.disabled).toBe(false);
  });

  it('shows the rate, the department bars and the people lists of a working day', async () => {
    el.querySelector<HTMLButtonElement>('.banner__action')!.click();
    await settle(fixture);

    // 8 checked in of 9 expected (10 scheduled, 1 on leave).
    expect(text('.kpi[data-kind="present"] .kpi__value')).toMatch(/^8 /);
    expect(text('.kpi[data-kind="present"] .kpi__of')).toMatch(/9$/);
    expect(text('.rate__value')).toBe('89%');
    expect(text('.rate__sub')).toBe('8 of 9 expected checked in');
    expect(text('.kpi[data-kind="absent"] .kpi__hint--alert')).toBe('No check-in recorded');

    const depts = [...el.querySelectorAll('.dept')];
    expect(depts.map((d) => d.querySelector('.dept__count')?.textContent?.trim())).toEqual([
      '6 of 6',
      '2 of 3',
    ]);
    // Segments are scaled to the largest department (6): IT's 3 people fill half the track.
    const itWidths = [...depts[1].querySelectorAll<HTMLElement>('.bar__seg')].map((s) =>
      parseFloat(s.style.width),
    );
    expect(itWidths.reduce((a, b) => a + b, 0)).toBeCloseTo(50);

    expect(el.textContent).toContain('1h 09m');
    expect(el.textContent).toContain('Engineering · in at 10:09');
    expect(el.textContent).toContain('IT · 09:00 – 18:00');
    expect(el.textContent).toContain('Annual Leave');
    expect(el.querySelector('.person__value[data-kind="half"]')?.textContent).toContain('Half day');
  });

  it('opens a day from the chart by click or keyboard; gaps are days nobody worked', async () => {
    const cols = columns();
    expect(cols).toHaveLength(14);
    // Today and three days ago are gaps; every other column has a rate label.
    expect(cols.filter((c) => c.querySelector('.trend__stack')).length).toBe(12);
    expect(cols[13].getAttribute('aria-pressed')).toBe('true');
    expect(cols[13].tabIndex).toBe(0);
    expect(cols[0].tabIndex).toBe(-1);
    expect(cols[12].getAttribute('aria-label')).toContain('10 scheduled');
    expect(cols[12].getAttribute('aria-label')).toContain('89% checked in');
    expect(cols[12].querySelector('.trend__rate')?.textContent).toBe('89%');

    cols[11].click();
    await settle(fixture);
    expect(fake.requests.at(-1)).toBe(addDays(today, -2));
    expect(columns().at(-1)!.getAttribute('aria-pressed')).toBe('true');

    // Arrow keys move focus; Enter on a button activates it.
    const last = columns().at(-1)!;
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(document.activeElement).toBe(columns().at(-2));
  });

  it('steps between days and back to today', async () => {
    el.querySelector<HTMLButtonElement>('[aria-label="Previous day"]')!.click();
    await settle(fixture);
    expect(fake.requests.at(-1)).toBe(addDays(today, -1));
    const todayButton = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Today',
    )!;
    expect(todayButton.disabled).toBe(false);
    todayButton.click();
    await settle(fixture);
    expect(fake.requests.at(-1)).toBe(today);
    expect(todayButton.disabled).toBe(true);
  });
});
