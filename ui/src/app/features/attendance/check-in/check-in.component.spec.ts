import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { CheckInComponent, describeWorkDays } from './check-in.component';

/** Renders the screen for Su Myat Noe (General Shift, Monday–Friday) on a fixed date. */
async function renderOn(isoDateTime: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(isoDateTime));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
    ],
  });
  const fixture = TestBed.createComponent(CheckInComponent);
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const notice = (el: HTMLElement) => el.querySelector('.day-off[role="note"]');
const button = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button.big');
const hint = (el: HTMLElement) => el.querySelector('.hint')?.textContent ?? '';

describe('CheckInComponent', () => {
  afterEach(() => vi.useRealTimers());

  it('names the holiday in one line and offers "Check in anyway"', async () => {
    // 2026-11-20 is the sample holiday "Company Foundation Day".
    const el = await renderOn('2026-11-20T11:59:00');
    expect(notice(el)?.textContent).toContain('Holiday: Company Foundation Day.');
    expect(hint(el)).toContain('recorded as Present with no late minutes');
  });

  it("says when today is not one of the shift's working days", async () => {
    const el = await renderOn('2026-11-21T10:00:00'); // Saturday
    expect(notice(el)?.textContent).toContain(
      'Not a scheduled day. Your General Shift runs Monday to Friday.',
    );
    expect(button(el)?.textContent).toContain('Check in anyway');
    expect(el.querySelector('.ring__label')?.textContent).toContain('Day off');
  });

  it('shows no day-off line on an ordinary working day, and a single action button', async () => {
    const el = await renderOn('2026-11-24T10:00:00'); // Tuesday, no holiday
    expect(notice(el)).toBeNull();
    expect(el.querySelectorAll('button.big')).toHaveLength(1);
    expect(button(el)?.textContent).toMatch(/Check in|Check out|Done for today/);
  });

  it('shows the four steps of the day', async () => {
    const el = await renderOn('2026-11-24T10:00:00');
    const labels = Array.from(el.querySelectorAll('.timeline__label')).map((n) =>
      n.textContent?.trim(),
    );
    expect(labels).toEqual(['Shift starts', 'You checked in', 'Shift ends', 'You checked out']);
  });
});

describe('describeWorkDays', () => {
  it('reads a run of days as a range and others as a list', () => {
    expect(describeWorkDays([1, 2, 3, 4, 5])).toBe('Monday to Friday');
    expect(describeWorkDays([6, 0])).toBe('Saturday and Sunday');
    expect(describeWorkDays([1, 3, 5])).toBe('Monday, Wednesday and Friday');
    expect(describeWorkDays([0, 1, 2, 3, 4, 5, 6])).toBe('every day');
  });
});
