import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom, of, throwError } from 'rxjs';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { OvertimePromptService, WorkedDay, suggestOvertime } from './overtime-prompt';
import { DEFAULT_OVERTIME_LIMITS } from './overtime-utils';

const day: WorkedDay = {
  id: 7,
  employeeId: 5,
  date: '2026-11-24',
  checkIn: '09:00',
  checkOut: '21:00',
  overtimeMinutes: 240,
  shiftStart: '09:00',
  shiftEnd: '17:00',
};

describe('suggestOvertime', () => {
  it('runs from the shift end to the check-out', () => {
    expect(suggestOvertime(day)).toEqual({
      employeeId: 5,
      date: '2026-11-24',
      startTime: '17:00',
      endTime: '21:00',
      minutes: 240,
    });
  });

  it('is nothing without a check-out or overtime minutes', () => {
    expect(suggestOvertime({ ...day, checkOut: null })).toBeNull();
    expect(suggestOvertime({ ...day, overtimeMinutes: 0 })).toBeNull();
  });

  it('dates overtime after an overnight shift on the next day', () => {
    const night = { ...day, shiftStart: '22:00', shiftEnd: '06:00', overtimeMinutes: 120 };
    const expected = { date: '2026-11-25', startTime: '06:00', endTime: '08:00' };
    expect(suggestOvertime({ ...night, checkIn: '22:00', checkOut: '08:00' })).toMatchObject(
      expected,
    );
    // Checked in late, after midnight: still the shift of the night before.
    expect(suggestOvertime({ ...night, checkIn: '00:30', checkOut: '08:00' })).toMatchObject(
      expected,
    );
  });

  it('keeps the date when an evening shift ends before midnight', () => {
    expect(
      suggestOvertime({
        ...day,
        checkIn: '14:00',
        checkOut: '00:30',
        shiftStart: '14:00',
        shiftEnd: '22:00',
        overtimeMinutes: 150,
      }),
    ).toMatchObject({ date: '2026-11-24', startTime: '22:00', endTime: '00:30' });
  });
});

describe('OvertimePromptService', () => {
  const limits = DEFAULT_OVERTIME_LIMITS;

  function setup(entries: { date: string }[], allowed = limits) {
    const api = {
      query: vi.fn(() => of({ items: entries, total: entries.length })),
      limits: vi.fn(() => of(allowed)),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: OvertimeDataService, useValue: api },
        { provide: MatDialog, useValue: {} },
      ],
    });
    return { api, service: TestBed.inject(OvertimePromptService) };
  }

  it('keeps only the days without a request', async () => {
    const { api, service } = setup([{ date: '2026-11-24' }]);
    const other = { ...day, id: 8, date: '2026-11-25' };
    const missing = await firstValueFrom(service.missing([other, day], 'showMissingRequest'));
    expect([...missing.keys()]).toEqual([8]);
    expect(api.query).toHaveBeenCalledWith(
      expect.objectContaining({
        filters: { employeeId: 5, dateFrom: '2026-11-24', dateTo: '2026-11-25' },
      }),
    );
  });

  it('asks nothing of the server when no day has overtime', async () => {
    const { api, service } = setup([]);
    expect(
      (
        await firstValueFrom(
          service.missing([{ ...day, overtimeMinutes: 0 }], 'showMissingRequest'),
        )
      ).size,
    ).toBe(0);
    expect(api.query).not.toHaveBeenCalled();
  });

  it('leaves out overtime the policy does not pay or finds too short', async () => {
    const unpaid = setup([], { ...limits, isEligible: false });
    expect((await firstValueFrom(unpaid.service.missing([day], 'showMissingRequest'))).size).toBe(
      0,
    );
    TestBed.resetTestingModule();
    const short = setup([], { ...limits, promptMinMinutes: 241 });
    expect((await firstValueFrom(short.service.missing([day], 'showMissingRequest'))).size).toBe(0);
  });

  it('follows the switch of the place it is shown in', async () => {
    const { service } = setup([], { ...limits, promptAfterCheckOut: false });
    expect((await firstValueFrom(service.missing([day], 'promptAfterCheckOut'))).size).toBe(0);
    expect((await firstValueFrom(service.missing([day], 'showMissingRequest'))).size).toBe(1);
    TestBed.resetTestingModule();
    const noButton = setup([], { ...limits, showMissingRequest: false }).service;
    expect((await firstValueFrom(noButton.missing([day], 'promptAfterCheckOut'))).size).toBe(1);
    expect((await firstValueFrom(noButton.missing([day], 'showMissingRequest'))).size).toBe(0);
  });

  it('offers from exactly the minutes of the policy', async () => {
    const { service } = setup([], { ...limits, promptMinMinutes: 240 });
    expect((await firstValueFrom(service.missing([day], 'showMissingRequest'))).size).toBe(1);
  });

  it('leaves out a day whose policy cannot be read', async () => {
    const { api, service } = setup([]);
    api.limits.mockReturnValue(throwError(() => ({ code: 'Network', message: 'x' })));
    expect((await firstValueFrom(service.missing([day], 'showMissingRequest'))).size).toBe(0);
  });

  it('suggests nothing when the requests cannot be read', async () => {
    const { api, service } = setup([]);
    api.query.mockReturnValue(throwError(() => ({ code: 'Network', message: 'x' })));
    expect((await firstValueFrom(service.missing([day], 'showMissingRequest'))).size).toBe(0);
  });
});
