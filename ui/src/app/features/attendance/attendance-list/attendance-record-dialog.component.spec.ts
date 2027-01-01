import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Router, provideRouter } from '@angular/router';
import { EMPTY, of } from 'rxjs';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { OvertimePromptService } from '../overtime/overtime-prompt';
import { AttendanceListItem } from '../../../core/models/attendance.models';
import { PermissionService } from '../../../core/services/permission.service';
import {
  dayTimeline,
  pageItems,
  periodRange,
  shortDuration,
  sourcesText,
} from './attendance-list.utils';
import { AttendanceRecordDialogComponent } from './attendance-record-dialog.component';

const record: AttendanceListItem = {
  id: 41,
  employeeId: 3,
  date: '2026-11-19',
  shiftId: 1,
  checkIn: '10:09',
  checkOut: '18:09',
  workedMinutes: 420,
  lateMinutes: 69,
  earlyLeaveMinutes: 0,
  overtimeMinutes: 0,
  status: 'Late',
  checkInSource: 'Mobile',
  checkOutSource: 'Fingerprint',
  isAdjusted: false,
  remarks: 'Arrived after the grace period',
  employeeCode: 'EMP003',
  employeeName: 'Kyaw Zin Htet',
  departmentId: 4,
  departmentName: 'Engineering',
  branchId: 1,
  branchName: 'Head Office',
  shiftName: 'General shift',
  shiftStart: '09:00',
  shiftEnd: '18:00',
  graceMinutes: 15,
};

function render(
  item: AttendanceListItem,
  allowed: string[] = ['attendance:Create', 'employees:View'],
  requested: { date: string }[] = [],
) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: MAT_DIALOG_DATA, useValue: { record: item } },
      { provide: MatDialogRef, useValue: { close } },
      {
        provide: OvertimeDataService,
        useValue: {
          query: () => of({ items: requested, total: requested.length }),
          limits: () =>
            of({
              minMinutes: 15,
              maxMinutes: 720,
              isEligible: true,
              promptAfterCheckOut: true,
              showMissingRequest: true,
              promptMinMinutes: 15,
            }),
        },
      },
      { provide: PermissionService, useValue: { can: (key: string) => allowed.includes(key) } },
    ],
  });
  const fixture = TestBed.createComponent(AttendanceRecordDialogComponent);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
  return { el, close, navigate, button };
}

describe('AttendanceRecordDialogComponent', () => {
  it('shows the times, the timeline, the tiles and the shift rules', () => {
    const { el } = render(record);
    expect(el.querySelector('h2')?.textContent).toContain('Kyaw Zin Htet');
    expect(el.querySelector('.head__meta')?.textContent).toContain('Thursday, 19 Nov 2026');
    expect(el.querySelector('.pill')?.textContent).toContain('Late');
    expect(el.querySelector('.time__value--late')?.textContent).toContain('10:09');
    expect(el.querySelector('.time__value--early')).toBeNull();
    expect(el.querySelector('.time__value--worked')?.textContent).toContain('7h 00m');
    expect(el.querySelector('.seg--late')).toBeTruthy();
    expect(el.querySelector('.seg--work')).toBeTruthy();
    expect(el.querySelector('.seg--early')).toBeNull();
    expect(el.querySelector('.timeline')?.getAttribute('aria-label')).toContain('1h 09m late');

    expect(el.querySelector('.tile--late .tile__value')?.textContent).toContain('1h 09m');
    expect(el.querySelector('.tile--early')).toBeNull();
    expect(el.querySelector('.tile--overtime')).toBeNull();
    const facts = el.querySelector('.facts')!.textContent!;
    expect(facts).toContain('General shift · 09:00 – 18:00');
    expect(facts).toContain('15 min · late after 09:15');
    expect(facts).toContain('Mobile');
    expect(facts).toContain('Fingerprint');
    expect(facts).toContain('Arrived after the grace period');
  });

  it('opens the employee history and the adjustment request', () => {
    const { close, navigate, button } = render(record);
    button('Employee history')!.click();
    expect(close).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/employees', 3], {
      queryParams: { tab: 'attendance' },
    });
    button('Request an adjustment')!.click();
    expect(navigate).toHaveBeenCalledWith(['/attendance/adjustments'], {
      queryParams: { employeeId: 3, date: '2026-11-19' },
    });
  });

  it('offers to request recorded overtime that has no request yet', () => {
    const late = { ...record, checkOut: '21:00', overtimeMinutes: 180 };
    const { button, close } = render(late);
    TestBed.tick();
    const request = vi
      .spyOn(TestBed.inject(OvertimePromptService), 'request')
      .mockReturnValue(EMPTY);
    button('Request overtime')!.click();
    expect(close).toHaveBeenCalled();
    expect(request).toHaveBeenCalledWith(
      { employeeId: 3, date: '2026-11-19', startTime: '18:00', endTime: '21:00', minutes: 180 },
      'Kyaw Zin Htet',
    );
  });

  it('does not offer it when there is a request, no overtime or no permission', () => {
    const late = { ...record, checkOut: '21:00', overtimeMinutes: 180 };
    expect(render(late, undefined, [{ date: record.date }]).button('Request overtime')).toBe(
      undefined,
    );
    TestBed.resetTestingModule();
    expect(render(record).button('Request overtime')).toBeUndefined();
    TestBed.resetTestingModule();
    expect(render(late, []).button('Request overtime')).toBeUndefined();
  });

  it('hides the links the role may not use, and shows dashes for a day without times', () => {
    const { el, button } = render(
      {
        ...record,
        checkIn: null,
        checkOut: null,
        workedMinutes: 0,
        lateMinutes: 0,
        status: 'Absent',
        remarks: '',
      },
      [],
    );
    expect(button('Request an adjustment')).toBeUndefined();
    expect(button('Employee history')).toBeUndefined();
    expect(el.querySelector('.time__value--worked')?.textContent).toContain('—');
    expect(el.querySelector('.seg--work')).toBeNull();
    expect(el.querySelector('.fact--wide dd')?.textContent).toContain('—');
  });
});

describe('attendance list utilities', () => {
  it('describes how the times were made', () => {
    expect(sourcesText({ checkInSource: null, checkOutSource: null })).toBe('');
    expect(sourcesText({ checkInSource: 'Web', checkOutSource: null })).toBe('Web');
    expect(sourcesText({ checkInSource: 'Face', checkOutSource: 'Face' })).toBe('Face');
    expect(sourcesText({ checkInSource: 'Fingerprint', checkOutSource: 'Mobile' })).toBe(
      'Fingerprint → Mobile',
    );
  });

  it('formats durations', () => {
    expect(shortDuration(0)).toBe('—');
    expect(shortDuration(36)).toBe('36 min');
    expect(shortDuration(69)).toBe('1h 09m');
  });

  it('computes period ranges from today', () => {
    expect(periodRange('7d', '2026-11-22')).toEqual({
      dateFrom: '2026-11-16',
      dateTo: '2026-11-22',
    });
    expect(periodRange('14d', '2026-11-22').dateFrom).toBe('2026-11-09');
    expect(periodRange('thisMonth', '2026-11-22')).toEqual({
      dateFrom: '2026-11-01',
      dateTo: '2026-11-22',
    });
    expect(periodRange('lastMonth', '2026-03-10')).toEqual({
      dateFrom: '2026-02-01',
      dateTo: '2026-02-28',
    });
  });

  it('collapses long page ranges', () => {
    expect(pageItems(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pageItems(0, 20)).toEqual([0, 1, 2, 3, 4, null, 19]);
    expect(pageItems(10, 20)).toEqual([0, null, 9, 10, 11, null, 19]);
    expect(pageItems(19, 20)).toEqual([0, null, 15, 16, 17, 18, 19]);
  });

  it('lays the day out on one axis, including night shifts', () => {
    const day = dayTimeline(record)!;
    expect(day.shift).toEqual({ kind: 'shift', left: 0, width: (540 / 549) * 100 });
    expect(day.activity.map((s) => s.kind)).toEqual(['late', 'work']);

    const night = dayTimeline({
      shiftStart: '22:00',
      shiftEnd: '06:00',
      checkIn: '22:30',
      checkOut: '05:00',
      lateMinutes: 30,
      earlyLeaveMinutes: 60,
    })!;
    expect(night.shift).toEqual({ kind: 'shift', left: 0, width: 100 });
    expect(night.activity.map((s) => s.kind)).toEqual(['late', 'work', 'early']);
    expect(night.activity[2].left + night.activity[2].width).toBeCloseTo(100);

    expect(
      dayTimeline({
        shiftStart: null,
        shiftEnd: null,
        checkIn: null,
        checkOut: null,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
      }),
    ).toBeNull();
  });
});
