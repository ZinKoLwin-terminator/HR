import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { firstValueFrom, of, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { AppError } from '../../../core/models/common.models';
import { EmployeeLookupItem } from '../../../core/models/employee.models';
import {
  AssignKpiResult,
  EvaluationPeriod,
  KpiTemplate,
  ReviewAction,
  Scorecard,
  ScorecardDetail,
  ScorecardItem,
} from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { CurrentUserService } from '../../../core/services/current-user.service';
import {
  EvaluationPeriodDataService,
  ScorecardDataService,
} from '../../../core/services/data/kpi-data.services';
import { HR_ADMIN } from '../../../mock-services/kpi/kpi-test-support';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import {
  AssignmentRow,
  assignmentMessage,
  templateFitsDepartment,
  validateAssignmentRows,
} from '../shared/assignment-rows';
import { MOCK_EVALUATION_PERIODS } from '../../../mock-data/kpi/evaluation-periods.mock';
import {
  AssignKpisDialogComponent,
  AssignMode,
  AssignOutcome,
  DepartmentMember,
  GroupChip,
  assignablePeriods,
  departmentMembers,
  departmentRequest,
  groupIdOf,
  groupIdsKnown,
  groupMembers,
  groupRequest,
  namesList,
} from './assign-kpis-dialog.component';
import { AssignmentListComponent } from './assignment-list.component';
import {
  defaultPeriod,
  historyEntries,
  howScored,
  isCapped,
  itemTarget,
  nextStep,
  planBanner,
  pointsTotal,
  statusCards,
  workflowSteps,
} from './assignment-view';
import {
  PlanDetailComponent,
  addedWeight,
  canFinalizePlan,
  inlineWeightError,
  itemFields,
  itemUpdateFrom,
} from './plan-detail.component';

// Seed facts (mock-data/kpi): template 1 OUTPUT-TASKS (target 100, weight 30), 2 DEFECT-RATE
// (5, 20), 8 ENG-REVIEW-HOURS (24, 30, Engineering only). Scorecard 1 is EMP046's Submitted card
// in the Active period 2; scorecard 3 is EMP019 (Engineering, manager Daniel Carter) in Planning
// with templates 8 and 1 at 30 each (60%).

const ENGINEER: EmployeeLookupItem = {
  id: 46,
  employeeCode: 'EMP046',
  displayName: 'Hein Thant Zin',
  jobTitle: 'Software Engineer',
  departmentName: 'Engineering',
  branchId: 1,
  departmentId: 4,
  positionId: 12,
};
const IT_PERSON: EmployeeLookupItem = {
  ...ENGINEER,
  id: 56,
  departmentName: 'IT Infrastructure',
  departmentId: 5,
};

async function settle(fixture: ComponentFixture<unknown>, rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
  }
  await fixture.whenStable();
}

/** Protected members of a component, for driving it like the template does. */
const internals = <T>(fixture: ComponentFixture<unknown>) =>
  fixture.componentInstance as unknown as T;

function configure(extra: unknown[] = []) {
  TestBed.configureTestingModule({
    imports: [MatDialogModule],
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      // Su Myat Noe (HR): the mock scopes scorecards by the signed-in person.
      { provide: CurrentUserService, useValue: { current: () => HR_ADMIN } },
      ...(extra as never[]),
    ],
  });
}

async function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}) {
  const fixture = TestBed.createComponent(component);
  for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
  await settle(fixture);
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

const button = (el: HTMLElement, text: string) =>
  Array.from(el.querySelectorAll('button, a')).find((b) => b.textContent?.trim().includes(text)) as
    HTMLButtonElement | undefined;

const card = (over: Partial<Scorecard>): Scorecard =>
  ({
    id: 1,
    employeeId: 1,
    employeeCode: 'EMP001',
    employeeName: 'Htet Aung Lin',
    periodId: 2,
    periodName: '2026 Q4',
    departmentId: 4,
    departmentName: 'Engineering',
    status: 'Planning',
    itemCount: 1,
    totalWeight: 10,
    overallScore: null,
    ratingLabel: null,
    reviewerEmployeeId: null,
    reviewerName: null,
    planFinalizedOn: null,
    submittedOn: null,
    finalizedOn: null,
    submissionDueDate: '2027-01-14',
    rowVersion: '1',
    ...over,
  }) as Scorecard;

const detailOf = (over: Partial<ScorecardDetail>): ScorecardDetail =>
  ({
    ...card({}),
    reviewedOn: null,
    periodStatus: 'Active',
    requiresHrReview: false,
    employeeComment: null,
    managerRating: null,
    managerComment: null,
    hrComment: null,
    items: [],
    history: [],
    ...over,
  }) as ScorecardDetail;

describe('assignment rows (rules of the assign dialog)', () => {
  const template = (over: Partial<KpiTemplate>): KpiTemplate =>
    ({
      id: 1,
      measurementType: 'Number',
      direction: 'Higher Is Better',
      scoringMethod: 'Direct Percentage',
      rangeMin: null,
      rangeMax: null,
      maxRating: null,
      maxAchievementPct: null,
      departmentId: null,
      ...over,
    }) as KpiTemplate;
  const rows = (...pairs: [number | null, number | null][]): AssignmentRow[] =>
    pairs.map(([target, weight], i) => ({ templateId: i + 1, target, weight }));

  it('needs at least one KPI and refuses weights above 100% in total', () => {
    expect(validateAssignmentRows([], [])).toEqual({ items: 'Choose at least one KPI to assign.' });
    expect(validateAssignmentRows(rows([100, 60], [5, 40]), [])).toEqual({});
    expect(validateAssignmentRows(rows([100, 60], [5, 40.01]), [])['items']).toContain(
      'more than 100%',
    );
    // What the scorecard already holds counts too.
    expect(validateAssignmentRows(rows([100, 41]), [], 60)['items']).toContain('more than 100%');
  });

  it('puts a blank or out-of-range weight on its row, with the server’s keys', () => {
    const errors = validateAssignmentRows(rows([10, null], [5, 0], [1, 10.555]), []);
    expect(errors).toMatchObject({
      'items[0].weight': 'Enter a weight.',
      'items[1].weight': 'The weight must be greater than 0 and at most 100.',
      'items[2].weight': 'Use at most 2 decimal places.',
    });
  });

  it('offers a department-specific template only for that department', () => {
    const names = new Map([[4, 'Engineering']]);
    const general = template({ departmentId: null });
    const eng = template({ departmentId: 4 });
    expect(templateFitsDepartment(general, null, names)).toBe(true);
    expect(templateFitsDepartment(eng, null, names)).toBe(false);
    expect(templateFitsDepartment(eng, 'Engineering', names)).toBe(true);
    expect(templateFitsDepartment(eng, 'IT Infrastructure', names)).toBe(false);
  });

  it('says "Scorecard created" for a 201 and "KPIs added" for a 200', () => {
    const scorecard = { employeeCode: 'EMP046', periodName: '2027 Q1', itemCount: 3 };
    const result = (created: boolean) =>
      ({ created, scorecard: scorecard as ScorecardDetail }) as AssignKpiResult;
    expect(assignmentMessage(result(true))).toBe(
      'Scorecard created for EMP046 (2027 Q1) with 3 KPIs.',
    );
    expect(assignmentMessage(result(false))).toBe(
      'KPIs added to the scorecard of EMP046 (2027 Q1).',
    );
  });
});

describe('assignment view rules', () => {
  it('counts the core statuses always and the others only when someone has them', () => {
    const cards = statusCards([
      card({ status: 'Planning' }),
      card({ status: 'Planning' }),
      card({ status: 'Approved' }),
    ]);
    expect(cards.map((c) => [c.label, c.count])).toEqual([
      ['Planning', 2],
      ['Draft', 0],
      ['Submitted', 0],
      ['Under review', 0],
      ['Approved', 1],
      ['Returned', 0],
      ['Finalized', 0],
    ]);
  });

  it('says what has to happen next, and who does it', () => {
    expect(nextStep(card({ status: 'Planning', totalWeight: 10 })).text).toBe(
      'Add 90% more weight',
    );
    expect(nextStep(card({ status: 'Planning', totalWeight: 100 })).text).toBe('Ready to finalize');
    expect(nextStep(card({ status: 'Draft' })).text).toBe('Htet enters results · due 14 Jan');
    expect(nextStep(card({ status: 'Submitted', reviewerName: 'Daniel Carter' })).text).toBe(
      'Daniel Carter to review',
    );
    expect(nextStep(card({ status: 'Returned' }))).toEqual({
      text: 'Htet to fix and resubmit',
      tone: 'danger',
    });
    expect(nextStep(card({ status: 'Finalized' })).text).toBe('—');
  });

  it('starts on the Active period, else the newest', () => {
    const p = (id: number, startDate: string, status: string) =>
      ({ id, startDate, status }) as EvaluationPeriod;
    expect(defaultPeriod([p(1, '2026-07-01', 'Closed'), p(2, '2026-10-01', 'Active')])?.id).toBe(2);
    expect(defaultPeriod([p(1, '2026-07-01', 'Closed'), p(3, '2027-01-01', 'Draft')])?.id).toBe(3);
    expect(defaultPeriod([])).toBeNull();
  });

  it('shows the workflow with the HR step only when the period asks for it', () => {
    const steps = (over: Partial<ScorecardDetail>) =>
      workflowSteps(detailOf({ reviewerName: 'Daniel Carter', ...over }));
    expect(steps({ status: 'Planning' }).map((s) => s.state)).toEqual([
      'current',
      'todo',
      'todo',
      'todo',
      'todo',
    ]);
    expect(steps({ status: 'Planning' })[4].title).toBe('Finalized');
    expect(steps({ status: 'Planning', requiresHrReview: true })[4].title).toBe('HR review');
    const returned = steps({ status: 'Returned' });
    expect(returned[1]).toEqual({
      title: 'Returned',
      detail: 'Fix and resubmit',
      state: 'problem',
    });
    expect(returned[0].state).toBe('done');
    expect(steps({ status: 'Finalized' }).every((s) => s.state === 'done')).toBe(true);
    expect(steps({ status: 'Approved', requiresHrReview: true })[4].state).toBe('current');
  });

  it('explains each status in the banner instead of one read-only sentence', () => {
    const planning = detailOf({ items: [{ weight: 10 } as ScorecardItem] });
    expect(planBanner(planning, 10, true)).toMatchObject({
      tone: 'warn',
      lead: '10% of 100%.',
    });
    expect(planBanner(planning, 10, true).text).toContain('90% to go');
    const returned = detailOf({
      status: 'Returned',
      history: [
        {
          action: 'Return',
          actorName: 'Daniel Carter',
          occurredAtUtc: '2026-11-17T09:00:00Z',
        } as ReviewAction,
      ],
    });
    expect(planBanner(returned, 100, true)).toMatchObject({
      tone: 'danger',
      lead: 'Returned 17 Nov.',
    });
    expect(planBanner(returned, 100, true).text).toContain('Daniel Carter asked Htet');
    const final = detailOf({
      status: 'Finalized',
      overallScore: 97,
      ratingLabel: 'Outstanding',
    });
    expect(planBanner(final, 100, true).text).toBe(
      'Scored 97.00 · Outstanding. The plan and results are locked.',
    );
    expect(
      planBanner(detailOf({ status: 'Draft', planFinalizedOn: '2026-10-02' }), 100, true).lead,
    ).toBe('Plan finalized 2 Oct.');
  });

  it('describes how each KPI is scored, its target and whether it hit the cap', () => {
    const item = (over: Partial<ScorecardItem>) =>
      ({
        scoringMethod: 'Capped Percentage',
        direction: 'Higher Is Better',
        maxAchievementPct: 105,
        maxRating: null,
        rangeMin: null,
        rangeMax: null,
        unit: '%',
        target: 95,
        achievementPct: null,
        ...over,
      }) as ScorecardItem;
    expect(howScored(item({}))).toEqual({
      icon: 'arrow_upward',
      text: 'Higher is better · cap 105%',
    });
    expect(howScored(item({ scoringMethod: 'Boolean' })).text).toBe('Yes / no');
    expect(howScored(item({ scoringMethod: 'Rating Based', maxRating: 5 })).text).toBe(
      'Rating 0–5',
    );
    expect(itemTarget(item({}))).toBe('95%');
    expect(itemTarget(item({ unit: 'hours', target: 24 }))).toBe('24 hours');
    expect(itemTarget(item({ scoringMethod: 'Boolean' }))).toBe('Done');
    expect(isCapped(item({ achievementPct: 105 }))).toBe(true);
    expect(isCapped(item({ achievementPct: 98.95 }))).toBe(false);
    expect(pointsTotal([{ weightedScore: null }])).toBeNull();
    expect(
      pointsTotal([27.69, 25.5, 14.29, 10, 9.9].map((weightedScore) => ({ weightedScore }))),
    ).toBe(87.38);
  });

  it('turns the history into a timeline with the role of each person', () => {
    const entries = historyEntries(
      [
        { step: 'HR', action: 'Finalize Plan', actorName: 'Su Myat Noe', comment: null },
        { step: 'Employee', action: 'Submit', actorName: 'Htet Aung Lin', comment: null },
        { step: 'Manager', action: 'Return', actorName: 'Daniel Carter', comment: 'Recheck.' },
      ].map((h) => ({ ...h, occurredAtUtc: '2026-11-17T09:00:00Z' }) as ReviewAction),
    );
    expect(entries.map((e) => [e.title, e.meta, e.tone])).toEqual([
      ['Plan finalized', 'Su Myat Noe · HR', 'plan'],
      ['Results submitted', 'Htet Aung Lin', 'submit'],
      ['Returned to employee', 'Daniel Carter · manager', 'danger'],
    ]);
    expect(entries[2].comment).toBe('Recheck.');
  });
});

describe('assign dialog rules', () => {
  const person = (id: number, name: string, departmentName = 'Engineering') =>
    ({
      id,
      employeeCode: `EMP${id}`,
      displayName: name,
      jobTitle: '',
      departmentName,
    }) as EmployeeLookupItem;

  it('offers only Draft and Active periods, newest first', () => {
    const p = (id: number, startDate: string, status: string) =>
      ({ id, startDate, status }) as EvaluationPeriod;
    expect(
      assignablePeriods([
        p(1, '2026-07-01', 'Closed'),
        p(2, '2026-10-01', 'Active'),
        p(3, '2027-01-01', 'Draft'),
        p(4, '2026-04-01', 'Completed'),
      ]).map((x) => x.id),
    ).toEqual([3, 2]);
  });

  it('lists the department with the people who already have a scorecard last', () => {
    const taken = new Map([[2, card({ employeeId: 2 })]]);
    const members = departmentMembers(
      [person(1, 'Min Khant Zaw'), person(2, 'Andrew Lim'), person(3, 'Ei Phyu Win', 'HR')],
      'Engineering',
      taken,
    );
    expect(members.map((m) => [m.employee.displayName, !!m.taken])).toEqual([
      ['Min Khant Zaw', false],
      ['Andrew Lim', true],
    ]);
  });

  it('sends the new people by id, or the department when the people are unknown', () => {
    const rows: AssignmentRow[] = [{ templateId: 1, target: 100, weight: 100 }];
    const members: DepartmentMember[] = [
      { employee: person(1, 'A'), taken: null },
      { employee: person(2, 'B'), taken: card({}) },
    ];
    expect(departmentRequest(2, 4, members, rows)).toEqual({
      periodId: 2,
      employeeIds: [1],
      items: [{ templateId: 1, target: 100, weight: 100 }],
    });
    expect(departmentRequest(2, 4, null, rows)).toEqual({
      periodId: 2,
      departmentId: 4,
      items: [{ templateId: 1, target: 100, weight: 100 }],
    });
  });

  it('sends a branch or position as a filter when the people are unknown', () => {
    const rows: AssignmentRow[] = [{ templateId: 1, target: 100, weight: 100 }];
    const items = [{ templateId: 1, target: 100, weight: 100 }];
    expect(groupRequest(2, 'branch', 7, null, rows)).toEqual({ periodId: 2, branchId: 7, items });
    expect(groupRequest(2, 'position', 9, null, rows)).toEqual({
      periodId: 2,
      positionId: 9,
      items,
    });
  });

  it('groups people by branch or position id, and knows when the ids are missing', () => {
    const a = { ...person(1, 'A'), branchId: 1, departmentId: 4, positionId: 12 };
    const b = { ...person(2, 'B'), branchId: 2, departmentId: 4, positionId: 13 };
    expect(groupIdsKnown([a, b])).toBe(true);
    expect(groupIdsKnown([person(3, 'C')])).toBe(false);
    expect(groupIdOf(b, 'branch')).toBe(2);
    expect(groupIdOf(b, 'position')).toBe(13);
    const inBranch = groupMembers([a, b], (e) => groupIdOf(e, 'branch') === 1, new Map());
    expect(inBranch.map((m) => m.employee.id)).toEqual([1]);
  });

  it('names a few people by first name', () => {
    expect(namesList(['Andrew Lim', 'Ei Phyu Win', 'Min Khant Zaw'])).toBe('Andrew, Ei, Min');
    expect(namesList(['A x', 'B x', 'C x', 'D x', 'E x'])).toBe('A, B, C and 2 more');
  });
});

describe('Assign KPIs dialog', () => {
  const close = vi.fn();

  interface DialogInternals {
    periodId: { set(v: number | null): void };
    mode: { set(v: AssignMode): void };
    employee: { set(v: EmployeeLookupItem | null): void };
    groupId: { set(v: number | null): void };
    finalize: { set(v: boolean): void };
    rows: () => AssignmentRow[];
    fittingTemplates: () => KpiTemplate[];
    available: () => KpiTemplate[];
    members: () => DepartmentMember[] | null;
    groupChips: () => GroupChip[];
    add(t: KpiTemplate): void;
    submit(): void;
  }

  async function open(periodId: number | null = null) {
    close.mockReset();
    configure([
      { provide: MatDialogRef, useValue: { close } },
      { provide: MAT_DIALOG_DATA, useValue: { periodId } },
    ]);
    const { fixture, el } = await render(AssignKpisDialogComponent);
    const dialog = internals<DialogInternals>(fixture);
    const addKpi = async (templateId: number) => {
      dialog.add(dialog.fittingTemplates().find((t) => t.id === templateId)!);
      await settle(fixture, 2);
    };
    const typeIn = async (label: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await settle(fixture, 2);
    };
    const total = () => el.querySelector('[data-testid="weight-total"]')?.textContent ?? '';
    return { fixture, el, dialog, addKpi, typeIn, total };
  }

  it('offers department-specific templates only for a matching employee', async () => {
    const { fixture, dialog } = await open();
    const codes = () => dialog.fittingTemplates().map((t) => t.code);
    expect(codes()).not.toContain('ENG-REVIEW-HOURS');
    dialog.employee.set(ENGINEER);
    await settle(fixture, 2);
    expect(codes()).toContain('ENG-REVIEW-HOURS');
    dialog.employee.set(IT_PERSON);
    await settle(fixture, 2);
    expect(codes()).not.toContain('ENG-REVIEW-HOURS');
    expect(codes()).toContain('OUTPUT-TASKS');
  });

  it('starts weights at the template default and keeps a running total', async () => {
    const { el, dialog, addKpi, typeIn, total } = await open();
    await addKpi(1);
    await addKpi(2);
    expect(dialog.rows()).toEqual([
      { templateId: 1, target: 100, weight: 30 },
      { templateId: 2, target: 5, weight: 20 },
    ]);
    expect(total()).toContain('50%');
    expect(el.textContent).toContain('50% to go');
    await typeIn('Weight for OUTPUT-TASKS', '80');
    expect(total()).toContain('100%');
    expect(el.textContent).toContain('Exactly 100%');
    await typeIn('Weight for DEFECT-RATE', '20.01');
    expect(total()).toContain('100.01%');
    expect(el.textContent).toContain('more than 100%');
  });

  it('does not call the server while a value is missing', async () => {
    const { fixture, el, dialog, addKpi, typeIn } = await open(2);
    const assign = vi.spyOn(TestBed.inject(ScorecardDataService), 'assign');
    dialog.employee.set(ENGINEER);
    await settle(fixture, 2);
    await addKpi(1);
    await typeIn('Weight for OUTPUT-TASKS', '');
    dialog.submit();
    await settle(fixture, 2);
    expect(assign).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Enter a weight.');
  });

  it('blocks a person whose scorecard is past Planning', async () => {
    const { fixture, el, dialog } = await open(2);
    // EMP046's scorecard of period 2 is Submitted.
    dialog.employee.set(ENGINEER);
    await settle(fixture);
    expect(el.textContent).toContain('already has a Submitted scorecard');
    expect(button(el, 'Assign KPIs')?.disabled).toBe(true);
  });

  it('adds to a Planning scorecard: its KPIs are not offered and its weight counts', async () => {
    const { fixture, el, dialog, addKpi } = await open(2);
    dialog.employee.set({
      ...ENGINEER,
      id: 19,
      employeeCode: 'EMP019',
      displayName: 'Wai Yan Soe',
    });
    await settle(fixture);
    const offered = dialog.available().map((t) => t.id);
    expect(offered).not.toContain(8);
    expect(offered).not.toContain(1);
    await addKpi(2);
    expect(el.querySelector('[data-testid="weight-total"]')?.textContent).toContain('80%');
    expect(el.textContent).toContain("KPIs added to Wai's Planning scorecard");
    expect(button(el, 'Add KPIs')).toBeTruthy();
  });

  it('creates a scorecard, finalizes it at 100% and closes with the outcome', async () => {
    const { fixture, dialog, addKpi, typeIn } = await open(3);
    const cards = TestBed.inject(ScorecardDataService);
    const finalize = vi.spyOn(cards, 'finalizePlan');
    const periodName = MOCK_EVALUATION_PERIODS.find((p) => p.id === 3)!.name;
    dialog.employee.set(ENGINEER);
    await settle(fixture, 2);
    await addKpi(8);
    await addKpi(1);
    await typeIn('Weight for OUTPUT-TASKS', '70');
    dialog.submit();
    await settle(fixture);
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    const outcome = close.mock.calls[0][0] as AssignOutcome;
    // The sample's third period is the half-year after the current one, so its name follows the calendar.
    const period = await firstValueFrom(TestBed.inject(EvaluationPeriodDataService).getById(3));
    expect(outcome).toEqual({
      // The sample period 3 is the half-year after this one.
      message: `Scorecard created for EMP046 (${periodName}) with 2 KPIs. The plan is finalized.`,
      periodId: 3,
    });
  });

  it('leaves the plan in Planning when the weights are not 100%', async () => {
    const { fixture, el, dialog, addKpi } = await open(3);
    const finalize = vi.spyOn(TestBed.inject(ScorecardDataService), 'finalizePlan');
    dialog.employee.set(ENGINEER);
    await settle(fixture, 2);
    await addKpi(1);
    expect(el.textContent).toContain('Plans stay in Planning');
    dialog.submit();
    await settle(fixture);
    expect(finalize).not.toHaveBeenCalled();
    expect((close.mock.calls[0][0] as AssignOutcome).message).not.toContain('finalized');
  });

  it('shows a server conflict above the form and stays open', async () => {
    const { fixture, el, dialog, addKpi } = await open(3);
    const conflict: AppError = {
      code: 'Conflict',
      message: 'KPI OUTPUT-TASKS is already assigned.',
    };
    vi.spyOn(TestBed.inject(ScorecardDataService), 'assign').mockReturnValue(
      throwError(() => conflict),
    );
    dialog.employee.set(ENGINEER);
    await settle(fixture, 2);
    await addKpi(1);
    dialog.submit();
    await settle(fixture);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain(
      'KPI OUTPUT-TASKS is already assigned.',
    );
    expect(close).not.toHaveBeenCalled();
  });

  it('assigns a department: people with a scorecard are struck through and not sent', async () => {
    const { fixture, el, dialog, addKpi, typeIn } = await open(2);
    const bulk = vi
      .spyOn(TestBed.inject(ScorecardDataService), 'bulkAssign')
      .mockReturnValue(of({ assigned: [], skipped: [] }));
    dialog.mode.set('department');
    dialog.groupId.set(4);
    await settle(fixture);
    const members = dialog.members()!;
    const taken = members.filter((m) => m.taken).map((m) => m.employee.id);
    expect(taken).toContain(19);
    expect(taken).toContain(46);
    // No list of names (a group can be large): only how many people and how many are skipped.
    expect(el.querySelector('.person')).toBeNull();
    expect(el.querySelector('[data-testid="group-count"]')?.textContent).toContain(
      `${members.length} people · ${taken.length} already have a scorecard`,
    );
    expect(el.textContent).toContain(`${taken.length} skipped`);
    await addKpi(1);
    await typeIn('Weight for OUTPUT-TASKS', '100');
    dialog.finalize.set(false);
    dialog.submit();
    await settle(fixture);
    const request = bulk.mock.calls[0][0];
    expect(request.departmentId).toBeUndefined();
    expect(request.employeeIds).toEqual(members.filter((m) => !m.taken).map((m) => m.employee.id));
    expect(request.employeeIds).not.toContain(19);
  });

  it('assigns everyone in a branch or a position, sending only the new people', async () => {
    const { fixture, el, dialog, addKpi } = await open(2);
    const bulk = vi
      .spyOn(TestBed.inject(ScorecardDataService), 'bulkAssign')
      .mockReturnValue(of({ assigned: [], skipped: [] }));
    for (const mode of ['branch', 'position'] as const) {
      bulk.mockClear();
      dialog.mode.set(mode);
      await settle(fixture);
      expect(
        el.querySelector(`button[aria-label="Everyone in a ${mode}"][aria-pressed="true"]`),
      ).toBeTruthy();
      const chip = dialog.groupChips().find((c) => (c.count ?? 0) > 0)!;
      dialog.groupId.set(chip.id);
      await settle(fixture);
      const members = dialog.members()!;
      expect(members.length).toBe(chip.count);
      if (!dialog.rows().some((r) => r.templateId === 1)) await addKpi(1);
      dialog.finalize.set(false);
      dialog.submit();
      await settle(fixture);
      const fresh = members.filter((m) => !m.taken).map((m) => m.employee.id);
      if (fresh.length === 0) {
        expect(bulk).not.toHaveBeenCalled();
        continue;
      }
      const request = bulk.mock.calls[0][0];
      expect(request.employeeIds).toEqual(fresh);
      expect(request.branchId).toBeUndefined();
      expect(request.positionId).toBeUndefined();
    }
  });

  it('shows who the server skipped before closing', async () => {
    const { fixture, el, dialog, addKpi } = await open(2);
    vi.spyOn(TestBed.inject(ScorecardDataService), 'bulkAssign').mockReturnValue(
      of({
        assigned: [{ employeeId: 3, employeeCode: 'EMP003', scorecardId: 20, itemsAdded: 1 }],
        skipped: [{ employeeId: 999, employeeCode: null, reason: 'Employee not found.' }],
      }),
    );
    dialog.mode.set('department');
    dialog.groupId.set(4);
    await settle(fixture);
    await addKpi(1);
    dialog.finalize.set(false);
    dialog.submit();
    await settle(fixture);
    expect(close).not.toHaveBeenCalled();
    expect(el.querySelector('[data-testid="bulk-summary"]')?.textContent).toContain('1 skipped');
    expect(el.textContent).toContain('#999');
    button(el, 'Done')!.click();
    expect((close.mock.calls[0][0] as AssignOutcome).message).toBe('KPIs assigned to 1 person.');
  });
});

describe('KPI assignments list', () => {
  it('shows one period, counts per status and filters by status', async () => {
    configure();
    const { fixture, el } = await render(AssignmentListComponent);
    await settle(fixture);
    // The Active period is chosen first (the period picker stays in the toolbar).
    expect(el.querySelector('mat-select[aria-label="Evaluation period"]')?.textContent).toContain(
      'Active',
    );
    // The counts sit beside the title; the table pages through the period's scorecards.
    expect(el.querySelector('app-list-summary')?.textContent).toMatch(/Total scorecards\s*\d/);
    expect(el.querySelector('app-list-pager')?.textContent).toMatch(/of\s*\d+\s*scorecards/);
    const rows = () => el.querySelectorAll('tbody tr.row');
    const all = rows().length;
    expect(all).toBeGreaterThan(0);
    // The Status choice of the Filter drawer.
    internals<{ chooseStatus(status: string): void }>(fixture).chooseStatus('Planning');
    await settle(fixture, 2);
    expect(el.querySelector('app-filter-chips')?.textContent).toContain('Planning');
    expect(rows().length).toBeLessThan(all);
    expect(Array.from(rows()).every((r) => r.textContent?.includes('Planning'))).toBe(true);
    expect(el.textContent).toContain('more weight');
    expect(
      el.querySelector(
        'a[aria-label="Open the plan of EMP019 for 2026 Q4"], a[aria-label^="Open the plan of EMP019"]',
      ),
    ).toBeTruthy();
  });
});

describe('Plan detail', () => {
  const confirm = vi.fn(() => of(true));

  function setup() {
    confirm.mockClear();
    configure([{ provide: ConfirmDialogService, useValue: { confirm } }]);
  }

  it('enables Finalize plan only when the weights add up to exactly 100%', () => {
    const items = (...weights: number[]) => weights.map((weight) => ({ weight }));
    expect(canFinalizePlan(items())).toBe(false);
    expect(canFinalizePlan(items(40, 35))).toBe(false);
    expect(canFinalizePlan(items(40, 35, 25))).toBe(true);
    expect(canFinalizePlan(items(40, 35, 25.01))).toBe(false);
    expect(canFinalizePlan(items(33.33, 33.33, 33.34))).toBe(true);
  });

  it('checks a weight typed in the table, and adds a KPI at what is left', () => {
    expect(inlineWeightError('', 60)).toBe('Enter a weight.');
    expect(inlineWeightError('0', 60)).toContain('greater than 0');
    expect(inlineWeightError('10.555', 60)).toContain('2 decimal');
    expect(inlineWeightError('40', 60)).toBeNull();
    expect(inlineWeightError('40.01', 60)).toContain('100.01%');
    expect(addedWeight({ defaultWeight: 30 }, 60)).toBe(30);
    expect(addedWeight({ defaultWeight: 30 }, 90)).toBe(10);
    expect(addedWeight({ defaultWeight: 30 }, 100)).toBe(0);
  });

  it('shows a Planning plan at 60%: banner, Finalize disabled, weights editable', async () => {
    setup();
    const { el } = await render(PlanDetailComponent, { id: '3' });
    expect(el.querySelector('h1')?.textContent).toContain('Wai Yan Soe');
    expect(el.querySelector('[data-testid="plan-total"]')?.textContent).toContain('60%');
    expect(button(el, 'Finalize plan')?.disabled).toBe(true);
    expect(el.querySelector('#plan-banner')?.textContent).toContain('60% of 100%');
    expect(el.querySelector('#plan-banner')?.textContent).toContain('40% to go');
    expect(button(el, 'Delete scorecard')).toBeTruthy();
    expect(el.querySelector('input[aria-label="Weight for OUTPUT-TASKS"]')).toBeTruthy();
    expect(el.querySelector('button[aria-label="Remove OUTPUT-TASKS"]')).toBeTruthy();
    // Add-a-KPI chips: not the ones on the plan, at most what is left.
    const chips = Array.from(el.querySelectorAll('.add-chip')).map((c) => c.textContent ?? '');
    expect(chips.some((c) => c.includes('Defect rate · 20%'))).toBe(true);
    expect(chips.some((c) => c.includes('Tasks completed'))).toBe(false);
    expect(el.querySelector('[data-testid="plan-reviewer"]')?.textContent).toContain(
      'Daniel Carter',
    );
    expect(el.querySelector('[data-testid="plan-score"]')?.textContent).toContain(
      'Scores appear once the plan is final',
    );
  });

  it('saves a weight changed in the table with the item’s rowVersion', async () => {
    setup();
    const cards = TestBed.inject(ScorecardDataService);
    const update = vi.spyOn(cards, 'updateItem');
    const { fixture, el } = await render(PlanDetailComponent, { id: '3' });
    const before = (await firstValueFrom(cards.getById(3))).items.find(
      (i) => i.kpiCode === 'OUTPUT-TASKS',
    )!;
    const input = el.querySelector<HTMLInputElement>(
      'input[aria-label="Weight for OUTPUT-TASKS"]',
    )!;
    input.value = '70';
    input.dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(update).toHaveBeenCalledWith(
      before.id,
      expect.objectContaining({ weight: 70, target: before.target, rowVersion: before.rowVersion }),
    );
    expect(el.querySelector('[data-testid="plan-total"]')?.textContent).toContain('100%');
    expect(button(el, 'Finalize plan')?.disabled).toBe(false);
  });

  it('adds a KPI from its chip', async () => {
    setup();
    const cards = TestBed.inject(ScorecardDataService);
    const assign = vi.spyOn(cards, 'assign');
    const { fixture, el } = await render(PlanDetailComponent, { id: '3' });
    (el.querySelector('button[aria-label="Add DEFECT-RATE at 20%"]') as HTMLButtonElement).click();
    await settle(fixture);
    expect(assign).toHaveBeenCalledWith({
      employeeId: 19,
      periodId: 2,
      items: [{ templateId: 2, weight: 20 }],
    });
    expect(el.querySelector('[data-testid="plan-total"]')?.textContent).toContain('80%');
  });

  it('finalizes at 100%, naming the reviewer, with the latest rowVersion', async () => {
    setup();
    const cards = TestBed.inject(ScorecardDataService);
    await firstValueFrom(
      cards.assign({ employeeId: 19, periodId: 2, items: [{ templateId: 2, weight: 40 }] }),
    );
    const finalize = vi.spyOn(cards, 'finalizePlan');
    const { fixture, el } = await render(PlanDetailComponent, { id: '3' });
    const card3 = await firstValueFrom(cards.getById(3));
    button(el, 'Finalize plan')!.click();
    await settle(fixture);

    const [{ message }] = confirm.mock.calls[0] as unknown as [{ message: string }];
    expect(message).toContain('The reviewer will be Daniel Carter');
    expect(finalize).toHaveBeenCalledWith(3, card3.rowVersion);
    expect(el.querySelector('[data-testid="plan-status"]')?.textContent).toContain('Draft');
    expect(el.querySelector('#plan-banner')?.textContent).toContain('Plan finalized');
    expect(button(el, 'Finalize plan')).toBeUndefined();
    expect(el.querySelector('input[aria-label="Weight for OUTPUT-TASKS"]')).toBeNull();
    // One history entry, "Plan finalized": no Planning → Draft status change.
    const history = el.querySelector('[aria-label="Review history"]')!;
    expect(history.querySelectorAll('li')).toHaveLength(1);
    expect(history.textContent).toContain('Plan finalized');
    expect(history.textContent).not.toContain('→');
  });

  it('is read-only after Planning, with its own banner and the timeline', async () => {
    setup();
    const { el } = await render(PlanDetailComponent, { id: '1' });
    expect(el.querySelector('#plan-banner')?.textContent).toContain('Waiting for');
    expect(el.textContent).not.toContain('so its plan is read-only');
    expect(button(el, 'Finalize plan')).toBeUndefined();
    expect(button(el, 'Delete scorecard')).toBeUndefined();
    expect(button(el, 'Print')).toBeTruthy();
    expect(el.querySelector('input[aria-label^="Weight for"]')).toBeNull();
    expect(el.querySelector('[aria-label="Review history"]')?.textContent).toContain(
      'Results submitted',
    );
  });

  it('shows the server’s conflict message with a Reload button', async () => {
    setup();
    const cards = TestBed.inject(ScorecardDataService);
    await firstValueFrom(
      cards.assign({ employeeId: 19, periodId: 2, items: [{ templateId: 2, weight: 40 }] }),
    );
    const stale: AppError = {
      code: 'Conflict',
      message: 'The record changed. Reload and try again.',
    };
    vi.spyOn(cards, 'finalizePlan').mockReturnValue(throwError(() => stale));
    const { fixture, el } = await render(PlanDetailComponent, { id: '3' });
    button(el, 'Finalize plan')!.click();
    await settle(fixture);
    const banner = el.querySelector('[role="alert"].banner')!;
    expect(banner.textContent).toContain('The record changed. Reload and try again.');
    const reload = vi.spyOn(cards, 'getById');
    (banner.querySelector('button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(reload).toHaveBeenCalledWith(3);
    expect(el.querySelector('[role="alert"].banner')).toBeNull();
  });

  it('sends an item edit with the item’s own rowVersion and caps the weight at what is left', () => {
    const item = { id: 7, unit: 'tasks', rowVersion: '5' } as ScorecardItem;
    expect(
      itemUpdateFrom(
        {
          target: '120',
          weight: '40',
          startDate: '2026-10-01',
          endDate: '2026-12-31',
          sortOrder: '',
        },
        item,
      ),
    ).toEqual({
      target: 120,
      weight: 40,
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      sortOrder: undefined,
      rowVersion: '5',
    });
    const weight = itemFields(item, 70).find((f) => f.key === 'weight')!;
    expect(weight.hint).toContain('At most 30%');
    expect(weight.rule?.({ weight: 30.01 })).toContain('100.01%');
  });
});
