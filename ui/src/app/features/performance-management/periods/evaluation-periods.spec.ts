import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { AppError } from '../../../core/models/common.models';
import { EvaluationPeriod, Scorecard } from '../../../core/models/kpi.models';
import { CompanyRef } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { EvaluationPeriodDataService } from '../../../core/services/data/kpi-data.services';
import {
  EvaluationPeriodDetailsData,
  EvaluationPeriodDetailsDialogComponent,
} from './evaluation-period-details-dialog.component';
import {
  EvaluationPeriodFormData,
  EvaluationPeriodFormDialogComponent,
} from './evaluation-period-form-dialog.component';
import {
  PeriodFormValues,
  barGeometry,
  canDeletePeriod,
  canEditPeriod,
  checkPeriodForm,
  dateRange,
  dueOffsetText,
  fieldsLocked,
  firstFreeSlot,
  longDate,
  nextCommand,
  periodFormNotice,
  periodProgress,
  periodSlots,
  relativeText,
  scorecardFunnels,
  scorecardSummary,
  slotTaken,
  timelineWindow,
  todayOffset,
} from './evaluation-period-view';

const STATUSES = ['Draft', 'Active', 'Completed', 'Closed'] as const;

const period = (
  id: number,
  name: string,
  start: string,
  end: string,
  over: Partial<EvaluationPeriod> = {},
): EvaluationPeriod => ({
  id,
  companyId: 1,
  name,
  periodType: 'Quarterly',
  startDate: start,
  endDate: end,
  submissionDueDate: null,
  requiresHrReview: false,
  status: 'Draft',
  rowVersion: '4',
  ...over,
});

const Q3 = period(1, '2026 Q3', '2026-07-01', '2026-09-30', { status: 'Closed' });
const Q4 = period(2, '2026 Q4', '2026-10-01', '2026-12-31', {
  status: 'Active',
  submissionDueDate: '2027-01-14',
});
const H1 = period(3, '2027 H1', '2027-01-01', '2027-06-30', { periodType: 'Half-Yearly' });
const PERIODS = [Q3, Q4, H1];
const COMPANIES = [
  { id: 1, code: 'AHT', name: 'APEX Technologies', status: 'Active' },
] as CompanyRef[];

describe('Evaluation period rules', () => {
  it('edits Draft and Active periods, deletes only Draft ones', () => {
    expect(STATUSES.map((s) => canEditPeriod({ status: s }))).toEqual([true, true, false, false]);
    expect(STATUSES.map((s) => canDeletePeriod({ status: s }))).toEqual([
      true,
      false,
      false,
      false,
    ]);
  });

  it('locks company, type, dates and HR review once Active, and says so', () => {
    expect(fieldsLocked(null)).toBe(false);
    expect(fieldsLocked('Draft')).toBe(false);
    expect(fieldsLocked('Active')).toBe(true);
    expect(periodFormNotice('Active')).toContain('only its name and submission due date');
    expect(periodFormNotice('Draft')).toBeNull();
  });

  it('offers Activate, Complete, then Close (destructive), and nothing once Closed', () => {
    expect(STATUSES.map((s) => nextCommand(s)?.command ?? null)).toEqual([
      'activate',
      'complete',
      'close',
      null,
    ]);
    expect(nextCommand('Draft')!.message(H1)).toContain('can no longer be changed');
    expect(nextCommand('Active')!.message(Q4)).toContain(
      'except on a scorecard a reviewer returns',
    );
    expect(nextCommand('Completed')!.destructive).toBe(true);
    expect(nextCommand('Completed')!.message(Q4)).toContain('becomes final');
  });
});

describe('Evaluation period dates in words', () => {
  it('writes ranges within and across a year', () => {
    expect(longDate('2027-01-14')).toBe('14 Jan 2027');
    expect(dateRange('2026-10-01', '2026-12-31')).toBe('1 Oct – 31 Dec 2026');
    expect(dateRange('2026-11-01', '2027-01-31')).toBe('1 Nov 2026 – 31 Jan 2027');
  });

  it('says where a period stands against today', () => {
    expect(relativeText(Q4, '2026-11-23')).toBe('38 days left');
    expect(relativeText(H1, '2026-11-23')).toBe('Starts in 39 days');
    expect(relativeText(Q3, '2026-11-23')).toBe('Ended 30 Sep 2026');
    expect(relativeText(Q4, '2026-12-31')).toBe('Ends today');
  });

  it('counts the day of the period', () => {
    expect(periodProgress(Q4, '2026-11-23')).toMatchObject({ day: 54, total: 92, left: 38 });
    expect(periodProgress(Q4, '2027-01-05')).toMatchObject({ day: 92, left: 0 });
  });

  it('describes the submission window', () => {
    expect(dueOffsetText('2026-12-31', '2027-01-14')).toBe('14 days after the end');
    expect(dueOffsetText('2026-12-31', '2026-12-31')).toBe('on the end date');
    expect(dueOffsetText('2026-12-31', '2026-12-30')).toBe('1 day before the end');
  });
});

describe('Scorecards per period', () => {
  const card = (
    periodId: number,
    status: Scorecard['status'],
    overallScore: number | null = null,
  ) => ({ periodId, status, overallScore }) as Scorecard;

  it('counts each stage reached, and averages the finalized scores', () => {
    const funnels = scorecardFunnels([
      card(2, 'Draft'),
      card(2, 'Returned'),
      card(2, 'Submitted'),
      card(2, 'Under Review'),
      card(2, 'Approved'),
      card(2, 'Finalized', 80),
      card(2, 'Finalized', 85),
      card(1, 'Finalized', null),
    ]);
    expect(funnels.get(2)).toEqual({
      assigned: 7,
      submitted: 5,
      approved: 3,
      finalized: 2,
      averageScore: 82.5,
    });
    expect(funnels.get(1)?.averageScore).toBeNull();
    expect(funnels.has(3)).toBe(false);
  });

  it('summarizes the list cell by status', () => {
    const f = { assigned: 58, submitted: 9, approved: 4, finalized: 0, averageScore: null };
    expect(scorecardSummary('Active', f)).toEqual({ text: '9 of 58 submitted', pct: 16 });
    expect(scorecardSummary('Closed', { ...f, finalized: 53, averageScore: 82.4 }).text).toBe(
      '53 finalized · avg 82.4',
    );
    expect(scorecardSummary('Draft', { ...f, assigned: 0 }).text).toBe('Not started');
    expect(scorecardSummary('Closed', null)).toEqual({ text: '–', pct: null });
  });
});

describe('Quick fill', () => {
  it('knows the standard periods of each type', () => {
    expect(periodSlots('Quarterly', 2027).map((s) => [s.name, s.start, s.end])).toEqual([
      ['2027 Q1', '2027-01-01', '2027-03-31'],
      ['2027 Q2', '2027-04-01', '2027-06-30'],
      ['2027 Q3', '2027-07-01', '2027-09-30'],
      ['2027 Q4', '2027-10-01', '2027-12-31'],
    ]);
    expect(periodSlots('Half-Yearly', 2027).map((s) => s.end)).toEqual([
      '2027-06-30',
      '2027-12-31',
    ]);
    expect(periodSlots('Monthly', 2028)[1]).toMatchObject({ name: 'Feb 2028', end: '2028-02-29' });
    expect(periodSlots('Yearly', 2027)).toHaveLength(1);
    expect(periodSlots('Custom', 2027)).toEqual([]);
  });

  it('marks a slot taken by an overlapping period of the type or by its name', () => {
    const [q1, , , q4] = periodSlots('Quarterly', 2026);
    expect(slotTaken(q4, 'Quarterly', PERIODS)).toBe(true);
    expect(slotTaken(q1, 'Quarterly', PERIODS)).toBe(false);
    // A Half-Yearly period does not take a quarter.
    expect(slotTaken(periodSlots('Quarterly', 2027)[0], 'Quarterly', PERIODS)).toBe(false);
  });

  it('prefills the first free standard period from today on', () => {
    expect(firstFreeSlot('Quarterly', '2026-11-23', PERIODS)?.name).toBe('2027 Q1');
    expect(firstFreeSlot('Half-Yearly', '2026-11-23', PERIODS)?.name).toBe('2026 H2');
    expect(firstFreeSlot('Custom', '2026-11-23', PERIODS)).toBeNull();
  });
});

describe('Evaluation period form checks', () => {
  const values = (v: Partial<PeriodFormValues>): PeriodFormValues => ({
    companyId: 1,
    name: '2027 Q1',
    periodType: 'Quarterly',
    startDate: '2027-01-01',
    endDate: '2027-03-31',
    submissionDueDate: '2027-04-14',
    ...v,
  });
  const ctx = { others: PERIODS, companyName: 'APEX Technologies', original: null };

  it('passes a free period with a unique name', () => {
    const c = checkPeriodForm(values({}), ctx);
    expect(c.errors).toEqual({});
    expect(c.checks.map((x) => x.tone)).toEqual(['ok', 'ok', 'ok']);
    expect(c.checks[2].text).toBe('Submissions due 14 Apr 2027, 14 days after the end');
  });

  it('flags an overlap with the same type, a taken name and an early due date', () => {
    const c = checkPeriodForm(
      values({
        name: '2026 Q4',
        startDate: '2026-11-01',
        endDate: '2027-01-31',
        submissionDueDate: '2026-10-15',
      }),
      ctx,
    );
    expect(c.clash?.name).toBe('2026 Q4');
    expect(c.errors.startDate?.text).toBe('Overlaps 2026 Q4');
    expect(c.errors.name?.text).toBe('2026 Q4 already exists in APEX Technologies');
    expect(c.errors.submissionDueDate?.text).toBe('Must be on or after the start date');
    expect(c.checks.filter((x) => x.tone === 'error')).toHaveLength(3);
    expect(c.checks[0].text).toContain('(1 Oct – 31 Dec 2026)');
  });

  it('allows another type over the same dates', () => {
    const c = checkPeriodForm(
      values({
        periodType: 'Monthly',
        name: 'Oct 2026',
        startDate: '2026-10-01',
        endDate: '2026-10-31',
        submissionDueDate: null,
      }),
      ctx,
    );
    expect(c.errors).toEqual({});
    expect(c.checks.at(-1)?.tone).toBe('info');
  });

  it('warns, without blocking, about a due date before the end', () => {
    const c = checkPeriodForm(values({ submissionDueDate: '2027-03-15' }), ctx);
    expect(c.errors).toEqual({});
    expect(c.checks.some((x) => x.tone === 'warning')).toBe(true);
  });

  it('requires the fields, and the end after the start', () => {
    const empty = checkPeriodForm(
      values({ companyId: null, name: ' ', startDate: null, endDate: null }),
      ctx,
    );
    expect(Object.keys(empty.errors).sort()).toEqual(['companyId', 'endDate', 'name', 'startDate']);
    expect(empty.errors.name?.required).toBe(true);
    const backwards = checkPeriodForm(values({ endDate: '2027-01-01' }), ctx);
    expect(backwards.errors.endDate?.text).toBe('Must be after the start date');
  });

  it('skips the overlap check when the saved dates are unchanged, as the server does', () => {
    const clashing = period(9, 'Old', '2026-12-01', '2027-02-28', { status: 'Active' });
    const c = checkPeriodForm(
      values({ name: 'Old', startDate: clashing.startDate, endDate: clashing.endDate }),
      { ...ctx, original: clashing },
    );
    expect(c.errors.startDate).toBeUndefined();
  });
});

describe('Timeline geometry', () => {
  it('spans two calendar years with today inside', () => {
    expect(timelineWindow('2026-11-23')).toMatchObject({ start: '2026-01-01', end: '2027-12-31' });
    expect(timelineWindow('2027-02-10').start).toBe('2026-01-01');
    expect(timelineWindow('2027-08-10').start).toBe('2027-01-01');
    expect(timelineWindow('2026-11-23').months[12]).toMatchObject({ label: 'Jan', year: 2027 });
  });

  it('places and clips bars, and hides those outside', () => {
    const w = { start: '2026-01-01', end: '2027-12-31' };
    const h1 = barGeometry('2026-01-01', '2026-06-30', w)!;
    expect(h1.left).toBe(0);
    expect(h1.width).toBeCloseTo((181 / 730) * 100, 5);
    expect(barGeometry('2025-12-01', '2026-01-31', w)!.left).toBe(0);
    expect(barGeometry('2028-01-01', '2028-03-31', w)).toBeNull();
    expect(todayOffset('2025-12-31', w)).toBeNull();
  });
});

describe('EvaluationPeriodFormDialogComponent', () => {
  function setup(
    over: Partial<EvaluationPeriodFormData> = {},
    service: Partial<EvaluationPeriodDataService> = {},
  ) {
    const close = vi.fn();
    const data: EvaluationPeriodFormData = {
      period: null,
      companies: COMPANIES,
      periods: PERIODS,
      defaultCompanyId: 1,
      today: '2026-11-23',
      canDelete: false,
      ...over,
    };
    TestBed.configureTestingModule({
      imports: [EvaluationPeriodFormDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
        { provide: EvaluationPeriodDataService, useValue: service },
        { provide: ConfirmDialogService, useValue: { confirmDelete: () => of(true) } },
      ],
    });
    const fixture = TestBed.createComponent(EvaluationPeriodFormDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const input = (id: string) => el.querySelector<HTMLInputElement>(`#${id}`)!;
    const type = (id: string, value: string) => {
      input(id).value = value;
      input(id).dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const button = (text: string) =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === text,
      )!;
    const save = () => {
      el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      fixture.detectChanges();
    };
    return { fixture, el, input, type, button, save, close };
  }

  it('prefills the first free quarter, with the due date 14 days after the end', () => {
    const { input, button, el, fixture } = setup();
    expect(input('period-name').value).toBe('2027 Q1');
    expect(input('period-start').value).not.toBe('');
    expect(el.textContent).toContain('1 Jan – 31 Mar 2027 · due 14 Apr 2027');
    // 2026 Q3 and Q4 exist: their quick-fill buttons are off in 2026.
    button('chevron_left').click();
    fixture.detectChanges();
    expect(el.querySelector<HTMLButtonElement>('button[aria-label="2026 Q4"]')!.disabled).toBe(
      true,
    );
    expect(el.querySelector<HTMLButtonElement>('button[aria-label="2026 Q1"]')!.disabled).toBe(
      false,
    );
  });

  it('shows an overlap and a taken name as they happen, and does not save', () => {
    const create = vi.fn();
    const { el, button, fixture, save } = setup({}, { create });
    button('chevron_left').click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button[aria-label="2026 Q1"]')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('No overlap with other Quarterly periods');
    (fixture.componentInstance as unknown as { onName(v: string): void }).onName('2026 Q4');
    fixture.detectChanges();
    expect(el.textContent).toContain('2026 Q4 already exists in APEX Technologies');
    expect(el.textContent).toContain('1 field needs your attention');
    save();
    expect(create).not.toHaveBeenCalled();
  });

  it('creates a Draft period from the values', () => {
    const created = period(7, '2027 Q1', '2027-01-01', '2027-03-31');
    const create = vi.fn(() => of(created));
    const { save, close } = setup({}, { create });
    save();
    expect(create).toHaveBeenCalledWith({
      companyId: 1,
      name: '2027 Q1',
      periodType: 'Quarterly',
      startDate: '2027-01-01',
      endDate: '2027-03-31',
      submissionDueDate: '2027-04-14',
      requiresHrReview: false,
      status: 'Draft',
    });
    expect(close).toHaveBeenCalledWith({ action: 'saved', period: created });
  });

  it('locks company, type, dates and HR review of an Active period, and saves its rowVersion', () => {
    const update = vi.fn(() => of(Q4));
    const { el, input, type, save } = setup({ period: Q4 }, { update });
    expect(el.querySelector('[role="note"]')?.textContent).toContain(
      'only its name and submission due date',
    );
    expect(input('period-start').disabled).toBe(true);
    expect(input('period-end').disabled).toBe(true);
    expect(input('period-name').disabled).toBe(false);
    expect(input('period-due').disabled).toBe(false);
    expect(
      [...el.querySelectorAll<HTMLButtonElement>('[role="radio"]')].every((b) => b.disabled),
    ).toBe(true);
    expect(el.querySelector('mat-slide-toggle button')?.hasAttribute('disabled')).toBe(true);
    // No quick fill for a locked period.
    expect(el.textContent).not.toContain('Quick fill');
    type('period-name', '2026 Q4 (renamed)');
    save();
    expect(update).toHaveBeenCalledWith(2, {
      companyId: 1,
      name: '2026 Q4 (renamed)',
      periodType: 'Quarterly',
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      submissionDueDate: '2027-01-14',
      requiresHrReview: false,
      rowVersion: '4',
    });
  });

  it("shows the server's conflict above the form", () => {
    const error: AppError = {
      code: 'Conflict',
      message:
        'The dates overlap period "2027 Q1" (2027-01-01 to 2027-03-31), which is also Quarterly.',
    };
    const { el, save } = setup({}, { create: () => throwError(() => error) });
    save();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('overlap period "2027 Q1"');
  });
});

describe('EvaluationPeriodDetailsDialogComponent', () => {
  function render(over: Partial<EvaluationPeriodDetailsData>) {
    TestBed.configureTestingModule({
      imports: [EvaluationPeriodDetailsDialogComponent],
      providers: [
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            period: Q4,
            companyName: 'APEX Technologies',
            funnel: { assigned: 58, submitted: 9, approved: 4, finalized: 0, averageScore: null },
            today: '2026-11-23',
            canEdit: true,
            canCommand: true,
            ...over,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EvaluationPeriodDetailsDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    // A button's label without its icon's ligature text.
    const actions = [...el.querySelectorAll('mat-dialog-actions button')].map((b) => {
      const copy = b.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('mat-icon').forEach((icon) => icon.remove());
      return copy.textContent!.trim();
    });
    return { el, actions };
  }

  it('shows the lifecycle step, the facts and the scorecard funnel', () => {
    const { el, actions } = render({});
    expect(el.querySelector('[aria-current="step"]')?.textContent).toContain('Active');
    expect(el.textContent).toContain('Quarterly · 92 days');
    expect(el.textContent).toContain('14 days after the end');
    expect(el.textContent).toContain('Manager approved');
    expect(actions).toEqual(['Close', 'Edit', 'Complete period']);
  });

  it('offers the step that fits the status, and no Edit once Completed or Closed', () => {
    expect(render({ period: H1 }).actions).toEqual(['Close', 'Edit', 'Activate period']);
    TestBed.resetTestingModule();
    expect(render({ period: { ...Q3, status: 'Completed' }, canEdit: false }).actions).toEqual([
      'Close',
      'Close period',
    ]);
    TestBed.resetTestingModule();
    expect(render({ period: Q3, canEdit: false }).actions).toEqual(['Close']);
    TestBed.resetTestingModule();
    expect(render({ period: Q3, canEdit: false, funnel: null }).el.textContent).toContain(
      'could not be loaded',
    );
  });
});
