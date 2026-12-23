import { DatePipe } from '@angular/common';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import {
  ScheduleCell,
  ScheduleHoliday,
  ScheduleRow,
  ScheduleShift,
  WorkSchedule,
} from '../../../core/models/attendance.models';
import { WorkScheduleDataService } from '../../../core/services/data/attendance-data.services';
import { PrintService } from '../../../core/services/print.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { PrintHeaderComponent } from '../../../shared/components/print/print-header.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { addDays, dayOfWeek, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService, options } from '../../organization/organization-lookups';

/** Monday of the week containing `date`. */
export function mondayOf(date: string): string {
  return addDays(date, -((dayOfWeek(date) + 6) % 7));
}

export type ScheduleGrouping = 'department' | 'branch' | 'none';

const GROUP_OPTIONS: readonly { value: ScheduleGrouping; label: string }[] = [
  { value: 'department', label: 'Department' },
  { value: 'branch', label: 'Branch' },
  { value: 'none', label: 'None' },
];

export interface ScheduleGroup {
  key: string;
  /** Null when not grouped: the rows run without a heading. */
  title: string | null;
  rows: ScheduleRow[];
}

/** Splits the rows into headed groups (by department or branch name), keeping the row order inside. */
export function groupScheduleRows(rows: ScheduleRow[], by: ScheduleGrouping): ScheduleGroup[] {
  if (by === 'none') return [{ key: 'all', title: null, rows }];
  const groups = new Map<string, ScheduleGroup>();
  for (const row of rows) {
    const title = by === 'department' ? row.department : row.branch;
    const key = `${by}:${by === 'department' ? row.departmentId : row.branchId}`;
    const group = groups.get(key) ?? { key, title, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
}

/**
 * Weekly roster: one row per employee, one cell per day (shift hours, day off, holiday, approved
 * leave or no shift). The shift is looked up day by day, so a row can change shift during the week.
 */
@Component({
  selector: 'app-work-schedules',
  imports: [
    AvatarComponent,
    DatePipe,
    EmptyStateComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    MatTooltipModule,
    PageHeaderComponent,
    RefreshButtonComponent,
    PrintHeaderComponent,
    RouterLink,
    SearchFieldComponent,
  ],
  templateUrl: './work-schedules.component.html',
  styleUrl: './work-schedules.component.scss',
})
export class WorkSchedulesComponent {
  private readonly scheduleApi = inject(WorkScheduleDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly printer = inject(PrintService);
  private readonly injector = inject(Injector);

  protected readonly today = todayIso();
  protected readonly weekStart = signal(mondayOf(todayIso()));
  protected readonly companyId = signal<number | null>(null);
  protected readonly departmentId = signal<number | null>(null);
  protected readonly branchId = signal<number | null>(null);
  protected readonly search = signal('');
  protected readonly groupBy = signal<ScheduleGrouping>('department');
  protected readonly groupOptions = GROUP_OPTIONS;
  /** True while the print-only heading is shown (between Print and the end of the browser dialog). */
  protected readonly printing = signal(false);

  constructor() {
    this.printer.afterPrint$.pipe(takeUntilDestroyed()).subscribe(() => this.printing.set(false));
  }

  private readonly lookups = rxResource({ stream: () => this.lookupService.organization() });
  protected readonly companyOptions = computed(() =>
    options(safeValue(this.lookups)?.companies ?? [], (c) => c.name),
  );
  /** Departments and branches of the chosen company (all of them when none is chosen). */
  protected readonly departmentOptions = computed(() =>
    options(this.ofCompany(safeValue(this.lookups)?.departments ?? []), (d) => d.name),
  );
  protected readonly branchOptions = computed(() =>
    options(this.ofCompany(safeValue(this.lookups)?.branches ?? []), (b) => b.name),
  );

  private ofCompany<T extends { companyId: number }>(items: readonly T[]): T[] {
    const companyId = this.companyId();
    return companyId === null ? [...items] : items.filter((i) => i.companyId === companyId);
  }

  /** Choosing a company drops a department or branch that belongs to another one. */
  protected setCompany(companyId: number | null): void {
    this.companyId.set(companyId);
    const lookups = safeValue(this.lookups);
    const other = (id: number | null, items: readonly { id: number; companyId: number }[]) =>
      companyId !== null && id !== null && items.find((i) => i.id === id)?.companyId !== companyId;
    if (other(this.departmentId(), lookups?.departments ?? [])) this.departmentId.set(null);
    if (other(this.branchId(), lookups?.branches ?? [])) this.branchId.set(null);
  }

  protected readonly schedule = rxResource({
    params: () => ({
      weekStart: this.weekStart(),
      companyId: this.companyId(),
      departmentId: this.departmentId(),
      branchId: this.branchId(),
    }),
    stream: ({ params }) => this.scheduleApi.getWeek(params),
  });
  /** Keeps the previous week on screen while the next one loads (no flash). */
  protected readonly data = linkedSignal<WorkSchedule | undefined, WorkSchedule | undefined>({
    source: () => safeValue(this.schedule),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly weekEnd = computed(() => addDays(this.weekStart(), 6));
  protected readonly isThisWeek = computed(() => this.weekStart() === mondayOf(this.today));

  protected readonly shiftById = computed(
    () => new Map<number, ScheduleShift>((this.data()?.shifts ?? []).map((s) => [s.id, s])),
  );
  /** The week's holidays by date. A date may hold several (one per company). */
  private readonly holidaysByDate = computed(() => {
    const map = new Map<string, ScheduleHoliday[]>();
    for (const h of this.data()?.holidays ?? []) map.set(h.date, [...(map.get(h.date) ?? []), h]);
    return map;
  });
  /**
   * Column header note per date: the names of the holidays the listed employees have that day (a
   * company holiday only shows on rows of that company's employees), or every holiday of the date
   * when no row is listed.
   */
  protected readonly holidayNoteByDate = computed(() => {
    const notes = new Map<string, string>();
    const rows = this.rows();
    for (const [date, holidays] of this.holidaysByDate()) {
      const shown = new Set(
        rows.flatMap((r) =>
          r.cells.filter((c) => c.date === date && c.kind === 'Holiday').map((c) => c.label),
        ),
      );
      const names = rows.length
        ? holidays.map((h) => h.name).filter((n) => shown.has(n))
        : holidays.map((h) => h.name);
      if (names.length) notes.set(date, [...new Set(names)].join(', '));
    }
    return notes;
  });

  /** Rows after the name / code search (the server applies department and branch). */
  protected readonly rows = computed(() => {
    const rows = this.data()?.rows ?? [];
    const term = this.search().trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(term) || r.employeeCode.toLowerCase().includes(term),
    );
  });
  protected readonly groups = computed(() => groupScheduleRows(this.rows(), this.groupBy()));

  protected readonly stats = computed(() => {
    let shifts = 0;
    let holidays = 0;
    let leave = 0;
    let multi = 0;
    for (const row of this.rows()) {
      if (row.shiftIds.length > 1) multi++;
      for (const cell of row.cells) {
        if (cell.kind === 'Shift') shifts++;
        else if (cell.kind === 'Holiday') holidays++;
        else if (cell.kind === 'Leave') leave++;
      }
    }
    return { shifts, holidays, leave, multi };
  });

  /** People working each day of the week (Shift cells), for the footer row. */
  protected readonly workingByDay = computed(() => {
    const rows = this.rows();
    return (this.data()?.days ?? []).map((date, i) => {
      const count = rows.filter((r) => r.cells[i]?.kind === 'Shift').length;
      return { date, count, percent: rows.length ? Math.round((count / rows.length) * 100) : 0 };
    });
  });

  protected readonly filterSummary = computed(() => {
    const parts: string[] = [];
    const company = this.companyOptions().find((o) => o.value === this.companyId());
    if (company) parts.push(`Company: ${company.label}`);
    const department = this.departmentOptions().find((o) => o.value === this.departmentId());
    const branch = this.branchOptions().find((o) => o.value === this.branchId());
    if (department) parts.push(`Department: ${department.label}`);
    if (branch) parts.push(`Branch: ${branch.label}`);
    if (this.search().trim()) parts.push(`Search: ${this.search().trim()}`);
    return parts.join(' · ');
  });

  /** Second line under the name: whatever the grouping does not already say. */
  protected subtitle(row: ScheduleRow): string {
    switch (this.groupBy()) {
      case 'department':
        return row.branch;
      case 'branch':
        return row.department;
      default:
        return `${row.department} · ${row.branch}`;
    }
  }

  /** "09:00 – 18:00" from the shift, or the server's label when the shift is unknown. */
  protected shiftTimes(cell: ScheduleCell): string {
    const shift = cell.shiftId === null ? undefined : this.shiftById().get(cell.shiftId);
    return shift ? `${shift.startTime} – ${shift.endTime}` : cell.label;
  }

  /** "Public holiday" / "Company holiday". */
  protected holidayKind(cell: ScheduleCell): string {
    const holiday = this.holidaysByDate()
      .get(cell.date)
      ?.find((h) => h.name === cell.label);
    return holiday?.type === 'Company' ? 'Company holiday' : 'Public holiday';
  }

  protected shiftsOf(row: ScheduleRow): ScheduleShift[] {
    const byId = this.shiftById();
    return row.shiftIds.map((id) => byId.get(id)).filter((s) => s !== undefined);
  }

  protected shiftNames(row: ScheduleRow): string {
    return this.shiftsOf(row)
      .map((s) => s.name)
      .join(', ');
  }

  protected shiftWeek(weeks: number): void {
    this.weekStart.set(addDays(this.weekStart(), weeks * 7));
  }

  protected goToThisWeek(): void {
    this.weekStart.set(mondayOf(this.today));
  }

  protected clearFilters(): void {
    this.companyId.set(null);
    this.departmentId.set(null);
    this.branchId.set(null);
    this.search.set('');
  }

  protected print(): void {
    this.printing.set(true);
    afterNextRender(() => this.printer.print(), { injector: this.injector });
  }
}
