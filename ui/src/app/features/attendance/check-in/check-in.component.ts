import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { Observable, catchError, forkJoin, from, of, switchMap } from 'rxjs';
import {
  AttendanceRecord,
  PunchKind,
  PunchPosition,
  Shift,
} from '../../../core/models/attendance.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import { GeolocationService } from '../../../core/services/geolocation.service';
import {
  AttendanceRecordDataService,
  HolidayDataService,
  ShiftDataService,
} from '../../../core/services/data/attendance-data.services';
import { dayOffOn, minutesBetween, runsOvernight } from '../../../core/utilities/attendance-calc';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import {
  BadgeTone,
  StatusBadgeComponent,
} from '../../../shared/components/status-badge/status-badge.component';
import {
  addDays,
  formatDuration,
  minutesToTime,
  parseIsoDate,
  startOfMonth,
  timeToMinutes,
} from '../../../shared/utilities/date.util';
import { isValidTimeZone, isoDateInZone } from '../../../shared/utilities/format.util';
import {
  OrganizationLookupService,
  employeeOptions,
} from '../../organization/organization-lookups';
import { OvertimeSuggestion } from '../overtime/overtime-form-dialog.component';
import { OvertimePromptService } from '../overtime/overtime-prompt';
import { safeValue } from '../../../shared/utilities/resource-value';

type DayState = 'idle' | 'working' | 'done' | 'leave';

/** The progress ring on the right of the clock card. */
interface Ring {
  label: string;
  value: string;
  sub: string;
  /** 0 – 1 */
  progress: number;
}

/** One step of the "Today" timeline. */
interface Step {
  label: string;
  sub: string;
  time: string;
  done: boolean;
  current: boolean;
  late: boolean;
}

interface Action {
  label: string;
  icon: string;
  kind: PunchKind | null;
  /** Visual style of the single big button. */
  variant: 'in' | 'out' | 'idle';
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Monday-first week order, for describing a shift's working days. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
/** Progress target when there is no shift to measure against. */
const DEFAULT_DAY_MINUTES = 8 * 60;
/** How long after its end an overnight shift without a check-out is still shown as open. */
const OPEN_NIGHT_MINUTES = 4 * 60;
const RING_RADIUS = 52;

const clockFormatters = new Map<string, Intl.DateTimeFormat>();

/** Wall-clock time of an instant in the organization's time zone (browser zone when unknown). */
function wallClock(instant: Date, zone: string): { hh: string; mm: string; ss: string } {
  const key = isValidTimeZone(zone) ? zone : '';
  let formatter = clockFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      ...(key ? { timeZone: key } : {}),
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    clockFormatters.set(key, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(instant).map((p) => [p.type, p.value]));
  return { hh: parts['hour'] ?? '00', mm: parts['minute'] ?? '00', ss: parts['second'] ?? '00' };
}

/** "Monday to Friday", "Monday, Wednesday and Friday". */
export function describeWorkDays(workDays: readonly number[]): string {
  const days = WEEK_ORDER.filter((d) => workDays.includes(d));
  if (days.length === 0) return 'no days';
  if (days.length === 7) return 'every day';
  const positions = days.map((d) => WEEK_ORDER.indexOf(d));
  const contiguous = positions.every((p, i) => i === 0 || p === positions[i - 1] + 1);
  const names = days.map((d) => DAY_NAMES[d]);
  if (contiguous && names.length >= 3) return `${names[0]} to ${names[names.length - 1]}`;
  return names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

@Component({
  selector: 'app-check-in',
  imports: [
    DatePipe,
    MatButtonModule,
    MatIconModule,
    MatSelectModule,
    RouterLink,
    PageHeaderComponent,
    StatusBadgeComponent,
    ErrorBannerComponent,
  ],
  templateUrl: './check-in.component.html',
  styleUrl: './check-in.component.scss',
})
export class CheckInComponent {
  private readonly attendanceApi = inject(AttendanceRecordDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly shiftsApi = inject(ShiftDataService);
  private readonly holidaysApi = inject(HolidayDataService);
  private readonly toast = inject(UiNotificationService);
  private readonly user = inject(CurrentUserService);
  private readonly settings = inject(AppSettingsService);
  private readonly geolocation = inject(GeolocationService);
  private readonly overtimePrompt = inject(OvertimePromptService);
  private readonly destroyRef = inject(DestroyRef);

  // ---- Live clock, in the organization's time zone (Asia/Yangon by default) ----
  protected readonly now = signal(new Date());
  private readonly wall = computed(() => wallClock(this.now(), this.settings.timezone()));
  protected readonly clockHm = computed(() => `${this.wall().hh}:${this.wall().mm}`);
  protected readonly clockSec = computed(() => this.wall().ss);
  /** Minutes since midnight, wall clock. */
  private readonly nowMinutes = computed(
    () => Number(this.wall().hh) * 60 + Number(this.wall().mm),
  );
  /** Today's date in the same zone as the clock, so the two never disagree around midnight. */
  protected readonly today = computed(() => {
    const zone = this.settings.timezone();
    return isValidTimeZone(zone)
      ? isoDateInZone(this.now(), zone)
      : isoDateInZone(this.now(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
  protected readonly todayDate = computed(() => parseIsoDate(this.today()));

  /** The demo has no login, so the person punching can be chosen. */
  protected readonly employeeId = signal<number>(this.user.current().employeeId ?? 2);
  protected readonly busy = signal(false);

  /**
   * Whether a punch carries a position. Unknown (still loading, or failed) counts as Off here: the
   * server applies the rule whatever the screen believes.
   */
  private readonly policy = rxResource({ stream: () => this.attendanceApi.punchLocationPolicy() });
  protected readonly locationMode = computed(() => safeValue(this.policy)?.mode ?? 'Off');
  /** The branch takes check-ins from the mobile app only. */
  protected readonly mobileOnly = computed(
    () => safeValue(this.policy)?.webCheckInAllowed === false,
  );

  /**
   * Who may be chosen (everyone with employees:View, otherwise only the signed-in user's own
   * employee) and the shifts. Each part falls back to an empty list on its own, so a 403 never
   * blocks punching.
   */
  private readonly people = rxResource({
    stream: () =>
      forkJoin({
        people: this.lookupService.people(),
        shifts: this.shiftsApi.getAll().pipe(catchError(() => of([] as Shift[]))),
      }),
  });
  protected readonly employeeOptions = computed(() =>
    employeeOptions(safeValue(this.people)?.people.employees ?? []),
  );
  protected readonly employee = computed(() =>
    safeValue(this.people)?.people.employees.find((e) => e.id === this.employeeId()),
  );
  /**
   * The employee's shift: from the full employee record (roles with employees:View), otherwise from
   * the latest attendance record, which carries the shift it was recorded under.
   */
  protected readonly shift = computed(() => {
    // A full record wins even when its shift is null (no shift assigned); the attendance record is
    // only the fallback for roles that cannot read the record at all.
    const record = safeValue(this.people)?.people.employeeRecords.find(
      (e) => e.id === this.employeeId(),
    );
    const shiftId = record
      ? record.shiftId
      : this.history().find((r) => r.shiftId !== null)?.shiftId;
    return safeValue(this.people)?.shifts.find((s) => s.id === shiftId) ?? null;
  });
  protected readonly graceEnd = computed(() => {
    const s = this.shift();
    return s ? minutesToTime(timeToMinutes(s.startTime) + s.graceMinutes) : '';
  });

  /** Loaded on its own: if it fails, the screen still works and only the day-off line is missing. */
  private readonly holidays = rxResource({ stream: () => this.holidaysApi.getAll() });
  /**
   * Today is a holiday for the employee's company, or not one of the shift's working days (same
   * rule as the server). Without the full employee record the company is unknown, so only the
   * holidays for every company count here; the server still decides the recorded status.
   */
  protected readonly dayOff = computed(() =>
    dayOffOn(
      this.today(),
      this.shift(),
      safeValue(this.holidays) ?? [],
      safeValue(this.people)?.people.employeeRecords.find((e) => e.id === this.employeeId())
        ?.companyId ?? null,
    ),
  );
  /** One line inside the clock card on a day off: [bold lead, rest]. */
  protected readonly dayOffLine = computed<[string, string] | null>(() => {
    const off = this.dayOff();
    if (!off) return null;
    if (off.holiday) return ['Holiday:', `${off.holiday.name}.`];
    const s = this.shift();
    return [
      'Not a scheduled day.',
      s ? `Your ${s.name} runs ${describeWorkDays(s.workDays)}.` : '',
    ];
  });

  protected readonly recent = rxResource({
    params: () => ({ id: this.employeeId(), today: this.today() }),
    stream: ({ params }) =>
      this.attendanceApi.query({
        pageIndex: 0,
        pageSize: 8,
        filters: { employeeId: params.id, dateTo: params.today },
        sort: { active: 'date', direction: 'desc' },
      }),
  });
  protected readonly history = computed(() => safeValue(this.recent)?.items ?? []);
  /** Recorded overtime without a request, by record id: the "Request overtime" buttons. */
  private readonly overtime = rxResource({
    params: () => this.history(),
    stream: ({ params }) => this.overtimePrompt.missing(params, 'showMissingRequest'),
  });
  protected readonly missingOvertime = computed<ReadonlyMap<number, OvertimeSuggestion>>(
    () => safeValue(this.overtime) ?? new Map(),
  );
  /** Recent attendance could not be read: say so instead of an empty, idle-looking table. */
  protected readonly recentError = computed(() =>
    this.recent.error() ? errorMessage(this.recent.error()) : '',
  );
  /**
   * Today's record; after midnight, the overnight shift of the night before while it is open (until
   * a few hours after its end, so a forgotten check-out does not hide the next check-in).
   */
  protected readonly todayRecord = computed(() => {
    const history = this.history();
    const today = history.find((r) => r.date === this.today()) ?? null;
    const shift = this.shift();
    if (today?.checkIn || !shift || !runsOvernight(shift)) return today;
    if (this.nowMinutes() > timeToMinutes(shift.endTime) + OPEN_NIGHT_MINUTES) return today;
    const yesterday = addDays(this.today(), -1);
    return history.find((r) => r.date === yesterday && r.checkIn && !r.checkOut) ?? today;
  });
  protected readonly branchName = computed(() => this.history()[0]?.branchName ?? '');

  /** This month so far, for the summary card. */
  private readonly month = rxResource({
    params: () => ({ id: this.employeeId(), from: startOfMonth(this.today()), to: this.today() }),
    stream: ({ params }) =>
      this.attendanceApi.query({
        pageIndex: 0,
        pageSize: 31,
        filters: { employeeId: params.id, dateFrom: params.from, dateTo: params.to },
        sort: { active: 'date', direction: 'desc' },
      }),
  });
  protected readonly monthStats = computed(() => {
    const items = safeValue(this.month)?.items ?? [];
    const worked = items.filter((r) => r.workedMinutes > 0);
    const avg = worked.length
      ? worked.reduce((sum, r) => sum + r.workedMinutes, 0) / worked.length / 60
      : null;
    return {
      present: items.filter((r) => r.status === 'Present' || r.status === 'Half Day').length,
      late: items.filter((r) => r.status === 'Late').length,
      absent: items.filter((r) => r.status === 'Absent').length,
      avgHours: avg === null ? '—' : `${avg.toFixed(1)} h`,
    };
  });

  protected readonly state = computed<DayState>(() => {
    const record = this.todayRecord();
    if (record?.status === 'On Leave') return 'leave';
    if (!record?.checkIn) return 'idle';
    return record.checkOut ? 'done' : 'working';
  });

  /**
   * Shift start / end and "now" on one minute axis. A night shift's end rolls into the next day,
   * and so does "now" once past midnight while the shift is still running.
   */
  private readonly axis = computed(() => {
    const s = this.shift();
    if (!s) return null;
    const start = timeToMinutes(s.startTime);
    let end = timeToMinutes(s.endTime);
    let now = this.nowMinutes();
    if (s.isNightShift && end <= start) {
      end += 1440;
      if (now < start && this.state() === 'working') now += 1440;
    }
    return { start, end, now };
  });

  protected readonly ring = computed<Ring>(() => {
    const s = this.shift();
    const record = this.todayRecord();
    const off = this.dayOff();
    const axis = this.axis();
    switch (this.state()) {
      case 'leave':
        return { label: 'On leave', value: '—', sub: 'Approved leave', progress: 0 };
      case 'done':
        return {
          label: 'Worked',
          value: formatDuration(record?.workedMinutes ?? 0),
          sub: s?.breakMinutes ? `After ${s.breakMinutes} min break` : `Out at ${record?.checkOut}`,
          progress: 1,
        };
      case 'working': {
        const checkIn = record?.checkIn ?? this.clockHm();
        const soFar = minutesBetween(checkIn, this.clockHm());
        if (s && !off) {
          const total = Math.max(1, minutesBetween(checkIn, s.endTime));
          const toGo = total - soFar;
          return {
            label: 'Worked so far',
            value: formatDuration(soFar),
            sub: toGo > 0 ? `${formatDuration(toGo)} to go` : 'Shift has ended',
            progress: Math.min(1, soFar / total),
          };
        }
        return {
          label: 'Worked so far',
          value: formatDuration(soFar),
          sub: `Since ${checkIn}`,
          progress: Math.min(1, soFar / DEFAULT_DAY_MINUTES),
        };
      }
      default: {
        if (off) {
          return {
            label: off.status === 'Holiday' ? 'Holiday' : 'Day off',
            value: '—',
            sub: off.holiday?.name ?? 'No shift today',
            progress: 0,
          };
        }
        if (!s || !axis) {
          return { label: 'No shift', value: '—', sub: 'None assigned', progress: 0 };
        }
        if (axis.now < axis.start) {
          return {
            label: 'Shift starts',
            value: `in ${formatDuration(axis.start - axis.now)}`,
            sub: `at ${s.startTime}`,
            progress: 0,
          };
        }
        if (axis.now <= axis.start + s.graceMinutes) {
          return {
            label: 'Shift started',
            value: `${formatDuration(axis.now - axis.start)} ago`,
            sub: `On time until ${this.graceEnd()}`,
            progress: 0,
          };
        }
        return {
          label: 'Late by',
          value: formatDuration(axis.now - axis.start),
          sub: `Shift started ${s.startTime}`,
          progress: 0,
        };
      }
    }
  });
  protected readonly ringCircumference = 2 * Math.PI * RING_RADIUS;
  protected readonly ringOffset = computed(
    () => this.ringCircumference * (1 - this.ring().progress),
  );

  /** The one big button: Check in → Check out → Done for today. */
  protected readonly action = computed<Action>(() => {
    if (this.busy())
      return { label: 'Saving…', icon: 'hourglass_top', kind: null, variant: 'idle' };
    switch (this.state()) {
      case 'leave':
        return { label: 'On leave today', icon: 'beach_access', kind: null, variant: 'idle' };
      case 'working':
        return { label: 'Check out', icon: 'logout', kind: 'out', variant: 'out' };
      case 'done':
        return { label: 'Done for today', icon: 'task_alt', kind: null, variant: 'idle' };
      default:
        return {
          label: this.dayOff() ? 'Check in anyway' : 'Check in',
          icon: 'login',
          kind: this.mobileOnly() ? null : 'in',
          variant: this.mobileOnly() ? 'idle' : 'in',
        };
    }
  });

  /** Advice beside the button. */
  protected readonly hint = computed(() => {
    const s = this.shift();
    const record = this.todayRecord();
    const off = this.dayOff();
    const axis = this.axis();
    switch (this.state()) {
      case 'leave':
        return 'You are on approved leave today, so punching is turned off.';
      case 'done':
        return `You checked out at ${record?.checkOut}. See you on your next shift.`;
      case 'working': {
        const how = off
          ? 'recorded as Present'
          : (record?.lateMinutes ?? 0) > 0
            ? `late by ${formatDuration(record?.lateMinutes ?? 0)}`
            : 'on time';
        return `Checked in at ${record?.checkIn} · ${how}. Check out when you leave.`;
      }
      default:
        if (this.mobileOnly()) {
          return 'Check-in at your branch needs the mobile app, because your location is checked.';
        }
        if (off) {
          return "Today isn't on your schedule. If you work anyway, it's recorded as Present with no late minutes.";
        }
        if (!s || !axis) return 'No shift is assigned, so no late minutes are counted.';
        if (axis.now <= axis.start + s.graceMinutes) {
          return `Check in before ${this.graceEnd()} to be on time.`;
        }
        return `Checking in now will be marked Late by ${formatDuration(axis.now - axis.start)}.`;
    }
  });

  /** Badge on the "Today" card. */
  protected readonly todayBadge = computed<{ label: string; tone: BadgeTone }>(() => {
    const record = this.todayRecord();
    switch (this.state()) {
      case 'leave':
        return { label: 'On leave', tone: 'info' };
      case 'done':
        return {
          label: record?.status ?? 'Present',
          tone: record?.status === 'Present' ? 'success' : 'warning',
        };
      case 'working':
        return (record?.lateMinutes ?? 0) > 0
          ? { label: 'Checked in late', tone: 'warning' }
          : { label: 'Checked in', tone: 'success' };
      default:
        return this.dayOff()
          ? { label: 'Day off', tone: 'info' }
          : { label: 'Not checked in', tone: 'neutral' };
    }
  });

  /** Shift starts → You checked in → Shift ends → You checked out. */
  protected readonly steps = computed<Step[]>(() => {
    const s = this.shift();
    const record = this.todayRecord();
    const off = this.dayOff();
    const axis = this.axis();
    const state = this.state();
    const scheduled = !!s && !off;
    const late = (record?.lateMinutes ?? 0) > 0;
    return [
      {
        label: 'Shift starts',
        time: scheduled ? s.startTime : '—',
        sub: off ? (off.holiday?.name ?? 'Not a scheduled day') : (s?.name ?? 'No shift assigned'),
        done: scheduled && !!axis && (axis.now >= axis.start || state !== 'idle'),
        current: false,
        late: false,
      },
      {
        label: 'You checked in',
        time: record?.checkIn ?? '—',
        sub: record?.checkIn
          ? late
            ? `Late by ${formatDuration(record.lateMinutes)}`
            : off
              ? 'Recorded as Present'
              : 'On time'
          : state === 'leave'
            ? 'On leave'
            : 'Waiting',
        done: !!record?.checkIn,
        current: state === 'idle',
        late,
      },
      {
        label: 'Shift ends',
        time: scheduled ? s.endTime : '—',
        sub: 'Expected end',
        done:
          scheduled &&
          (state === 'done' || (!!axis && state === 'working' && axis.now >= axis.end)),
        current: false,
        late: false,
      },
      {
        label: 'You checked out',
        time: record?.checkOut ?? '—',
        sub: record?.checkOut
          ? `Worked ${formatDuration(record.workedMinutes)}`
          : record?.checkIn
            ? 'Still at work'
            : '—',
        done: !!record?.checkOut,
        current: state === 'working',
        late: false,
      },
    ];
  });

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 1000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  protected selectEmployee(id: number): void {
    this.employeeId.set(id);
  }

  protected punch(): void {
    const kind = this.action().kind;
    if (this.busy() || !kind) {
      return; // prevent double submission
    }
    const time = this.clockHm();
    this.busy.set(true);
    const request = { employeeId: this.employeeId(), date: this.today(), time, kind };
    this.position()
      .pipe(switchMap((location) => this.attendanceApi.punch({ ...request, location })))
      .subscribe({
        next: (record) => {
          this.busy.set(false);
          const name = this.employee()?.displayName ?? 'Employee';
          const off = this.dayOff();
          const note =
            record.status === 'Late'
              ? ` — marked late (${record.lateMinutes} min)`
              : off
                ? ` — worked on a ${off.status.toLowerCase()}, recorded as Present`
                : '';
          this.toast.success(
            kind === 'in'
              ? `${name} checked in at ${time}${note}.`
              : `${name} checked out at ${time}. Worked ${formatDuration(record.workedMinutes)}.`,
          );
          this.recent.reload();
          this.month.reload();
          if (kind === 'out') this.offerOvertime(record);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.toast.error(error);
        },
      });
  }

  /** Right after a check-out past the shift end: offers the request, filled in. */
  private offerOvertime(record: AttendanceRecord): void {
    const shift = safeValue(this.people)?.shifts.find((s) => s.id === record.shiftId);
    this.overtimePrompt
      .missing(
        [{ ...record, shiftStart: shift?.startTime ?? null, shiftEnd: shift?.endTime ?? null }],
        'promptAfterCheckOut',
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((missing) => {
        const suggestion = missing.get(record.id);
        if (suggestion) this.requestOvertime(suggestion);
      });
  }

  protected requestOvertime(suggestion: OvertimeSuggestion): void {
    const name = this.employee()?.displayName ?? 'Employee';
    this.overtimePrompt
      .request(suggestion, name, this.shift())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (!saved) return;
        this.toast.success(`Overtime of ${formatDuration(saved.minutes)} requested.`);
        this.overtime.reload();
      });
  }

  /** The browser's position where the branch checks it; the user is not asked anywhere else. */
  private position(): Observable<PunchPosition | null> {
    return this.locationMode() === 'Off' ? of(null) : from(this.geolocation.current());
  }

  protected duration(minutes: number): string {
    return minutes > 0 ? formatDuration(minutes) : '—';
  }
}
