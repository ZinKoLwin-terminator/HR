import { DecimalPipe, TitleCasePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  Observable,
  catchError,
  concatMap,
  forkJoin,
  from,
  map,
  of,
  switchMap,
  toArray,
} from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { EmployeeLookupItem } from '../../../core/models/employee.models';
import {
  BulkAssignKpiRequest,
  BulkSkippedEmployee,
  EvaluationPeriod,
  KpiCategoryOption,
  KpiTemplate,
  Scorecard,
} from '../../../core/models/kpi.models';
import { EmployeeLookupDataService } from '../../../core/services/data/employee-data.service';
import {
  EvaluationPeriodDataService,
  KpiCategoryDataService,
  KpiTemplateDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { KPI_WEIGHT_TOTAL } from '../../../core/utilities/kpi-calculation';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import {
  AssignmentRow,
  assignmentTotal,
  rowError,
  rowFromTemplate,
  templateFitsDepartment,
  toItemInputs,
  validateAssignmentRows,
} from '../shared/assignment-rows';
import { EmployeePickerComponent } from '../shared/employee-picker.component';
import { firstName, howScored, itemTarget } from './assignment-view';

export interface AssignKpisDialogData {
  /** The period to start on (the one the list shows), when it accepts new KPIs. */
  periodId?: number | null;
}

/** What the dialog closes with once something was assigned. */
export interface AssignOutcome {
  message: string;
  periodId: number;
}

export type AssignMode = 'one' | 'department' | 'branch' | 'position';
/** The modes that assign to a group of people. */
export type GroupMode = Exclude<AssignMode, 'one'>;

/** The group modes, in the order of the "Who" buttons, with what a group is called. */
export const GROUP_MODES: readonly {
  mode: GroupMode;
  /** The button's accessible name. */
  label: string;
  /** The button's text, short enough for the four buttons to fit on one line. */
  short: string;
  noun: string;
}[] = [
  {
    mode: 'department',
    label: 'Everyone in a department',
    short: 'Department',
    noun: 'department',
  },
  { mode: 'branch', label: 'Everyone in a branch', short: 'Branch', noun: 'branch' },
  { mode: 'position', label: 'Everyone in a position', short: 'Position', noun: 'position' },
];

/** A department, branch or position to pick, with how many current people it has (null when unknown). */
export interface GroupChip {
  id: number;
  name: string;
  /** Tells it apart from a same-named one (a position's department). */
  meta: string | null;
  count: number | null;
}

/** One person of the chosen group; `taken` when they already have a scorecard in the period. */
export interface DepartmentMember {
  employee: EmployeeLookupItem;
  taken: Scorecard | null;
}

/** The API's largest page, for reading the people and the period's scorecards. */
const PAGE = 200;

/** Periods that accept new KPIs (Draft or Active), newest first. */
export function assignablePeriods(periods: readonly EvaluationPeriod[]): EvaluationPeriod[] {
  return periods
    .filter((p) => p.status === 'Draft' || p.status === 'Active')
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id - a.id);
}

/** True when the people carry their branch, department and position ids (an older server sends names only). */
export function groupIdsKnown(employees: readonly EmployeeLookupItem[]): boolean {
  return employees.every(
    (e) =>
      typeof e.branchId === 'number' &&
      typeof e.departmentId === 'number' &&
      typeof e.positionId === 'number',
  );
}

/** The id of the group an employee is in for a mode. */
export function groupIdOf(employee: EmployeeLookupItem, mode: GroupMode): number {
  return mode === 'department'
    ? employee.departmentId
    : mode === 'branch'
      ? employee.branchId
      : employee.positionId;
}

/** The people of a group, each with their scorecard; those who already have one come last. */
export function groupMembers(
  employees: readonly EmployeeLookupItem[],
  inGroup: (employee: EmployeeLookupItem) => boolean,
  scorecards: ReadonlyMap<number, Scorecard>,
): DepartmentMember[] {
  return employees
    .filter(inGroup)
    .map((employee) => ({ employee, taken: scorecards.get(employee.id) ?? null }))
    .sort(
      (a, b) =>
        Number(!!a.taken) - Number(!!b.taken) ||
        a.employee.displayName.localeCompare(b.employee.displayName),
    );
}

/** "Andrew, Ei, Min" — at most `max` first names, then "and N more". */
export function namesList(names: readonly string[], max = 3): string {
  const firsts = names.map(firstName);
  return firsts.length <= max
    ? firsts.join(', ')
    : `${firsts.slice(0, max).join(', ')} and ${firsts.length - max} more`;
}

/** The people of a department, by name (the lookup always carries the department name). */
export function departmentMembers(
  employees: readonly EmployeeLookupItem[],
  departmentName: string,
  scorecards: ReadonlyMap<number, Scorecard>,
): DepartmentMember[] {
  return groupMembers(employees, (e) => e.departmentName === departmentName, scorecards);
}

/** The bulk request: the new people by id when they are known, else the whole group as a filter. */
export function groupRequest(
  periodId: number,
  mode: GroupMode,
  groupId: number,
  members: readonly DepartmentMember[] | null,
  rows: readonly AssignmentRow[],
): BulkAssignKpiRequest {
  const items = toItemInputs(rows);
  if (members === null) {
    return mode === 'department'
      ? { periodId, departmentId: groupId, items }
      : mode === 'branch'
        ? { periodId, branchId: groupId, items }
        : { periodId, positionId: groupId, items };
  }
  return {
    periodId,
    employeeIds: members.filter((m) => !m.taken).map((m) => m.employee.id),
    items,
  };
}

/** {@link groupRequest} for a department. */
export function departmentRequest(
  periodId: number,
  departmentId: number,
  members: readonly DepartmentMember[] | null,
  rows: readonly AssignmentRow[],
): BulkAssignKpiRequest {
  return groupRequest(periodId, 'department', departmentId, members, rows);
}

/** Keeps the errors that are not about one KPI row (`items[i].*`). */
const withoutRowErrors = (errors: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(errors).filter(([key]) => !key.startsWith('items')));

/**
 * Assigns KPIs for one period to one employee or to everyone in a department, branch or position,
 * and can finalize the plans straight away when the weights add up to exactly 100%. In a group,
 * people who already
 * have a scorecard for the period are shown struck through and skipped; the others each get their
 * own scorecard. Closes with an {@link AssignOutcome}; when the server skipped someone the dialog
 * first shows who and why.
 */
@Component({
  selector: 'app-assign-kpis-dialog',
  imports: [
    DecimalPipe,
    EmployeePickerComponent,
    MatButtonModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    TitleCasePipe,
  ],
  templateUrl: './assign-kpis-dialog.component.html',
  styleUrl: './assign-kpis-dialog.component.scss',
})
export class AssignKpisDialogComponent {
  private readonly data = inject<AssignKpisDialogData | null>(MAT_DIALOG_DATA, { optional: true });
  protected readonly dialogRef =
    inject<MatDialogRef<AssignKpisDialogComponent, AssignOutcome | undefined>>(MatDialogRef);
  private readonly scorecards = inject(ScorecardDataService);
  private readonly templatesApi = inject(KpiTemplateDataService);
  private readonly categoriesApi = inject(KpiCategoryDataService);
  private readonly periodsApi = inject(EvaluationPeriodDataService);
  private readonly employeesApi = inject(EmployeeLookupDataService);
  private readonly lookupService = inject(OrganizationLookupService);

  protected readonly lookups = rxResource({
    stream: () =>
      forkJoin({
        templates: this.templatesApi.getAll(),
        periods: this.periodsApi.getAll(),
        // Names only: without them the KPI rows show no category.
        categories: this.categoriesApi
          .options()
          .pipe(catchError(() => of([] as KpiCategoryOption[]))),
        // From the organization lookup: no organization:View needed, never fails.
        organization: this.lookupService.organization(),
        // Null when the people cannot be read: a department is then sent as a filter.
        employees: this.allEmployees().pipe(catchError(() => of(null))),
      }),
  });
  protected readonly lookupError = computed(() =>
    errorMessage(this.lookups.error(), 'The periods and KPI templates could not be loaded.'),
  );

  protected readonly periods = computed(() =>
    assignablePeriods(safeValue(this.lookups)?.periods ?? []),
  );
  protected readonly periodId = linkedSignal<EvaluationPeriod[], number | null>({
    source: () => this.periods(),
    computation: (periods, previous) => {
      const keep = previous?.value ?? this.data?.periodId ?? null;
      if (keep !== null && periods.some((p) => p.id === keep)) return keep;
      return (periods.find((p) => p.status === 'Active') ?? periods[0])?.id ?? null;
    },
  });
  protected readonly period = computed(
    () => this.periods().find((p) => p.id === this.periodId()) ?? null,
  );

  /** The period's scorecards by employee (null while unknown). */
  private readonly periodCards = rxResource({
    params: () => this.periodId() ?? undefined,
    stream: ({ params }) =>
      this.allScorecards(params).pipe(
        map((cards) => new Map(cards.map((c) => [c.employeeId, c]))),
        catchError(() => of(null)),
      ),
  });
  private readonly cardsByEmployee = computed(() => safeValue(this.periodCards) ?? null);

  protected readonly mode = signal<AssignMode>('one');
  protected readonly employee = signal<EmployeeLookupItem | null>(null);
  /** The chosen department, branch or position; cleared when the mode changes. */
  protected readonly groupId = linkedSignal<AssignMode, number | null>({
    source: () => this.mode(),
    computation: () => null,
  });
  protected readonly groupModes = GROUP_MODES;
  protected readonly finalize = signal(true);
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** Field errors (local checks and the server's). Changing who or when clears them. */
  protected readonly errors = linkedSignal<unknown, Record<string, string>>({
    source: () => [this.periodId(), this.mode(), this.employee(), this.groupId()],
    computation: () => ({}),
  });
  /** People the server skipped, shown before closing. */
  protected readonly skipped = signal<{
    outcome: AssignOutcome;
    skipped: BulkSkippedEmployee[];
  } | null>(null);

  private readonly organization = computed(() => safeValue(this.lookups)?.organization ?? null);
  private readonly departmentNames = computed(
    () => new Map((this.organization()?.departments ?? []).map((d) => [d.id, d.name])),
  );
  protected readonly employeesKnown = computed(() => !!safeValue(this.lookups)?.employees);
  /** The people, when they are known and carry their group ids (else a group is sent as a filter). */
  private readonly groupedEmployees = computed(() => {
    const employees = safeValue(this.lookups)?.employees;
    return employees && groupIdsKnown(employees) ? employees : null;
  });

  /** The chosen group mode, or null for one employee. */
  protected readonly groupMode = computed<GroupMode | null>(() => {
    const mode = this.mode();
    return mode === 'one' ? null : mode;
  });
  /** What a group of the mode is called: "department", "branch" or "position". */
  protected readonly groupNoun = computed(
    () => GROUP_MODES.find((g) => g.mode === this.groupMode())?.noun ?? 'department',
  );

  /** Every department, branch or position of the mode, with how many people each has. */
  private readonly groupOptions = computed<GroupChip[]>(() => {
    const org = this.organization();
    const mode = this.groupMode();
    if (!org || mode === null) return [];
    const employees = safeValue(this.lookups)?.employees ?? null;
    const grouped = this.groupedEmployees();
    const counts = new Map<number | string, number>();
    const bump = (key: number | string) => counts.set(key, (counts.get(key) ?? 0) + 1);
    if (grouped) grouped.forEach((e) => bump(groupIdOf(e, mode)));
    else if (employees && mode === 'department') employees.forEach((e) => bump(e.departmentName));
    const countOf = (id: number, name: string): number | null => {
      if (grouped) return counts.get(id) ?? 0;
      if (employees && mode === 'department') return counts.get(name) ?? 0;
      return null;
    };

    if (mode === 'department') {
      return org.departments.map((d) => ({
        id: d.id,
        name: d.name,
        meta: null,
        count: countOf(d.id, d.name),
      }));
    }
    if (mode === 'branch') {
      return org.branches
        .filter((b) => grouped || b.status === 'Active')
        .map((b) => ({ id: b.id, name: b.name, meta: null, count: countOf(b.id, b.name) }));
    }
    const titles = new Map<string, number>();
    org.positions.forEach((p) => titles.set(p.title, (titles.get(p.title) ?? 0) + 1));
    return org.positions
      .filter((p) => grouped || p.status === 'Active')
      .map((p) => ({
        id: p.id,
        name: p.title,
        // Two positions of the same title are told apart by their department.
        meta:
          (titles.get(p.title) ?? 0) > 1
            ? (this.departmentNames().get(p.departmentId) ?? null)
            : null,
        count: countOf(p.id, p.title),
      }));
  });

  /** The chips of the mode: only groups with people (when known), by name. */
  protected readonly groupChips = computed(() =>
    this.groupOptions()
      .filter((g) => g.count === null || g.count > 0)
      .sort((a, b) => a.name.localeCompare(b.name) || (a.meta ?? '').localeCompare(b.meta ?? '')),
  );
  /** The chosen group's name (a position's with its department when the title repeats). */
  protected readonly groupName = computed(() => {
    const id = this.groupId();
    const g = id === null ? undefined : this.groupOptions().find((o) => o.id === id);
    return g ? (g.meta ? `${g.name} (${g.meta})` : g.name) : null;
  });

  /** The chosen group's people (null when the people are unknown). */
  protected readonly members = computed<DepartmentMember[] | null>(() => {
    const mode = this.groupMode();
    const id = this.groupId();
    if (mode === null || id === null) return null;
    const cards = this.cardsByEmployee() ?? new Map<number, Scorecard>();
    const grouped = this.groupedEmployees();
    if (grouped) return groupMembers(grouped, (e) => groupIdOf(e, mode) === id, cards);
    const employees = safeValue(this.lookups)?.employees;
    const name = this.groupName();
    // An older server sends department names only: a department can still be listed by name.
    if (employees && mode === 'department' && name !== null) {
      return departmentMembers(employees, name, cards);
    }
    return null;
  });
  protected readonly newMembers = computed(() => (this.members() ?? []).filter((m) => !m.taken));
  protected readonly takenMembers = computed(() => (this.members() ?? []).filter((m) => m.taken));
  /** "14 people · 4 already have a scorecard and are skipped", or null when the people are unknown. */
  protected readonly groupCount = computed(() => {
    const list = this.members();
    if (list === null) return null;
    const taken = this.takenMembers().length;
    const people = `${list.length} ${list.length === 1 ? 'person' : 'people'}`;
    return taken > 0 ? `${people} · ${taken} already have a scorecard and are skipped` : people;
  });

  /** The one employee's scorecard in the period, if they have one. */
  protected readonly existing = computed(() => {
    const e = this.employee();
    return e && this.mode() === 'one' ? (this.cardsByEmployee()?.get(e.id) ?? null) : null;
  });
  /** Their scorecard is past Planning: nothing can be added to it. */
  protected readonly blocked = computed(() => {
    const card = this.existing();
    return !!card && card.status !== 'Planning';
  });

  /**
   * The department the KPIs are for (by name), or null: the employee's, the chosen department, or
   * the chosen position's. A branch spans departments, so it gets only the every-department KPIs.
   */
  private readonly targetDepartment = computed(() => {
    const mode = this.mode();
    if (mode === 'one') return this.employee()?.departmentName ?? null;
    const id = this.groupId();
    if (id === null || mode === 'branch') return null;
    const departmentId =
      mode === 'department'
        ? id
        : (this.organization()?.positions.find((p) => p.id === id)?.departmentId ?? null);
    return departmentId === null ? null : (this.departmentNames().get(departmentId) ?? null);
  });

  /** Active templates that fit the department. */
  protected readonly fittingTemplates = computed(() =>
    (safeValue(this.lookups)?.templates ?? []).filter(
      (t) =>
        t.status === 'Active' &&
        templateFitsDepartment(t, this.targetDepartment(), this.departmentNames()),
    ),
  );

  /** Chosen KPIs; one that stops fitting after the person or department changes is dropped. */
  protected readonly rows = linkedSignal<number[], AssignmentRow[]>({
    source: () => this.fittingTemplates().map((t) => t.id),
    computation: (ids, previous) =>
      (previous?.value ?? []).filter((r) => ids.includes(r.templateId)),
  });

  /** The KPIs already on the person's Planning scorecard: not offered again. */
  private readonly held = rxResource({
    params: () => {
      const card = this.existing();
      return card?.status === 'Planning' ? card.id : undefined;
    },
    stream: ({ params }) =>
      this.scorecards.getById(params).pipe(
        map((card) => card.items.map((i) => i.templateId)),
        catchError(() => of([] as number[])),
      ),
  });
  private readonly heldIds = computed(() => (this.existing() ? (safeValue(this.held) ?? []) : []));
  /** Templates still to offer as "Add" chips. */
  protected readonly available = computed(() => {
    const taken = new Set([...this.heldIds(), ...this.rows().map((r) => r.templateId)]);
    return this.fittingTemplates().filter((t) => !taken.has(t.id));
  });

  private readonly existingWeight = computed(() => this.existing()?.totalWeight ?? 0);
  protected readonly total = computed(() => assignmentTotal(this.rows(), this.existingWeight()));
  protected readonly complete = computed(() => this.total() === KPI_WEIGHT_TOTAL);
  protected readonly over = computed(() => this.total() > KPI_WEIGHT_TOTAL);

  /** The total weight bar: what the scorecard holds, then one segment per chosen KPI. */
  protected readonly segments = computed(() => {
    const parts: { key: string; width: number; tone: number; label: string }[] = [];
    if (this.existingWeight() > 0) {
      parts.push({
        key: 'held',
        width: this.existingWeight(),
        tone: -1,
        label: 'Already on the scorecard',
      });
    }
    this.rows().forEach((r, i) =>
      parts.push({
        key: `row-${r.templateId}`,
        width: r.weight ?? 0,
        tone: i % 5,
        label: this.templateOf(r.templateId)?.name ?? '',
      }),
    );
    return parts;
  });

  protected readonly totalNote = computed(() => {
    const total = this.total();
    if (this.over()) return `${total}% is more than 100% — lower a weight.`;
    if (this.complete()) return 'Exactly 100% — the plans can be finalized.';
    return `${KPI_WEIGHT_TOTAL - total}% to go before the plans can be finalized.`;
  });

  /** How many people get KPIs. */
  protected readonly peopleCount = computed(() => {
    if (this.mode() === 'one') return this.employee() && !this.blocked() ? 1 : 0;
    return this.members() === null ? null : this.newMembers().length;
  });

  protected readonly submitLabel = computed(() => {
    if (this.mode() === 'one') {
      return this.existing()?.status === 'Planning' ? 'Add KPIs' : 'Assign KPIs';
    }
    const n = this.peopleCount();
    return n === null
      ? `Assign to the ${this.groupNoun()}`
      : `Assign to ${n} ${n === 1 ? 'person' : 'people'}`;
  });

  /** The "What happens" lines. */
  protected readonly outcomeLines = computed(() => {
    const lines: { kind: 'add' | 'skip' | 'then'; text: string }[] = [];
    const period = this.period()?.name ?? 'the period';
    if (this.mode() === 'one') {
      const e = this.employee();
      if (!e) return [{ kind: 'then' as const, text: 'Choose who the KPIs are for.' }];
      const card = this.existing();
      if (card && card.status !== 'Planning') {
        lines.push({
          kind: 'skip',
          text: `${e.displayName} already has a ${card.status} scorecard for ${period}; KPIs can only be added while it is in Planning.`,
        });
        return lines;
      }
      lines.push(
        card
          ? {
              kind: 'add',
              text: `KPIs added to ${firstName(e.displayName)}'s Planning scorecard in ${period} (${card.totalWeight}% already on it)`,
            }
          : { kind: 'add', text: `A new scorecard for ${e.displayName} in ${period}` },
      );
    } else {
      const name = this.groupName();
      if (name === null) return [{ kind: 'then' as const, text: `Choose a ${this.groupNoun()}.` }];
      const members = this.members();
      if (members === null) {
        lines.push({
          kind: 'add',
          text: `A scorecard in ${period} for everyone in ${name}; the server skips people who cannot get these KPIs`,
        });
      } else {
        const fresh = this.newMembers();
        lines.push({
          kind: 'add',
          text:
            fresh.length === 0
              ? `Nobody new: everyone in ${name} already has a scorecard`
              : `${fresh.length} new scorecard${fresh.length === 1 ? '' : 's'} in ${period}: ${namesList(fresh.map((m) => m.employee.displayName))}`,
        });
        const taken = this.takenMembers().length;
        if (taken > 0) {
          lines.push({
            kind: 'skip',
            text: `${taken} skipped — they already have a scorecard for this period`,
          });
        }
      }
    }
    lines.push({
      kind: 'then',
      text:
        this.finalize() && this.complete()
          ? 'Plans are finalized; employees can enter results'
          : 'Plans stay in Planning until they are finalized on each plan',
    });
    return lines;
  });

  protected readonly footer = computed(() => {
    const n = this.rows().length;
    return `${n} KPI${n === 1 ? '' : 's'} · ${this.total()}% · reviewer is each person's current manager`;
  });

  protected readonly rowsHint = computed(() => {
    const dept = this.targetDepartment();
    const scope = dept
      ? `Shows active templates for every department, plus ${dept} only ones.`
      : this.mode() === 'branch'
        ? 'A branch spans departments, so only templates for every department are shown.'
        : 'Shows active templates for every department; choose who to see department-only ones.';
    return `${scope} Weights start at the template default; targets can be changed per person on the plan.`;
  });

  // ---- Template helpers ---------------------------------------------------------------------

  protected templateOf(id: number): KpiTemplate | undefined {
    return safeValue(this.lookups)?.templates.find((t) => t.id === id);
  }

  protected scoringOf(t: KpiTemplate) {
    return howScored(t);
  }

  protected targetOf(t: KpiTemplate): string {
    return itemTarget({ ...t, target: t.defaultTarget });
  }

  protected categoryOf(t: KpiTemplate): string {
    return safeValue(this.lookups)?.categories.find((c) => c.id === t.categoryId)?.name ?? '';
  }

  protected error(index: number, field: string): string {
    return rowError(this.errors(), index, field);
  }

  // ---- Edits --------------------------------------------------------------------------------

  protected chooseMode(mode: AssignMode): void {
    this.mode.set(mode);
  }

  protected add(template: KpiTemplate): void {
    this.rows.update((rows) => [...rows, rowFromTemplate(template)]);
    this.clearRowErrors();
  }

  protected remove(index: number): void {
    this.rows.update((rows) => rows.filter((_, i) => i !== index));
    this.clearRowErrors();
  }

  protected setWeight(index: number, text: string): void {
    const value = text.trim() === '' ? null : Number(text);
    this.rows.update((rows) =>
      rows.map((row, i) =>
        i === index ? { ...row, weight: Number.isFinite(value) ? value : null } : row,
      ),
    );
    this.clearRowErrors();
  }

  /** Row indexes shift when a row is removed, so row errors are dropped on any row edit. */
  private clearRowErrors(): void {
    this.errors.update(withoutRowErrors);
    if (!this.saving()) this.formError.set('');
  }

  // ---- Submit -------------------------------------------------------------------------------

  protected submit(): void {
    if (this.saving()) return;
    const periodId = this.periodId();
    const rows = this.rows();
    const errors = validateAssignmentRows(
      rows,
      safeValue(this.lookups)?.templates ?? [],
      this.existingWeight(),
    );
    if (periodId === null) errors['periodId'] = 'Choose an evaluation period.';
    if (this.mode() === 'one' && !this.employee()) {
      errors['employeeId'] = 'Choose an employee from the list.';
    }
    if (this.groupMode() !== null) {
      if (this.groupId() === null) errors['who'] = `Choose a ${this.groupNoun()}.`;
      else if (this.peopleCount() === 0) {
        errors['who'] = `Everyone in ${this.groupName()} already has a scorecard for this period.`;
      }
    }
    this.errors.set(errors);
    if (Object.keys(errors).length > 0 || periodId === null || this.blocked()) {
      this.formError.set(
        this.blocked()
          ? 'This person cannot get more KPIs in this period.'
          : 'Please correct the highlighted fields.',
      );
      return;
    }

    this.formError.set('');
    this.saving.set(true);
    const finalize = this.finalize() && this.complete();
    const run =
      this.mode() === 'one'
        ? this.assignOne(periodId, finalize)
        : this.assignGroup(periodId, finalize);
    run.subscribe({
      next: ({ outcome, skipped }) => {
        this.saving.set(false);
        if (skipped.length > 0) this.skipped.set({ outcome, skipped });
        else this.dialogRef.close(outcome);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          this.errors.set(error.fieldErrors ?? {});
        } else {
          this.formError.set('The KPIs could not be assigned. Please try again.');
        }
      },
    });
  }

  private assignOne(
    periodId: number,
    finalize: boolean,
  ): Observable<{ outcome: AssignOutcome; skipped: BulkSkippedEmployee[] }> {
    const employee = this.employee()!;
    return this.scorecards
      .assign({ employeeId: employee.id, periodId, items: toItemInputs(this.rows()) })
      .pipe(
        switchMap((result) => {
          const card = result.scorecard;
          const base = result.created
            ? `Scorecard created for ${card.employeeCode} (${card.periodName}) with ${card.itemCount} KPI${card.itemCount === 1 ? '' : 's'}.`
            : `KPIs added to the scorecard of ${card.employeeCode} (${card.periodName}).`;
          if (!finalize) return of({ outcome: { message: base, periodId }, skipped: [] });
          return this.scorecards.finalizePlan(card.id, card.rowVersion).pipe(
            map(() => ({
              outcome: { message: `${base} The plan is finalized.`, periodId },
              skipped: [],
            })),
            // The scorecard exists either way; say the plan still needs finalizing.
            catchError((e: unknown) =>
              of({
                outcome: {
                  message: `${base} The plan could not be finalized: ${errorMessage(e)}`,
                  periodId,
                },
                skipped: [],
              }),
            ),
          );
        }),
      );
  }

  private assignGroup(
    periodId: number,
    finalize: boolean,
  ): Observable<{ outcome: AssignOutcome; skipped: BulkSkippedEmployee[] }> {
    const request = groupRequest(
      periodId,
      this.groupMode()!,
      this.groupId()!,
      this.members(),
      this.rows(),
    );
    return this.scorecards.bulkAssign(request).pipe(
      switchMap((result) => {
        const done = result.assigned.length;
        const base = `KPIs assigned to ${done} ${done === 1 ? 'person' : 'people'}.`;
        if (!finalize || done === 0) {
          return of({ outcome: { message: base, periodId }, skipped: result.skipped });
        }
        // One plan at a time, each with the row version it has now.
        return from(result.assigned).pipe(
          concatMap((a) =>
            this.scorecards.getById(a.scorecardId).pipe(
              switchMap((card) => this.scorecards.finalizePlan(card.id, card.rowVersion)),
              map(() => true),
              catchError(() => of(false)),
            ),
          ),
          toArray(),
          map((oks) => {
            const finalized = oks.filter(Boolean).length;
            const message =
              finalized === done
                ? `${base} Their plans are finalized.`
                : `${base} ${finalized} of ${done} plans were finalized; finish the others on their plan.`;
            return { outcome: { message, periodId }, skipped: result.skipped };
          }),
        );
      }),
    );
  }

  // ---- Reads --------------------------------------------------------------------------------

  /** Every current employee, page by page. */
  private allEmployees(): Observable<EmployeeLookupItem[]> {
    const page = (pageIndex: number) => this.employeesApi.query({ pageIndex, pageSize: PAGE });
    return page(0).pipe(
      switchMap((first) => {
        const pages = Math.ceil(first.total / PAGE);
        if (pages <= 1) return of(first.items);
        return forkJoin(Array.from({ length: pages - 1 }, (_, i) => page(i + 1))).pipe(
          map((rest) => [first.items, ...rest.map((r) => r.items)].flat()),
        );
      }),
    );
  }

  /** Every scorecard of a period, page by page. */
  private allScorecards(periodId: number): Observable<Scorecard[]> {
    const page = (pageIndex: number) =>
      this.scorecards.query({ pageIndex, pageSize: PAGE, filters: { periodId } });
    return page(0).pipe(
      switchMap((first) => {
        const pages = Math.ceil(first.total / PAGE);
        if (pages <= 1) return of(first.items);
        return forkJoin(Array.from({ length: pages - 1 }, (_, i) => page(i + 1))).pipe(
          map((rest) => [first.items, ...rest.map((r) => r.items)].flat()),
        );
      }),
    );
  }
}
