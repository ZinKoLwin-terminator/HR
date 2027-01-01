import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import {
  AttendanceListItem,
  OvertimeRecord,
  ShiftRef,
} from '../../../core/models/attendance.models';
import { OvertimeLimits } from '../../../core/models/overtime-policy.models';
import { OvertimeDataService } from '../../../core/services/data/attendance-data.services';
import { addDays, minutesToTime, timeToMinutes } from '../../../shared/utilities/date.util';
import {
  OvertimeFormData,
  OvertimeFormDialogComponent,
  OvertimeSuggestion,
} from './overtime-form-dialog.component';

/** What a suggestion needs of an attendance record: its times and those of its shift. */
export type WorkedDay = Pick<
  AttendanceListItem,
  | 'id'
  | 'employeeId'
  | 'date'
  | 'checkIn'
  | 'checkOut'
  | 'overtimeMinutes'
  | 'shiftStart'
  | 'shiftEnd'
>;

/** The switch of the overtime policy that allows a suggestion: where it is going to be shown. */
export type OvertimePromptSwitch = keyof Pick<
  OvertimeLimits,
  'promptAfterCheckOut' | 'showMissingRequest'
>;

const DAY = 1440;
/** Entries read for a few days of one employee (one entry a day, so this is plenty). */
const MAX_ENTRIES = 100;

/**
 * The request the overtime minutes of a record stand for: from the shift end to the check-out. After
 * an overnight shift both times are on the next day, so the request is dated that day.
 */
export function suggestOvertime(day: WorkedDay): OvertimeSuggestion | null {
  if (!day.checkIn || !day.checkOut || day.overtimeMinutes <= 0) return null;
  const checkIn = timeToMinutes(day.checkIn);
  let out = timeToMinutes(day.checkOut);
  const overnight =
    !!day.shiftStart &&
    !!day.shiftEnd &&
    timeToMinutes(day.shiftEnd) <= timeToMinutes(day.shiftStart);
  const inAfterMidnight = overnight && checkIn < timeToMinutes(day.shiftEnd!);
  if (out < checkIn || inAfterMidnight) out += DAY;
  const start = out - day.overtimeMinutes;
  return {
    employeeId: day.employeeId,
    date: start >= DAY ? addDays(day.date, 1) : day.date,
    startTime: minutesToTime(start % DAY),
    endTime: day.checkOut,
    minutes: day.overtimeMinutes,
  };
}

/** Finds recorded overtime nobody requested yet, and opens the request form filled in for it. */
@Injectable({ providedIn: 'root' })
export class OvertimePromptService {
  private readonly overtime = inject(OvertimeDataService);
  private readonly dialog = inject(MatDialog);

  /**
   * The suggestions of one employee's days, by attendance record id, without the days that already
   * have a request (whatever its status: the server takes one a day) and those whose overtime policy
   * pays nothing, asks for more minutes or has the switch off. Only a hint, so a failed read gives no
   * suggestions.
   */
  missing(
    days: readonly WorkedDay[],
    allowedBy: OvertimePromptSwitch,
  ): Observable<ReadonlyMap<number, OvertimeSuggestion>> {
    const none: ReadonlyMap<number, OvertimeSuggestion> = new Map();
    const found = days.flatMap((day) => {
      const suggestion = suggestOvertime(day);
      return suggestion ? [{ id: day.id, suggestion }] : [];
    });
    if (!found.length) return of(none);
    const dates = found.map((f) => f.suggestion.date).sort();
    return this.overtime
      .query({
        pageIndex: 0,
        pageSize: MAX_ENTRIES,
        filters: {
          employeeId: found[0].suggestion.employeeId,
          dateFrom: dates[0],
          dateTo: dates[dates.length - 1],
        },
      })
      .pipe(
        switchMap((page) => {
          const requested = new Set(page.items.map((entry) => entry.date));
          const open = found.filter((f) => !requested.has(f.suggestion.date));
          if (!open.length) return of(none);
          return forkJoin(
            open.map(({ id, suggestion }) =>
              this.overtime.limits(suggestion.employeeId, suggestion.date).pipe(
                map((limits) =>
                  limits.isEligible &&
                  limits[allowedBy] &&
                  suggestion.minutes >= limits.promptMinMinutes
                    ? ([id, suggestion] as const)
                    : null,
                ),
                catchError(() => of(null)),
              ),
            ),
          ).pipe(map((entries) => new Map(entries.filter((entry) => entry !== null))));
        }),
        catchError(() => of(none)),
      );
  }

  /** The request form with the suggestion filled in; emits the saved entry, or nothing when closed. */
  request(
    suggested: OvertimeSuggestion,
    employeeName: string,
    shift: ShiftRef | null = null,
  ): Observable<OvertimeRecord | undefined> {
    return this.dialog
      .open<OvertimeFormDialogComponent, OvertimeFormData, OvertimeRecord>(
        OvertimeFormDialogComponent,
        {
          data: {
            employees: [{ value: suggested.employeeId, label: employeeName }],
            shiftOf: () => shift,
            suggested,
          },
          width: '560px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'dialog',
        },
      )
      .afterClosed();
  }
}
