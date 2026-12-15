import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, throwError } from 'rxjs';
import { KpiCategory, KpiTemplate } from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { KpiTemplateDataService } from '../../../core/services/data/kpi-data.services';
import { KpiRuleInput } from '../../../core/utilities/kpi-calculation';
import { MOCK_KPI_TEMPLATES } from '../../../mock-data/kpi/kpi-templates.mock';
import { exampleRows } from './kpi-template-details-dialog.component';
import {
  KpiTemplateFormData,
  KpiTemplateFormDialogComponent,
} from './kpi-template-form-dialog.component';
import {
  TemplateFormValues,
  capAdvice,
  exampleResults,
  formValuesOf,
  requestOf,
  ruleOf,
  ruleOfTemplate,
  ruleSentence,
  scoringSummary,
  targetText,
  templateFormErrors,
  tryResult,
} from './kpi-template-view';

const seed = (code: string): KpiTemplate => MOCK_KPI_TEMPLATES.find((t) => t.code === code)!;
const attendance = seed('ATTENDANCE-RATE');
const defects = seed('DEFECT-RATE');
const rating = seed('CUSTOMER-RATING');

const rule = (over: Partial<KpiRuleInput>): KpiRuleInput => ({
  measurementType: 'Number',
  direction: 'Higher Is Better',
  scoringMethod: 'Direct Percentage',
  target: 100,
  rangeMin: null,
  rangeMax: null,
  maxRating: null,
  maxAchievementPct: null,
  ...over,
});

const form = (over: Partial<TemplateFormValues>): TemplateFormValues => ({
  ...formValuesOf(null),
  code: 'TST-1',
  name: 'Test',
  categoryId: 1,
  defaultTarget: '100',
  ...over,
});

describe('KPI template rules in words', () => {
  it('summarises how each template is scored', () => {
    expect(scoringSummary(attendance)).toEqual({
      icon: 'arrow_upward',
      title: 'Higher is better',
      detail: 'Capped at 105%',
    });
    expect(scoringSummary(seed('OUTPUT-TASKS')).detail).toBe('No cap');
    expect(scoringSummary(defects).title).toBe('Lower is better');
    expect(scoringSummary(seed('BUDGET-ADHERENCE')).title).toBe('Exact target');
    expect(scoringSummary(rating)).toMatchObject({ title: 'Rating 0–5', detail: 'rating ÷ 5' });
    expect(scoringSummary(seed('TRAINING-DONE')).title).toBe('Yes / no');
    expect(scoringSummary(seed('RESPONSE-HOURS'))).toMatchObject({
      title: 'Inside a range',
      detail: '2–4 hours scores 100%',
    });
  });

  it('shows the target with its unit; a range shows the range, yes/no shows Done', () => {
    expect(targetText(attendance)).toBe('95%');
    expect(targetText(seed('BUDGET-ADHERENCE'))).toBe('50,000 MMK');
    expect(targetText(seed('RESPONSE-HOURS'))).toBe('2–4 hours');
    expect(targetText(seed('TRAINING-DONE'))).toBe('Done');
  });

  it('explains the rule in one sentence', () => {
    expect(ruleSentence(ruleOfTemplate(attendance), '%')).toBe(
      'Reaching 95% scores 100%; more scores higher. Never more than 105%.',
    );
    expect(ruleSentence(ruleOfTemplate(rating), 'points')).toContain('a 3 scores 60%');
    expect(
      ruleSentence(
        rule({
          direction: 'Lower Is Better',
          scoringMethod: 'Capped Percentage',
          target: 0,
          maxAchievementPct: 120,
        }),
        null,
      ),
    ).toContain('Only a result of 0 scores 100%');
    expect(ruleSentence(rule({}), null)).toContain('1000% safety ceiling');
  });

  it('warns about a cap below 100%, or one that cannot change anything', () => {
    expect(capAdvice(ruleOfTemplate(attendance))).toBeNull();
    expect(
      capAdvice(rule({ scoringMethod: 'Capped Percentage', maxAchievementPct: 90 })),
    ).toContain('even a perfect result scores only 90%');
    expect(
      capAdvice(
        rule({
          scoringMethod: 'Capped Percentage',
          direction: 'Exact Target',
          maxAchievementPct: 120,
        }),
      ),
    ).toContain('never scores above 100%');
  });
});

describe('Trying a result', () => {
  const att = ruleOfTemplate(attendance);

  it('matches the ATTENDANCE-RATE table of the rules sheet', () => {
    expect(tryResult(att, 10, 80)).toMatchObject({
      achievement: 84.21,
      points: 8.42,
      formula: '80 ÷ 95 × 100',
    });
    expect(tryResult(att, 10, 95)).toMatchObject({ achievement: 100, points: 10 });
    expect(tryResult(att, 10, 99)).toMatchObject({ achievement: 104.21, points: 10.42 });
    expect(tryResult(att, 10, 100)).toMatchObject({
      achievement: 105,
      points: 10.5,
      note: 'Cut to the 105% cap',
      capped: true,
    });
  });

  it('lower is better: a result of 0 scores the cap; with a target of 0 only 0 scores', () => {
    const d = ruleOfTemplate(defects);
    expect(tryResult(d, 20, 0)).toMatchObject({ achievement: 120, points: 24 });
    expect(tryResult(d, 20, 10)).toMatchObject({ achievement: 50, formula: '5 ÷ 10 × 100' });
    expect(tryResult(d, 20, -1)).toMatchObject({ ok: false });
    const zero = { ...d, target: 0 };
    expect(tryResult(zero, 20, 0)).toMatchObject({ achievement: 100 });
    expect(tryResult(zero, 20, 1)).toMatchObject({ achievement: 0 });
  });

  it('a rating may have decimals, and must stay on the scale', () => {
    const r = ruleOfTemplate(rating);
    expect(tryResult(r, 25, 4)).toMatchObject({ achievement: 80, points: 20 });
    expect(tryResult(r, 25, 4.3)).toMatchObject({ achievement: 86, points: 21.5 });
    expect(tryResult(r, 25, 6)).toMatchObject({
      ok: false,
      message: 'The rating must be between 0 and 5.',
    });
  });

  it('cuts an uncapped percent of target at the safety ceiling', () => {
    expect(tryResult(rule({}), 30, 1500)).toMatchObject({
      achievement: 1000,
      note: 'Cut to the 1000% safety ceiling',
    });
  });

  it('scores a range inside, below and above it', () => {
    const r = ruleOfTemplate(seed('RESPONSE-HOURS'));
    expect(tryResult(r, 15, 3)).toMatchObject({ achievement: 100 });
    expect(tryResult(r, 15, 1.5)).toMatchObject({ achievement: 75 });
    expect(tryResult(r, 15, 5)).toMatchObject({ achievement: 80 });
  });

  it('accepts only 0 or 1 for yes/no', () => {
    const r = ruleOfTemplate(seed('TRAINING-DONE'));
    expect(tryResult(r, 10, 1)).toMatchObject({ achievement: 100, points: 10 });
    expect(tryResult(r, 10, 0)).toMatchObject({ achievement: 0 });
    expect(tryResult(r, 10, 0.5)).toMatchObject({ ok: false });
  });

  it('picks example results, none above 100 for a percentage', () => {
    expect(exampleResults(ruleOfTemplate(attendance), 'Percentage')).toEqual([80, 95, 99, 100]);
    expect(exampleResults(ruleOfTemplate(seed('TRAINING-DONE')), 'Boolean')).toEqual([0, 1]);
    const rows = exampleRows(defects);
    expect(rows[0]).toMatchObject({ actual: 0, label: '0%' });
    expect(rows[0].result).toMatchObject({ achievement: 120 });
  });
});

describe('KPI template form checks', () => {
  it('accepts a consistent template', () => {
    expect(templateFormErrors(form({}), [])).toEqual({});
  });

  it('checks required fields, the code and duplicates', () => {
    expect(templateFormErrors(form({ name: '', code: '', categoryId: null }), [])).toMatchObject({
      name: 'Enter a KPI name',
      code: 'Enter a code',
      categoryId: 'Choose a category',
    });
    expect(templateFormErrors(form({ code: '-X' }), []).code).toContain(
      'letters, numbers and dashes',
    );
    expect(templateFormErrors(form({ code: 'TST-1' }), [{ code: 'tst-1' }]).code).toBe(
      'TST-1 is already used',
    );
  });

  it('checks decimal places: 4 for targets and ranges, 2 for the cap and weight', () => {
    expect(templateFormErrors(form({ defaultTarget: '1.23456' }), []).defaultTarget).toBe(
      'Use at most 4 decimal places',
    );
    expect(templateFormErrors(form({ defaultTarget: '1.2340' }), []).defaultTarget).toBeUndefined();
    expect(
      templateFormErrors(
        form({ scoringMethod: 'Capped Percentage', maxAchievementPct: '105.123' }),
        [],
      ).maxAchievementPct,
    ).toBe('Use at most 2 decimal places');
    expect(templateFormErrors(form({ defaultWeight: '10.555' }), []).defaultWeight).toBe(
      'Use at most 2 decimal places',
    );
  });

  it('keeps the weight above 0 and up to 100', () => {
    expect(templateFormErrors(form({ defaultWeight: '0' }), []).defaultWeight).toBe(
      'Above 0 and up to 100',
    );
    expect(templateFormErrors(form({ defaultWeight: '100.01' }), []).defaultWeight).toBe(
      'Above 0 and up to 100',
    );
    expect(templateFormErrors(form({ defaultWeight: '100' }), []).defaultWeight).toBeUndefined();
  });

  it('checks the rule as the API does', () => {
    // A cap for Capped and for Lower is better, between 1 and 500.
    expect(
      templateFormErrors(form({ scoringMethod: 'Capped Percentage' }), []).maxAchievementPct,
    ).toBe('Percent, capped needs a cap');
    expect(
      templateFormErrors(
        form({ scoringMethod: 'Capped Percentage', direction: 'Lower Is Better' }),
        [],
      ).maxAchievementPct,
    ).toContain('a result of 0 scores it');
    expect(
      templateFormErrors(form({ scoringMethod: 'Capped Percentage', maxAchievementPct: '501' }), [])
        .maxAchievementPct,
    ).toContain('between 1 and 500');
    // Higher is better and Exact target need a target above 0; Lower is better may have 0.
    expect(templateFormErrors(form({ defaultTarget: '0' }), []).defaultTarget).toContain(
      'greater than 0',
    );
    expect(
      templateFormErrors(
        form({
          scoringMethod: 'Capped Percentage',
          direction: 'Lower Is Better',
          defaultTarget: '0',
          maxAchievementPct: '120',
        }),
        [],
      ),
    ).toEqual({});
    expect(templateFormErrors(form({ defaultTarget: '-1' }), []).defaultTarget).toContain(
      'negative',
    );
    // A range from above 0, to above from; the target is optional there.
    const range = form({
      scoringMethod: 'Range Based',
      defaultTarget: '',
      rangeMin: '0',
      rangeMax: '4',
    });
    expect(templateFormErrors(range, []).rangeMin).toContain('greater than 0');
    expect(templateFormErrors({ ...range, rangeMin: '5' }, []).rangeMax).toContain(
      'greater than the range minimum',
    );
    expect(templateFormErrors({ ...range, rangeMin: '2' }, [])).toEqual({});
    // The top of a rating scale above 0.
    expect(
      templateFormErrors(
        form({ scoringMethod: 'Rating Based', maxRating: '0', defaultTarget: '5' }),
        [],
      ).maxRating,
    ).toContain('greater than 0');
  });

  it('fills in what the method fixes and leaves out the fields it does not use', () => {
    // Rating: Higher Is Better is sent although it is not shown (the API checks it).
    const r = ruleOf(
      form({ scoringMethod: 'Rating Based', direction: 'Lower Is Better', maxRating: '5' }),
    );
    expect(r).toMatchObject({
      measurementType: 'Rating',
      direction: 'Higher Is Better',
      maxRating: 5,
    });
    const yesNo = requestOf(form({ scoringMethod: 'Boolean', defaultTarget: '', unit: 'x' }));
    expect(yesNo).toMatchObject({
      measurementType: 'Boolean',
      direction: 'Higher Is Better',
      defaultTarget: 1,
      unit: null,
    });
    const capped = requestOf(
      form({ measurementType: 'Percentage', maxRating: '5', rangeMin: '1', unit: 'pts' }),
    );
    expect(capped).toMatchObject({
      unit: '%',
      maxRating: null,
      rangeMin: null,
      maxAchievementPct: null,
    });
    const range = requestOf(
      form({ scoringMethod: 'Range Based', defaultTarget: '', rangeMin: '2', rangeMax: '4' }),
    );
    expect(range).toMatchObject({
      direction: 'Range Based',
      defaultTarget: 0,
      rangeMin: 2,
      rangeMax: 4,
    });
  });
});

describe('KpiTemplateFormDialogComponent', () => {
  const categories = [
    { id: 1, code: 'PRODUCTIVITY', name: 'Productivity', status: 'Active' },
    { id: 2, code: 'OLD', name: 'Old', status: 'Inactive' },
  ] as KpiCategory[];

  function setup(
    over: Partial<KpiTemplateFormData> = {},
    service: Partial<KpiTemplateDataService> = {},
  ) {
    const close = vi.fn();
    const data: KpiTemplateFormData = {
      template: null,
      others: [{ code: 'ATTENDANCE-RATE' }],
      categories,
      departments: [{ id: 4, code: 'ENG', name: 'Engineering' } as never],
      canDelete: false,
      ...over,
    };
    TestBed.configureTestingModule({
      imports: [KpiTemplateFormDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
        { provide: KpiTemplateDataService, useValue: service },
        { provide: ConfirmDialogService, useValue: { confirmDelete: () => of(true) } },
      ],
    });
    const fixture = TestBed.createComponent(KpiTemplateFormDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const type = (id: string, value: string) => {
      const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const press = (text: string) => {
      const button = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.replace(/\s+/g, ' ').trim().includes(text),
      );
      if (!button) throw new Error(`No button "${text}"`);
      button.click();
      fixture.detectChanges();
    };
    const save = () => {
      el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      fixture.detectChanges();
    };
    const component = fixture.componentInstance as unknown as {
      patch(v: Partial<TemplateFormValues>): void;
    };
    const patch = (v: Partial<TemplateFormValues>) => {
      component.patch(v);
      fixture.detectChanges();
    };
    return { fixture, el, type, press, save, close, patch };
  }

  it('shows no error before Save, then lists them and does not call the server', () => {
    const create = vi.fn();
    const { el, type, press, save } = setup({}, { create });
    type('tpl-name', 'Attendance rate');
    type('tpl-code', 'attendance-rate');
    press('Percent, capped');
    type('tpl-target', '95');
    type('tpl-weight', '0');
    expect(el.textContent).not.toContain('already used');
    save();
    expect(el.querySelector<HTMLInputElement>('#tpl-code')!.value).toBe('ATTENDANCE-RATE');
    expect(el.textContent).toContain('Fix before saving');
    expect(el.textContent).toContain('ATTENDANCE-RATE is already used');
    expect(el.textContent).toContain('Percent, capped needs a cap');
    expect(el.textContent).toContain('Above 0 and up to 100');
    expect(el.textContent).toContain('4 fields need your attention'); // + the category
    expect(create).not.toHaveBeenCalled();
  });

  it('switches Percent of target to Percent, capped when lower is better is chosen, and says why', () => {
    const { el, press } = setup();
    press('Lower is better');
    expect(el.querySelector('[role="radio"][aria-checked="true"]')?.textContent).toContain(
      'Percent, capped',
    );
    expect(el.textContent).toContain('Changed to Percent, capped');
    expect(el.textContent).toContain('Achievement cap');
  });

  it('hides the direction for a rating and the cap for percent of target', () => {
    const { el, press } = setup();
    expect(el.querySelector('#tpl-cap')).toBeNull();
    press('Rating scale');
    expect(el.textContent).toContain("Direction isn't used");
    expect(el.textContent).not.toContain('Which result is better?');
    expect(el.querySelector('#tpl-max-rating')).not.toBeNull();
    press('Inside a range');
    expect(el.querySelector('#tpl-range-min')).not.toBeNull();
    expect(el.textContent).toContain('Direction is fixed');
  });

  it('tries a result with the full working', () => {
    const { el, type, press } = setup();
    press('Percent, capped');
    type('tpl-target', '95');
    type('tpl-cap', '105');
    type('tpl-weight', '10');
    type('try-actual', '99');
    expect(el.textContent).toContain('104.21%');
    expect(el.textContent).toContain('10.42');
    expect(el.textContent).toContain('Achievement: 99 ÷ 95 × 100');
    type('try-actual', '100');
    expect(el.textContent).toContain('Cut to the 105% cap');
  });

  it('offers only active categories when adding', async () => {
    const { el, fixture } = setup();
    el.querySelector<HTMLElement>('#tpl-category')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const options = [...document.querySelectorAll('mat-option')].map((o) => o.textContent?.trim());
    expect(options).toEqual(['Productivity']);
  });

  it('creates the template with what the method fixes', () => {
    const saved = { ...attendance, id: 99 };
    const create = vi.fn(() => of(saved));
    const { type, press, save, close, patch } = setup({}, { create });
    type('tpl-name', ' Training done ');
    type('tpl-code', 'TRN');
    patch({ categoryId: 1 });
    press('Yes / no');
    type('tpl-weight', '10');
    save();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'TRN',
        name: 'Training done',
        categoryId: 1,
        departmentId: null,
        scoringMethod: 'Boolean',
        measurementType: 'Boolean',
        direction: 'Higher Is Better',
        defaultTarget: 1,
        unit: null,
        maxAchievementPct: null,
        defaultWeight: 10,
        frequency: 'Quarterly',
        status: 'Active',
      }),
    );
    expect(close).toHaveBeenCalledWith({ action: 'saved', template: saved });
  });

  it('locks the code on edit and says scorecards keep their copy', () => {
    const { el } = setup({ template: attendance, others: [] });
    expect(el.querySelector<HTMLInputElement>('#tpl-code')!.disabled).toBe(true);
    expect(el.textContent).toContain('Edit Attendance rate');
    expect(el.textContent).toContain('keep their copy');
    expect(el.textContent).toContain('Save changes');
  });

  it('shows a field error from the server on that field', () => {
    const update = vi.fn(() =>
      throwError(() => ({
        code: 'Validation',
        message: 'The KPI rule is not valid.',
        fieldErrors: { target: 'The server disagrees with the target.' },
      })),
    );
    const { el, save } = setup({ template: attendance, others: [] }, { update });
    save();
    expect(update).toHaveBeenCalled();
    expect(el.textContent).toContain('The server disagrees with the target.');
  });
});
