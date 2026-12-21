import { Injectable, Injector, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import {
  SalaryAssignment,
  SalaryComponent,
  SalaryPreview,
  SalaryPreviewIssue,
  SalaryPreviewRequest,
  SalaryStructure,
  SalaryStructureSummary,
} from '../../core/models/payroll.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  SalaryAssignmentDataService,
  SalaryComponentDataService,
  SalaryStructureDataService,
  SalaryStructureSummaryDataService,
} from '../../core/services/data/payroll-data.services';
import { addDays, endOfMonth, startOfMonth, todayIso } from '../../shared/utilities/date.util';
import { calculatePay, periodWorkingDays } from '../../core/utilities/payroll-calc';
import { holidayDatesFor } from '../../core/utilities/holiday-scope';
import { HolidayMockService } from '../attendance/attendance-mock.services';
import { mockError, mockResponse } from '../mock-response';
import {
  MOCK_SALARY_ASSIGNMENTS,
  MOCK_SALARY_COMPONENTS,
  MOCK_SALARY_STRUCTURES,
} from '../../mock-data/payroll/salary-setup.mock';
import { InMemoryCrudService } from '../in-memory-crud.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { JobGradeMockService } from '../organization/organization-mock.services';
import { OvertimePolicyMockService } from './overtime-policy-mock.service';

@Injectable({ providedIn: 'root' })
export class SalaryComponentMockService
  extends InMemoryCrudService<SalaryComponent>
  implements SalaryComponentDataService
{
  private readonly injector = inject(Injector);
  protected readonly entityLabel = 'Salary component';
  protected readonly activityCategory = 'payroll';
  protected override readonly searchFields = ['code', 'name'] as const;
  protected override readonly codeFields = ['code'] as const;

  constructor() {
    super(MOCK_SALARY_COMPONENTS, 'salary_components');
  }

  protected override describe(entity: SalaryComponent): string {
    return entity.name;
  }

  protected override validate(candidate: SalaryComponent): void {
    this.ensureUnique(candidate, 'code', 'Component code');
    if (!(candidate.value > 0)) {
      this.validationError('The amount or percentage must be greater than zero.', {
        value: 'Must be greater than 0.',
      });
    }
    if (candidate.calculation !== 'Fixed' && candidate.value > 100) {
      this.validationError('A percentage cannot exceed 100.', {
        value: 'Enter a percentage up to 100.',
      });
    }
  }

  protected override beforeDelete(entity: SalaryComponent): void {
    const structures = this.injector
      .get(SalaryStructureMockService)
      .records()
      .filter((s) => s.componentIds.includes(entity.id)).length;
    const policies = this.injector.get(OvertimePolicyMockService).countForComponent(entity.id);
    this.ensureNotReferenced(entity.name, [
      ['salary structure(s)', structures],
      ['overtime policies', policies],
    ]);
  }
}

/** Sample "last changed" time of the seeded structures. */
const SEEDED_AT = '2026-09-12T03:30:00.000Z';

@Injectable({ providedIn: 'root' })
export class SalaryStructureMockService
  extends InMemoryCrudService<SalaryStructure>
  implements SalaryStructureDataService
{
  private readonly injector = inject(Injector);
  private readonly components = inject(SalaryComponentMockService);
  private readonly user = inject(CurrentUserService);
  /** Who last saved each structure this session (the API reads it from ModifiedByUserId). */
  private readonly editors = new Map<number, string>();
  protected readonly entityLabel = 'Salary structure';
  protected readonly activityCategory = 'payroll';
  protected override readonly searchFields = ['code', 'name'] as const;
  protected override readonly codeFields = ['code'] as const;

  constructor() {
    super(MOCK_SALARY_STRUCTURES, 'salary_structures');
    // Seeded rows (and rows saved before saves were stamped) get a sample "last changed" time.
    this.store.update((items) =>
      items.map((s) => (s.modifiedAt ? s : { ...s, modifiedAt: SEEDED_AT })),
    );
  }

  /** Display name of whoever last saved the structure; seeded rows read as the administrator. */
  editorOf(id: number): string | null {
    return this.editors.get(id) ?? (this.findById(id) ? 'Administrator' : null);
  }

  override createNow(model: CreateModel<SalaryStructure>, log = true): SalaryStructure {
    const created = super.createNow(model, log);
    this.editors.set(created.id, this.user.current().displayName);
    return created;
  }

  override updateNow(
    id: number,
    changes: UpdateModel<SalaryStructure>,
    log = true,
  ): SalaryStructure {
    const updated = super.updateNow(id, changes, log);
    this.editors.set(id, this.user.current().displayName);
    return updated;
  }

  protected override describe(entity: SalaryStructure): string {
    return entity.name;
  }

  /** The server stamps the save time; the client never sends it. */
  protected override prepare(candidate: SalaryStructure): void {
    candidate.modifiedAt = new Date().toISOString();
  }

  protected override validate(candidate: SalaryStructure): void {
    this.ensureUnique(candidate, 'code', 'Structure code');
    if (!candidate.componentIds?.length) {
      this.validationError('Choose at least one component.', {
        componentIds: 'Choose at least one component.',
      });
    }
    const missing = candidate.componentIds.filter((id) => !this.components.findById(id));
    if (missing.length) {
      this.validationError('Some chosen components no longer exist.', {
        componentIds: 'Choose existing components.',
      });
    }
    if (!candidate.componentIds.some((id) => this.components.findById(id)?.type === 'Earning')) {
      this.validationError('A structure needs at least one earning (an allowance).', {
        componentIds: 'Include at least one earning.',
      });
    }
  }

  protected override beforeDelete(entity: SalaryStructure): void {
    const assigned = this.injector
      .get(SalaryAssignmentMockService)
      .records()
      .filter((a) => a.structureId === entity.id).length;
    this.ensureNotReferenced(entity.name, [['salary assignment(s)', assigned]]);
  }
}

@Injectable({ providedIn: 'root' })
export class SalaryAssignmentMockService
  extends InMemoryCrudService<SalaryAssignment>
  implements SalaryAssignmentDataService
{
  private readonly employees = inject(EmployeeMockService);
  private readonly grades = inject(JobGradeMockService);
  private readonly structures = inject(SalaryStructureMockService);
  private readonly injector = inject(Injector);
  private readonly weekendDays = inject(APP_CONFIG).weekendDays;
  protected readonly entityLabel = 'Salary assignment';
  protected readonly activityCategory = 'payroll';
  protected override readonly searchFields = ['remarks'] as const;

  constructor() {
    super(MOCK_SALARY_ASSIGNMENTS, 'salary_assignments');
  }

  protected override describe(entity: SalaryAssignment): string {
    const employee = this.employees.findById(entity.employeeId);
    return `${employee ? `${employee.firstName} ${employee.lastName}` : `employee #${entity.employeeId}`} from ${entity.effectiveFrom}`;
  }

  protected override validate(candidate: SalaryAssignment): void {
    const employee = this.employees.findById(candidate.employeeId);
    if (!employee) {
      this.validationError('The selected employee does not exist.', {
        employeeId: 'Choose an employee.',
      });
    }
    // A save stops at the first broken rule, in the API's order.
    const first = this.brokenRules(candidate, employee)[0];
    if (first) {
      this.validationError(first.summary, { [first.field]: first.message });
    }
  }

  /**
   * Mock of `POST /api/salary-assignments/preview`, with the API's rules: every broken save rule is
   * listed, the neighbours leave out the row being edited, and the pay is a full sample month.
   */
  preview(request: SalaryPreviewRequest): Observable<SalaryPreview> {
    return mockResponse(() => {
      const basic = Number(request.basicSalary);
      if (!(basic >= 0)) {
        throw mockError('Validation', 'Basic salary must be 0 or more.', {
          basicSalary: 'Must be 0 or more.',
        });
      }
      if (!request.effectiveFrom) {
        throw mockError('Validation', 'Effective date is required.', {
          effectiveFrom: 'Effective date is required.',
        });
      }
      const employee = this.employees.findById(request.employeeId);
      if (!employee) {
        throw mockError('NotFound', `Employee #${request.employeeId} was not found.`);
      }
      const structure = this.structures.findById(request.structureId);
      if (!structure) {
        throw mockError('Validation', 'The selected salary structure does not exist.', {
          structureId: 'Choose a salary structure.',
        });
      }
      const date = request.effectiveFrom;
      const excludedId = request.assignmentId ?? 0;
      const others = this.store().filter(
        (a) => a.employeeId === employee.id && a.id !== excludedId,
      );
      const previous = others
        .filter((a) => a.effectiveFrom < date)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
      const next = others
        .filter((a) => a.effectiveFrom > date)
        .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))[0];
      const candidate = {
        id: excludedId,
        employeeId: employee.id,
        structureId: structure.id,
        basicSalary: basic,
        effectiveFrom: date,
        remarks: '',
      } as SalaryAssignment;
      const issues = this.brokenRules(candidate, employee);

      const components = structure.componentIds
        .map((id) => this.injector.get(SalaryComponentMockService).findById(id))
        .filter((c): c is NonNullable<typeof c> => !!c);
      const holidays = holidayDatesFor(
        this.injector.get(HolidayMockService).records(),
        employee.companyId,
      );
      const periodStart = startOfMonth(date);
      const periodEnd = endOfMonth(date);
      const pay = calculatePay({
        basicSalary: basic,
        components,
        periodStart,
        periodEnd,
        joiningDate: '1900-01-01',
        exitDate: null,
        workingDays: periodWorkingDays(periodStart, periodEnd, holidays, this.weekendDays),
        unpaidLeaveDays: 0,
        overtimeLines: [],
      })!;
      const grade = this.grades.findById(employee.jobGradeId);
      const min = grade?.minSalary ?? basic;
      const max = grade?.maxSalary ?? basic;
      return {
        employeeId: employee.id,
        gradeCode: grade?.code ?? '—',
        gradeName: grade?.name ?? '—',
        bandMin: min,
        bandMax: max,
        bandPosition:
          max > min
            ? Math.min(100, Math.max(0, Math.round(((basic - min) / (max - min)) * 100)))
            : 0,
        inBand: !issues.some((i) => i.field === 'basicSalary'),
        previous: previous
          ? {
              id: previous.id,
              structureId: previous.structureId,
              basicSalary: previous.basicSalary,
              effectiveFrom: previous.effectiveFrom,
            }
          : null,
        previousEndsOn: previous ? addDays(date, -1) : null,
        changePercent: changePercent(previous?.basicSalary, basic),
        nextEffectiveFrom: next?.effectiveFrom ?? null,
        basic: pay.basic,
        earnings: pay.earnings,
        deductions: pay.deductions,
        gross: pay.gross,
        totalDeductions: pay.totalDeductions,
        net: pay.net,
        issues: issues.map(({ field, message }) => ({ field, message })),
      };
    }, this.latency);
  }

  /** The save rules after the employee check, in the API's order; empty when the row can be saved. */
  private brokenRules(
    candidate: SalaryAssignment,
    employee: { jobGradeId: number; joiningDate: string },
  ): (SalaryPreviewIssue & { summary: string })[] {
    const rules: (SalaryPreviewIssue & { summary: string })[] = [];
    const structure = this.structures.findById(candidate.structureId);
    if (!structure || structure.status !== 'Active') {
      rules.push({
        field: 'structureId',
        message: 'Choose an active structure.',
        summary: 'Choose an active salary structure.',
      });
    }
    const grade = this.grades.findById(employee.jobGradeId);
    if (
      grade &&
      (candidate.basicSalary < grade.minSalary || candidate.basicSalary > grade.maxSalary)
    ) {
      const band = `${grade.minSalary} – ${grade.maxSalary}`;
      rules.push({
        field: 'basicSalary',
        message: `Outside the ${grade.code} band (${band}).`,
        summary: `Basic salary must be within the ${grade.code} band (${band}).`,
      });
    }
    if (candidate.effectiveFrom < employee.joiningDate) {
      rules.push({
        field: 'effectiveFrom',
        message: `Must be on or after ${employee.joiningDate}.`,
        summary: 'The salary cannot start before the joining date.',
      });
    }
    const clash = this.store().some(
      (a) =>
        a.id !== candidate.id &&
        a.employeeId === candidate.employeeId &&
        a.effectiveFrom === candidate.effectiveFrom,
    );
    if (clash) {
      rules.push({
        field: 'effectiveFrom',
        message: 'Another assignment starts on this date.',
        summary: 'This employee already has a salary starting on that date.',
      });
    }
    return rules;
  }

  protected override beforeDelete(entity: SalaryAssignment): void {
    const others = this.store().filter(
      (a) => a.employeeId === entity.employeeId && a.id !== entity.id,
    ).length;
    if (others === 0) {
      this.conflictError(
        'An employee needs at least one salary assignment. Add a new one instead.',
      );
    }
  }

  /** Assignment in force on a date (latest `effectiveFrom` on or before it). */
  ownOf(employeeId: number): SalaryAssignment[] {
    return this.store().filter((a) => a.employeeId === employeeId);
  }

  currentFor(employeeId: number, asOf: string): SalaryAssignment | undefined {
    return this.store()
      .filter((a) => a.employeeId === employeeId && a.effectiveFrom <= asOf)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
  }
}

/**
 * Mock of `GET /api/salary-structures/summary`, with the API's rules: an employee counts on the
 * structure of their latest assignment effective today, unless they have left. Like every mock,
 * it enforces no access scope.
 */
@Injectable({ providedIn: 'root' })
export class SalaryStructureSummaryMockService implements SalaryStructureSummaryDataService {
  static readonly sampleSize = 5;
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly structures = inject(SalaryStructureMockService);
  private readonly assignments = inject(SalaryAssignmentMockService);
  private readonly employees = inject(EmployeeMockService);

  getSummary(): Observable<SalaryStructureSummary[]> {
    return mockResponse(() => {
      const today = todayIso();
      const onStructure = new Map<number, number[]>();
      for (const employee of this.employees.records()) {
        if (employee.exitDate && employee.exitDate < today) {
          continue;
        }
        const current = this.assignments.currentFor(employee.id, today);
        if (current) {
          onStructure.set(current.structureId, [
            ...(onStructure.get(current.structureId) ?? []),
            employee.id,
          ]);
        }
      }
      return [...this.structures.records()]
        .sort((a, b) => a.id - b.id)
        .map((structure) => {
          const ids = (onStructure.get(structure.id) ?? []).sort((a, b) => a - b);
          return {
            structureId: structure.id,
            employeeCount: ids.length,
            employeeIds: ids.slice(0, SalaryStructureSummaryMockService.sampleSize),
            modifiedBy: this.structures.editorOf(structure.id),
          };
        });
    }, this.latency);
  }
}

/** Change against the previous basic, one decimal, halves away from zero (as the API rounds). */
function changePercent(previous: number | undefined, basic: number): number | null {
  if (!previous || previous <= 0) {
    return null;
  }
  const percent = ((basic - previous) / previous) * 100;
  return (Math.sign(percent) * Math.round(Math.abs(percent) * 10)) / 10;
}
