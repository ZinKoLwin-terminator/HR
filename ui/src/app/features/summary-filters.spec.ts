import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialogModule } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../core/configuration/app-config';
import { PermissionService } from '../core/services/permission.service';
import { provideMockDataServices } from '../mock-services/provide-mock-data-services';
import { AnnouncementListComponent } from './announcements/announcement-list/announcement-list.component';
import { AttendanceListComponent } from './attendance/attendance-list/attendance-list.component';
import { RotationPatternsPageComponent } from './attendance/rotation-patterns/rotation-patterns-page.component';
import { ShiftsPageComponent } from './attendance/shifts/shifts-page.component';
import { ImportHistoryComponent } from './data-exchange/import-history/import-history.component';
import { EmployeeListComponent } from './employees/employee-list/employee-list.component';
import { FineTypesPageComponent } from './fines/fine-types/fine-types-page.component';
import { LeavePoliciesPageComponent } from './leave-management/leave-policies/leave-policies-page.component';
import { LeaveTypesPageComponent } from './leave-management/leave-types/leave-types-page.component';
import { BranchesPageComponent } from './organization/branches/branches-page.component';
import { CompaniesPageComponent } from './organization/companies/companies-page.component';
import { PayrollProcessingPageComponent } from './payroll/payroll-processing/payroll-processing-page.component';
import { SalaryComponentsPageComponent } from './payroll/salary-components/salary-components-page.component';
import { SalaryStructuresPageComponent } from './payroll/salary-structures/salary-structures-page.component';
import { KpiCategoriesPageComponent } from './performance-management/categories/kpi-categories-page.component';
import { EvaluationPeriodsPageComponent } from './performance-management/periods/evaluation-periods-page.component';
import { RatingBandsPageComponent } from './performance-management/rating-bands/rating-bands-page.component';
import { KpiTemplatesPageComponent } from './performance-management/templates/kpi-templates-page.component';
import { JobOpeningsPageComponent } from './recruitment/job-openings/job-openings-page.component';

const ACTIVE = ['Active', 'Inactive'];
const PAGES: { name: string; component: Type<unknown>; counts: string[] }[] = [
  { name: 'shifts', component: ShiftsPageComponent, counts: ACTIVE },
  { name: 'rotation patterns', component: RotationPatternsPageComponent, counts: ACTIVE },
  {
    name: 'attendance records',
    component: AttendanceListComponent,
    counts: ['Present', 'Late', 'Absent'],
  },
  {
    name: 'import history',
    component: ImportHistoryComponent,
    counts: ['Completed', 'With errors', 'Failed'],
  },
  {
    name: 'payroll periods',
    component: PayrollProcessingPageComponent,
    counts: ['Draft', 'Pending approval', 'Paid'],
  },
  { name: 'salary structures', component: SalaryStructuresPageComponent, counts: ACTIVE },
  {
    name: 'salary components',
    component: SalaryComponentsPageComponent,
    counts: ['Earnings', 'Deductions'],
  },
  { name: 'KPI categories', component: KpiCategoriesPageComponent, counts: ACTIVE },
  {
    name: 'evaluation periods',
    component: EvaluationPeriodsPageComponent,
    counts: ['Active', 'Draft', 'Completed'],
  },
  {
    name: 'employees',
    component: EmployeeListComponent,
    counts: ['Active', 'On probation', 'Resigned'],
  },
  {
    name: 'announcements',
    component: AnnouncementListComponent,
    counts: ['Published', 'Scheduled', 'Drafts'],
  },
  { name: 'companies', component: CompaniesPageComponent, counts: ACTIVE },
  { name: 'branches', component: BranchesPageComponent, counts: ACTIVE },
  { name: 'fine types', component: FineTypesPageComponent, counts: ACTIVE },
  { name: 'leave types', component: LeaveTypesPageComponent, counts: ACTIVE },
  { name: 'leave policies', component: LeavePoliciesPageComponent, counts: ACTIVE },
  { name: 'KPI templates', component: KpiTemplatesPageComponent, counts: ACTIVE },
  { name: 'rating bands', component: RatingBandsPageComponent, counts: ACTIVE },
];

async function settle(fixture: ComponentFixture<unknown>, rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
  }
}

const buttons = (el: HTMLElement) => [
  ...el.querySelectorAll<HTMLButtonElement>('app-list-summary button'),
];
const labelOf = (b: Element) => b.querySelector('.summary__label')!.textContent!.trim();
const valueOf = (b: Element) => b.querySelector('.summary__value')!.textContent!.trim();
const pressed = (el: HTMLElement) =>
  buttons(el)
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map(labelOf);
const chips = (el: HTMLElement) =>
  el.querySelector('app-filter-chips')?.textContent?.replace(/\s+/g, ' ') ?? '';
/** The rows the list says it has: its pager's (or footer's) total. */
function listed(el: HTMLElement): number | null {
  const pager = el.querySelector('.pager__range, .mat-mdc-paginator-range-label')?.textContent;
  const match = pager?.match(/of\s+(\d+)/) ?? el.textContent?.match(/(\d+) bands?\b/);
  return match ? Number(match[1]) : null;
}

describe('summary counts as filter shortcuts', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: PermissionService, useValue: { can: () => true } },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  it.each(PAGES)('$name: each count filters the list and clears it again', async (page) => {
    const fixture = TestBed.createComponent(page.component);
    await settle(fixture, 6);
    const el = fixture.nativeElement as HTMLElement;
    const [total, ...counts] = buttons(el);
    expect(labelOf(total)).toMatch(/^Total /);
    expect(counts.map(labelOf)).toEqual(page.counts);
    expect(pressed(el)).toEqual([labelOf(total)]);

    for (const label of page.counts) {
      const button = () => buttons(el).find((b) => labelOf(b) === label)!;
      const count = Number(valueOf(button()));
      const before = chips(el);

      button().click();
      await settle(fixture);
      expect(pressed(el)).toEqual([label]);
      expect(chips(el)).not.toBe(before);
      const shown = listed(el);
      if (count > 0 && shown !== null) expect(shown).toBe(count);

      button().click();
      await settle(fixture);
      expect(pressed(el)).toEqual([labelOf(total)]);
      expect(chips(el)).toBe(before);
    }
  });

  it('switches late arrivals and early departures, where one always applies', async () => {
    const fixture = TestBed.createComponent(AttendanceListComponent);
    const picked: string[] = [];
    fixture.componentRef.setInput('mode', 'late');
    fixture.componentInstance.modeChange.subscribe((mode) => picked.push(mode));
    await settle(fixture, 6);
    const el = fixture.nativeElement as HTMLElement;
    expect(pressed(el)).toEqual(['Late arrivals']);
    buttons(el)[0].click();
    buttons(el)[1].click();
    expect(picked).toEqual(['early']);
  });

  it('opens the structure cards when a count is chosen in Compare', async () => {
    const fixture = TestBed.createComponent(SalaryStructuresPageComponent);
    await settle(fixture, 6);
    const el = fixture.nativeElement as HTMLElement;
    const tab = (name: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button.tab')].find(
        (b) => b.textContent?.trim() === name,
      )!;
    tab('Compare').click();
    await settle(fixture);
    expect(pressed(el)).toEqual([]);
    buttons(el)[1].click();
    await settle(fixture);
    expect(tab('Structures').getAttribute('aria-pressed')).toBe('true');
    expect(pressed(el)).toEqual(['Active']);
  });

  it('keeps the total plain on a list without Active / Inactive rows', async () => {
    const fixture = TestBed.createComponent(JobOpeningsPageComponent);
    await settle(fixture, 6);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.summary__label')?.textContent).toContain('Total job openings');
    expect(buttons(el)).toHaveLength(0);
  });
});
