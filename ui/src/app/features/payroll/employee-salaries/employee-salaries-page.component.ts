import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { catchError, filter, of } from 'rxjs';
import { Employee, fullName } from '../../../core/models/employee.models';
import { JobGrade } from '../../../core/models/organization.models';
import { SalaryAssignment, SalaryStructure } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { JobGradeDataService } from '../../../core/services/data/organization-data.services';
import {
  SalaryAssignmentDataService,
  SalaryStructureDataService,
} from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { PrintService } from '../../../core/services/print.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ExcelActionsComponent } from '../../../shared/components/excel/excel-actions.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import {
  ListPagerComponent,
  pageSlice,
} from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrgLookups, OrganizationLookupService } from '../../organization/organization-lookups';
import {
  SalaryDetailsData,
  SalaryDetailsResult,
  EmployeeSalaryDetailsDialogComponent,
} from './employee-salary-details-dialog.component';
import {
  EmployeeSalaryFormDialogComponent,
  SalaryFormData,
  SalaryFormMode,
  SalaryPerson,
} from './employee-salary-form-dialog.component';
import {
  SalaryRow,
  amount,
  bandPosition,
  buildRows,
  compactAmount,
  dayMonth,
  inBand,
  percentText,
  relativeDate,
  salaryKpis,
} from './employee-salary-utils';

type Tab = 'Current' | 'Scheduled' | 'all';

/** Rows per page at first. */
const PAGE_SIZE = 10;

/** Employees that are still employed: payroll runs include them. */
function isEmployed(e: Employee): boolean {
  return !e.exitDate && e.employmentStatus !== 'Resigned' && e.employmentStatus !== 'Terminated';
}

const EMPTY_LOOKUPS: OrgLookups = {
  companies: [],
  branches: [],
  departments: [],
  sections: [],
  grades: [],
  positions: [],
  employees: [],
  employeeRecords: [],
};

/**
 * Employee salaries: one basic salary and structure per employee from a date. A later row revises
 * the salary from that day. Current, scheduled and past rows are told apart here, as in the API.
 */
@Component({
  selector: 'app-employee-salaries-page',
  host: { class: 'list-page' },
  imports: [
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    AvatarComponent,
    EmptyStateComponent,
    ExcelActionsComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    SearchFieldComponent,
  ],
  templateUrl: './employee-salaries-page.component.html',
  styleUrl: './employee-salaries-page.component.scss',
})
export class EmployeeSalariesPageComponent {
  private readonly api = inject(SalaryAssignmentDataService);
  private readonly structuresApi = inject(SalaryStructureDataService);
  private readonly gradesApi = inject(JobGradeDataService);
  private readonly lookupService = inject(OrganizationLookupService);
  private readonly permissions = inject(PermissionService);
  private readonly settings = inject(AppSettingsService);
  private readonly dialog = inject(MatDialog);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly printer = inject(PrintService);

  // UX only; the server enforces. Deleting needs payroll:Edit (the module has no Delete).
  protected readonly canCreate = computed(() => this.permissions.can('payroll:Create'));
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));

  protected readonly currency = this.settings.currencyCode;
  protected readonly today = todayIso();
  protected readonly tab = signal<Tab>('Current');
  protected readonly structureFilter = signal<number | null>(null);
  protected readonly search = signal('');
  protected readonly sortAsc = signal(false);
  protected readonly pageIndex = signal(0);
  protected readonly pageSize = signal(PAGE_SIZE);

  protected readonly assignments = rxResource({ stream: () => this.api.getAll() });

  private readonly structures = rxResource({
    stream: () => this.structuresApi.getAll().pipe(catchError(() => of([] as SalaryStructure[]))),
  });

  /** Names, positions and grades; empty lists when they cannot be read. */
  private readonly lookups = rxResource({
    stream: () => this.lookupService.load().pipe(catchError(() => of(EMPTY_LOOKUPS))),
  });

  /** Bands; without organization access the band bars are left out. */
  private readonly grades = rxResource({
    stream: () => this.gradesApi.getAll().pipe(catchError(() => of([] as JobGrade[]))),
  });

  private readonly structureList = computed(() =>
    [...(safeValue(this.structures) ?? [])].sort((a, b) => a.id - b.id),
  );

  protected readonly structureNames = computed(
    () => new Map(this.structureList().map((s) => [s.id, s.name])),
  );

  /** Tone of each structure's badge, by its place in the list. */
  private readonly structureTone = computed(
    () => new Map(this.structureList().map((s, i) => [s.id, i % 4])),
  );

  /** Everyone the user may see, with position and band. */
  protected readonly people = computed(() => {
    const l = safeValue(this.lookups) ?? EMPTY_LOOKUPS;
    const grades = new Map((safeValue(this.grades) ?? []).map((g) => [g.id, g]));
    const gradeRefs = new Map(l.grades.map((g) => [g.id, g]));
    const positions = new Map(l.positions.map((p) => [p.id, p.title]));
    const map = new Map<number, SalaryPerson>();
    for (const e of l.employeeRecords) {
      const grade = grades.get(e.jobGradeId);
      map.set(e.id, {
        id: e.id,
        name: fullName(e),
        code: e.employeeCode,
        position: positions.get(e.positionId) ?? '',
        photoUrl: e.photoUrl,
        gradeCode: grade?.code ?? gradeRefs.get(e.jobGradeId)?.code ?? '',
        bandMin: grade?.minSalary ?? null,
        bandMax: grade?.maxSalary ?? null,
      });
    }
    for (const ref of l.employees) {
      if (!map.has(ref.id)) {
        map.set(ref.id, {
          id: ref.id,
          name: ref.displayName,
          code: ref.employeeCode,
          position: '',
          photoUrl: null,
          gradeCode: '',
          bandMin: null,
          bandMax: null,
        });
      }
    }
    return map;
  });

  protected readonly rows = computed(() =>
    buildRows(safeValue(this.assignments) ?? [], this.today),
  );

  /**
   * Tiles count people still employed (payroll runs leave leavers out). Without employee records
   * (no employees:View) every visible row counts.
   */
  protected readonly kpis = computed(() => {
    const employed = this.employed();
    const ids = new Set(employed.map((e) => e.id));
    const rows = employed.length
      ? this.rows().filter((r) => ids.has(r.assignment.employeeId))
      : this.rows();
    return salaryKpis(rows, this.today);
  });

  /** Employed people the user may see; the denominator of "with a salary". */
  private readonly employed = computed(() =>
    (safeValue(this.lookups)?.employeeRecords ?? []).filter(isEmployed),
  );

  protected readonly employedCount = computed(() => this.employed().length);

  /** Employed people without any salary row: the next payroll run leaves them out. */
  protected readonly missing = computed(() => {
    const withRow = new Set(this.rows().map((r) => r.assignment.employeeId));
    return this.employed()
      .filter((e) => !withRow.has(e.id))
      .map((e) => this.people().get(e.id)!)
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected readonly counts = computed(() => {
    const rows = this.rows();
    return {
      Current: rows.filter((r) => r.state === 'Current').length,
      Scheduled: rows.filter((r) => r.state === 'Scheduled').length,
      all: rows.length,
    };
  });

  protected readonly tabs: { value: Tab; label: string }[] = [
    { value: 'Current', label: 'Current' },
    { value: 'Scheduled', label: 'Scheduled' },
    { value: 'all', label: 'All history' },
  ];

  /** Structures that have rows, for the filter chips. */
  protected readonly structureChips = computed(() => {
    const used = new Set(this.rows().map((r) => r.assignment.structureId));
    return this.structureList().filter((s) => used.has(s.id));
  });

  protected readonly visible = computed(() => {
    const tab = this.tab();
    const structure = this.structureFilter();
    const term = this.search().trim().toLowerCase();
    const people = this.people();
    const sign = this.sortAsc() ? 1 : -1;
    return this.rows()
      .filter((r) => tab === 'all' || r.state === tab)
      .filter((r) => structure === null || r.assignment.structureId === structure)
      .filter((r) => {
        if (!term) return true;
        const p = people.get(r.assignment.employeeId);
        return [p?.name, p?.code, r.assignment.remarks].some((t) =>
          (t ?? '').toLowerCase().includes(term),
        );
      })
      .sort(
        (a, b) =>
          sign * a.assignment.effectiveFrom.localeCompare(b.assignment.effectiveFrom) ||
          (people.get(a.assignment.employeeId)?.name ?? '').localeCompare(
            people.get(b.assignment.employeeId)?.name ?? '',
          ),
      );
  });

  /** One page of rows; every row while the whole list prints. */
  protected readonly pageRows = computed(() =>
    this.printer.printingAll()
      ? this.visible()
      : pageSlice(this.visible(), this.pageIndex(), this.pageSize()),
  );

  /** The summary beside the title (people still employed, as payroll runs count them). */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const k = this.kpis();
    const employed = this.employedCount();
    return [
      {
        label: 'With a salary',
        value: k.withSalary,
        tone: 'primary',
        hint: employed ? `Of ${employed} active employees` : 'With a salary in force today',
      },
      {
        label: 'Scheduled',
        value: k.scheduled,
        tone: 'info',
        hint: k.nextScheduled ? `Next on ${dayMonth(k.nextScheduled)}` : 'Nothing scheduled',
      },
      {
        label: 'Avg change this year',
        value: k.averageChange === null ? '—' : percentText(k.averageChange),
        tone: (k.averageChange ?? 0) < 0 ? 'danger' : 'success',
        hint: k.revisions
          ? `Across ${k.revisions} ${k.revisions === 1 ? 'revision' : 'revisions'}`
          : 'No revisions yet this year',
      },
      {
        label: 'Monthly basic',
        value: `${this.currency()} ${compactAmount(k.monthlyBasic)}`,
        tone: 'neutral',
        hint: 'Sum of current basic salaries',
      },
    ];
  });

  /** Filters in the Filter drawer that differ from the default (current rows of every structure). */
  protected readonly filterCount = computed(
    () => (this.tab() === 'Current' ? 0 : 1) + (this.structureFilter() === null ? 0 : 1),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const tab = this.tab();
    if (tab !== 'Current') {
      chips.push({
        key: 'rows',
        name: 'Rows',
        label: this.tabs.find((t) => t.value === tab)?.label ?? tab,
      });
    }
    const structure = this.structureFilter();
    if (structure !== null) {
      chips.push({ key: 'structure', name: 'Structure', label: this.structureName(structure) });
    }
    return chips;
  });

  protected readonly errorText = computed(() =>
    this.assignments.error() ? errorMessage(this.assignments.error()) : '',
  );

  // ---- Template helpers ---------------------------------------------------------

  protected person(id: number): SalaryPerson {
    return (
      this.people().get(id) ?? {
        id,
        name: `Employee #${id}`,
        code: '',
        position: '',
        photoUrl: null,
        gradeCode: '',
        bandMin: null,
        bandMax: null,
      }
    );
  }

  protected structureName(id: number): string {
    return this.structureNames().get(id) ?? '—';
  }

  protected tone(id: number): number {
    return this.structureTone().get(id) ?? 0;
  }

  protected band(row: SalaryRow): { position: number; inside: boolean } | null {
    const p = this.people().get(row.assignment.employeeId);
    if (!p || p.bandMin === null || p.bandMax === null) return null;
    const basic = row.assignment.basicSalary;
    return {
      position: bandPosition(basic, p.bandMin, p.bandMax),
      inside: inBand(basic, p.bandMin, p.bandMax),
    };
  }

  protected amount(value: number): string {
    return amount(value);
  }

  protected percent(value: number): string {
    return percentText(value);
  }

  protected day(iso: string, withYear = true): string {
    return dayMonth(iso, withYear);
  }

  protected relative(iso: string): string {
    return relativeDate(iso, this.today);
  }

  protected toggleSort(): void {
    this.sortAsc.update((v) => !v);
    this.pageIndex.set(0);
  }

  protected setTab(tab: Tab): void {
    this.tab.set(tab);
    this.pageIndex.set(0);
  }

  protected setStructure(id: number | null): void {
    this.structureFilter.set(id);
    this.pageIndex.set(0);
  }

  protected setSearch(value: string): void {
    this.search.set(value);
    this.pageIndex.set(0);
  }

  protected removeChip(key: string): void {
    if (key === 'rows') this.setTab('Current');
    if (key === 'structure') this.setStructure(null);
  }

  protected clearFilters(): void {
    this.setTab('Current');
    this.setStructure(null);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  // ---- Actions ------------------------------------------------------------------

  /** Prints every matching row, not only the page shown. */
  protected print(): void {
    this.printer.printAllRows();
  }

  protected openDetails(row: SalaryRow): void {
    const employeeId = row.assignment.employeeId;
    const rows = this.rows()
      .filter((r) => r.assignment.employeeId === employeeId)
      .sort((a, b) => b.assignment.effectiveFrom.localeCompare(a.assignment.effectiveFrom));
    const data: SalaryDetailsData = {
      person: this.person(employeeId),
      rows,
      selectedId: row.assignment.id,
      structureNames: this.structureNames(),
      currency: this.currency(),
      canEdit: this.canEdit(),
      canCreate: this.canCreate(),
    };
    this.dialog
      .open<EmployeeSalaryDetailsDialogComponent, SalaryDetailsData, SalaryDetailsResult>(
        EmployeeSalaryDetailsDialogComponent,
        {
          data,
          width: '960px',
          maxWidth: '96vw',
          autoFocus: 'dialog',
        },
      )
      .afterClosed()
      .subscribe((result) => {
        if (!result) return;
        if (result.action === 'delete') this.remove(result.assignment);
        else this.openForm(result.action, result.assignment);
      });
  }

  /** Opens the form: assign (optionally for one employee), revise from a row, or edit a row. */
  protected openForm(
    mode: SalaryFormMode,
    assignment: SalaryAssignment | null = null,
    employeeId: number | null = null,
  ): void {
    const people = this.people();
    const data: SalaryFormData = {
      mode,
      assignment,
      employeeId: assignment?.employeeId ?? employeeId,
      people,
      pickable: this.employed()
        .map((e) => people.get(e.id)!)
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name)),
      structures: this.structureList(),
      currency: this.currency(),
      today: this.today,
    };
    this.dialog
      .open<EmployeeSalaryFormDialogComponent, SalaryFormData, SalaryAssignment>(
        EmployeeSalaryFormDialogComponent,
        {
          data,
          width: '1040px',
          maxWidth: '96vw',
          disableClose: true,
          autoFocus: 'first-tabbable',
        },
      )
      .afterClosed()
      .pipe(filter((saved): saved is SalaryAssignment => !!saved))
      .subscribe((saved) => {
        const name = this.person(saved.employeeId).name;
        this.toast.success(
          mode === 'edit'
            ? `Salary row of ${name} updated.`
            : saved.effectiveFrom > this.today
              ? `Salary of ${name} scheduled from ${dayMonth(saved.effectiveFrom)}.`
              : `Salary of ${name} saved.`,
        );
        this.assignments.reload();
      });
  }

  private remove(assignment: SalaryAssignment): void {
    const name = `${this.person(assignment.employeeId).name} from ${dayMonth(assignment.effectiveFrom)}`;
    this.confirm
      .confirmDelete('Salary row', name)
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.delete(assignment.id).subscribe({
          next: () => {
            this.toast.success(`Salary row "${name}" deleted.`);
            this.assignments.reload();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }
}
