import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { EMPTY, firstValueFrom, of } from 'rxjs';
import { PunchLocationPolicy } from '../../../core/models/attendance.models';
import { AttendanceRecordDataService } from '../../../core/services/data/attendance-data.services';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { OvertimePromptService, suggestOvertime } from '../overtime/overtime-prompt';
import { CheckInComponent, describeWorkDays } from './check-in.component';

/** Renders the screen for Su Myat Noe (General Shift, Monday–Friday) on a fixed date. */
async function renderOn(
  isoDateTime: string,
  policy: PunchLocationPolicy = { mode: 'Off', webCheckInAllowed: true },
) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(isoDateTime));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
    ],
  });
  vi.spyOn(TestBed.inject(AttendanceRecordDataService), 'punchLocationPolicy').mockReturnValue(
    of(policy),
  );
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

  it('sends the position where the branch checks it, and nowhere else', async () => {
    const position = { latitude: 16.91, longitude: 96.08, accuracyMeters: 12 };
    for (const mode of ['Monitor', 'Off'] as const) {
      TestBed.resetTestingModule();
      const el = await renderOn('2026-11-28T10:00:00', { mode, webCheckInAllowed: true });
      const read = vi.spyOn(TestBed.inject(GeolocationService), 'current');
      read.mockResolvedValue(position);
      const punch = vi.spyOn(TestBed.inject(AttendanceRecordDataService), 'punch');
      punch.mockReturnValue(EMPTY);
      button(el)!.click();
      await Promise.resolve();
      await vi.waitFor(() => expect(punch).toHaveBeenCalled());
      expect(read).toHaveBeenCalledTimes(mode === 'Monitor' ? 1 : 0);
      expect(punch.mock.calls[0][0].location).toEqual(mode === 'Monitor' ? position : null);
    }
  });

  it('offers no web check-in where the branch needs the mobile app', async () => {
    const el = await renderOn('2026-11-28T10:00:00', {
      mode: 'Enforce',
      webCheckInAllowed: false,
    });
    expect(button(el)?.disabled).toBe(true);
    expect(hint(el)).toContain('needs the mobile app');
  });

  it('offers the overtime request after a late check-out, and keeps a button for it', async () => {
    await renderOn('2026-11-24T21:00:00'); // Tuesday, past the 18:00 shift end
    const attendance = TestBed.inject(AttendanceRecordDataService);
    const record = {
      ...(await firstValueFrom(attendance.getAll()))[0],
      employeeId: 2,
      date: '2026-11-24',
      shiftId: 1,
      checkIn: '09:00',
      checkOut: '21:00',
      overtimeMinutes: 180,
    };
    const prompt = TestBed.inject(OvertimePromptService);
    const suggestion = suggestOvertime({ ...record, shiftStart: '09:00', shiftEnd: '18:00' })!;
    vi.spyOn(prompt, 'missing').mockReturnValue(of(new Map([[record.id, suggestion]])));
    const request = vi.spyOn(prompt, 'request').mockReturnValue(EMPTY);
    vi.spyOn(attendance, 'punch').mockReturnValue(of(record));
    vi.spyOn(attendance, 'query').mockReturnValue(
      of({
        items: [{ ...record, checkOut: null } as never],
        total: 1,
        pageIndex: 0,
        pageSize: 8,
      }),
    );
    const fixture = TestBed.createComponent(CheckInComponent);
    // The records arrive after a tick of their own: wait for them as the other screen specs do, so a slow machine does not race.
    for (let i = 0; i < 4; i++) {
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve, 15));
      fixture.detectChanges();
    }
    const screen = fixture.nativeElement as HTMLElement;
    expect(button(screen)?.textContent).toContain('Check out');
    button(screen)!.click();
    expect(request).toHaveBeenCalledWith(suggestion, expect.any(String), expect.anything());
    screen.querySelector<HTMLButtonElement>('.request-overtime')!.click();
    expect(request).toHaveBeenCalledTimes(2);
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
