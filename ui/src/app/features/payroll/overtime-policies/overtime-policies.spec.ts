import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { OvertimePolicy, OvertimePolicyInput } from '../../../core/models/overtime-policy.models';
import { CompanyRef, JobGradeRef } from '../../../core/models/organization.models';
import { OvertimePolicyDataService } from '../../../core/services/data/overtime-policy-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import {
  DEFAULT_OVERTIME_POLICY,
  everyDay,
} from '../../../mock-data/payroll/overtime-policies.mock';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { overtimePolicyErrors } from '../../../core/utilities/overtime-policy-rules';
import { todayIso } from '../../../shared/utilities/date.util';
import { OvertimePoliciesPageComponent } from './overtime-policies-page.component';
import { addTier, createPolicyForm, policyFromForm, removeTier } from './overtime-policy-form';
import {
  OvertimePolicyFormData,
  OvertimePolicyFormDialogComponent,
} from './overtime-policy-form-dialog.component';
import {
  canRevise,
  groupParts,
  newPolicyInput,
  numberText,
  policyFacts,
  previewFormula,
  ratesSummary,
  remindersText,
  suggestedName,
} from './overtime-policy-utils';
import { SalaryComponent } from '../../../core/models/payroll.models';
import { previewOvertime } from '../../../core/utilities/overtime-calc';

const names = {
  companies: [{ id: 1, code: 'A', name: 'Example Co', status: 'Active' }] as CompanyRef[],
  grades: [{ id: 2, code: 'G2', name: 'Officer', level: 2, status: 'Active' }] as JobGradeRef[],
};

const policy = (changes: Partial<OvertimePolicy> = {}): OvertimePolicy => ({
  ...DEFAULT_OVERTIME_POLICY,
  isDefault: true,
  isUsed: true,
  lastUsedOn: '2026-11-20',
  status: 'Current',
  rowVersion: 'V1',
  ...changes,
});

async function settle(fixture: ComponentFixture<unknown>, rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 15));
    fixture.detectChanges();
  }
}

const providers = [
  provideRouter([]),
  provideMockDataServices(),
  { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
  { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
];

describe('overtime policy texts', () => {
  it('summarises the rates in plain words', () => {
    expect(ratesSummary(policy())).toBe('×1.5');
    expect(ratesSummary(policy({ rates: everyDay('FixedPerHour', 1700) }))).toBe('1,700 per hour');
    const rates = everyDay('Multiplier', 1.5);
    rates[1].value = 2;
    rates[2] = { ...rates[2], rateType: 'FixedPerDay', value: 5000 };
    rates[3].value = 0;
    expect(
      ratesSummary(
        policy({
          rates: [
            { ...rates[0], toMinutes: 120 },
            { ...rates[0], fromMinutes: 120, value: 2 },
            ...rates.slice(1),
          ],
          nightStart: '22:00',
          nightEnd: '06:00',
          nightRateType: 'FixedPerHour',
          nightRateValue: 500,
        }),
      ),
    ).toBe(
      '×1.5 up to 2 h, then ×2 · rest day ×2 · public holiday 5,000 per day · company holiday not paid · night +500 per hour',
    );
    expect(ratesSummary(policy({ isEligible: false }))).toBe('Overtime is not paid');
  });

  it('works out the example step by step', () => {
    const request = {
      policy: policy(),
      basicSalary: 500_000,
      workingDays: 22,
      dayType: 'Normal' as const,
      startTime: '18:00',
      endTime: '20:30',
      shiftHours: null,
    };
    const steps = previewFormula(request, previewOvertime(request, []), []);
    expect(steps).toEqual([
      {
        label: 'Hourly rate',
        formula: 'Basic salary ÷ (working days × hours a day)',
        worked: '500,000 ÷ (22 × 8) = 2,840.9091',
      },
      { label: 'Paid time', formula: 'approved time', worked: '2 h 30 min' },
      { label: 'Overtime pay', formula: 'hours × hourly rate × multiplier', worked: '' },
    ]);
  });

  it('works out the base, the paid time, the night premium and the total', () => {
    const earnings = [
      { id: 4, name: 'Housing', type: 'Earning', calculation: 'Fixed', value: 30_000 },
      { id: 5, name: 'Meal', type: 'Earning', calculation: 'PercentOfBasic', value: 10 },
      { id: 6, name: 'Old bonus', type: 'Earning', calculation: 'Fixed', value: 9_999 },
    ].map((c, i) => ({ ...c, status: i < 2 ? 'Active' : 'Inactive' })) as SalaryComponent[];
    const request = {
      policy: policy({
        baseType: 'BasicPlusComponents',
        componentIds: [4, 5, 6],
        divisorMethod: 'FixedDays',
        divisorValue: 26,
        thresholdMinutes: 30,
        thresholdMode: 'ExcessOnly',
        roundingMode: 'Down',
        roundingMinutes: 15,
        nightStart: '18:00',
        nightEnd: '06:00',
        nightRateType: 'FixedPerHour',
        nightRateValue: 500,
      }),
      basicSalary: 500_000,
      workingDays: 22,
      dayType: 'Normal' as const,
      startTime: '18:00',
      endTime: '20:40',
      shiftHours: null,
    };
    const result = previewOvertime(request, earnings);
    const steps = previewFormula(request, result, earnings);
    const text = Object.fromEntries(steps.map((s) => [s.label, `${s.formula} | ${s.worked}`]));
    expect(text['Hourly rate']).toBe(
      '(Basic salary + Housing + Meal) ÷ (days × hours a day) | (500,000 + 30,000 + 50,000) ÷ (26 × 8) = 2,788.4615',
    );
    expect(text['Paid time']).toBe(
      'approved time, minus the first 30 min, rounded down to 15 min | 2 h 40 min → 2 h',
    );
    expect(text['Night premium']).toBe('night hours × amount per hour, on top | ');
    expect(text['Total']).toBe(
      `sum of the lines | ${result.lines.map((l) => numberText(l.amount)).join(' + ')} = ${numberText(result.total)}`,
    );
    expect(result.lines.length).toBe(2);
    expect(previewFormula(request, { ...result, isEligible: false }, earnings)).toEqual([]);
  });

  it('names the group', () => {
    expect(groupParts(policy(), names)).toEqual(['Everyone']);
    const group = { companyId: 1, jobGradeId: 2, employmentType: 'Contract' as const };
    expect(groupParts(group, names)).toEqual(['Example Co', 'G2 · Officer', 'Contract']);
    expect(suggestedName({ ...group, jobGradeId: null, employmentType: null }, names)).toBe(
      'Overtime – Example Co',
    );
  });

  it('explains every rule that is set', () => {
    const facts = policyFacts(
      policy({
        baseType: 'BasicPlusComponents',
        componentIds: [4],
        divisorMethod: 'FixedDays',
        divisorValue: 26,
        roundingMode: 'Down',
        roundingMinutes: 15,
        dailyCapMinutes: 240,
        thresholdMinutes: 30,
      }),
      () => 'Housing',
    );
    const text = Object.fromEntries(facts.map((f) => [f.label, f.text]));
    expect(text['Every day']).toBe('×1.5');
    expect(text['Hourly rate']).toBe(
      '(Basic salary + Housing) ÷ 26 days × hours a day. 8 hours a day',
    );
    expect(text['Rounding']).toBe('Down to 15 min');
    expect(text['Caps']).toBe('4 h per entry');
    expect(text['Threshold']).toBe('Paid only when longer than 30 min');
    expect(text['Request reminders']).toBe(
      'After check-out and on days without a request, from 15 min of overtime',
    );
  });

  it('says when employees are reminded to request overtime', () => {
    const off = { promptAfterCheckOut: false, showMissingRequest: false };
    expect(remindersText(policy(off))).toBe('Off');
    expect(remindersText(policy({ promptAfterCheckOut: false, minMinutes: 60 }))).toBe(
      'On days without a request, from 1 h of overtime',
    );
  });
});

describe('overtime policy form values', () => {
  it('sends the reminders, and the usual minutes while both are off', () => {
    const form = createPolicyForm(policy({ promptMinMinutes: 45 }));
    form.controls.promptAfterCheckOut.setValue(false);
    expect(policyFromForm(form)).toMatchObject({
      promptAfterCheckOut: false,
      showMissingRequest: true,
      promptMinMinutes: 45,
    });
    form.controls.showMissingRequest.setValue(false);
    form.controls.promptMinMinutes.setValue(null);
    expect(policyFromForm(form).promptMinMinutes).toBe(15);
  });

  it('sends back a policy unchanged', () => {
    const input: OvertimePolicyInput = {
      ...newPolicyInput('2026-11-01'),
      name: 'Round trip',
      divisorMethod: 'FixedMonthlyHours',
      divisorValue: 176,
      nightStart: '22:00',
      nightEnd: '06:00',
      nightRateType: 'Multiplier',
      nightRateValue: 0.25,
      dailyCapMinutes: 240,
      rates: [
        ...everyDay('Multiplier', 2).slice(1),
        {
          dayType: 'Normal',
          fromMinutes: 0,
          toMinutes: 120,
          rateType: 'Multiplier',
          value: 1.5,
        },
        {
          dayType: 'Normal',
          fromMinutes: 120,
          toMinutes: null,
          rateType: 'FixedPerHour',
          value: 1700,
        },
      ],
    };
    const sent = policyFromForm(createPolicyForm(input));
    const byTier = (p: OvertimePolicyInput) =>
      [...p.rates].sort(
        (a, b) => a.dayType.localeCompare(b.dayType) || a.fromMinutes - b.fromMinutes,
      );
    expect(byTier(sent)).toEqual(byTier(input));
    expect({ ...sent, rates: [] }).toEqual({ ...input, rates: [] });
  });

  it('starts a new policy at an amount per hour still to be entered', () => {
    const form = createPolicyForm(newPolicyInput('2026-11-01'));
    expect(form.controls.sameEveryDay.value).toBe(true);
    expect(form.controls.rates.controls.Normal.at(0).getRawValue()).toEqual({
      toMinutes: null,
      rateType: 'FixedPerHour',
      value: null,
    });
  });

  it('copies one rate to every day and leaves the hourly rate out when nothing needs it', () => {
    const form = createPolicyForm(newPolicyInput('2026-11-01'));
    form.controls.rates.controls.Normal.at(0).patchValue({ rateType: 'FixedPerHour', value: 1700 });
    const sent = policyFromForm(form);
    expect(sent.divisorMethod).toBeNull();
    expect(sent.rates).toEqual(everyDay('FixedPerHour', 1700));
    // A night multiplier needs it again.
    form.patchValue({ hasNight: true, nightRateType: 'Multiplier', nightRateValue: 0.5 });
    expect(policyFromForm(form).divisorMethod).toBe('ActualWorkingDays');
  });

  it.each(['FixedMonthlyHours', 'AnnualWeekly'] as const)(
    'sends usual hours when %s hides them, so a hidden field cannot block a save',
    (divisorMethod) => {
      const form = createPolicyForm({ ...newPolicyInput('2026-11-01'), name: 'Hidden' });
      form.controls.rates.controls.Normal.at(0).patchValue({ rateType: 'Multiplier', value: 1.5 });
      form.patchValue({ hoursPerDay: 0, hoursMethod: 'FromShift' });
      expect(policyFromForm(form)).toMatchObject({ hoursPerDay: 0, hoursMethod: 'FromShift' });
      form.patchValue({ divisorMethod, divisorValue: 44 });
      const sent = policyFromForm(form);
      expect(sent).toMatchObject({ hoursPerDay: 8, hoursMethod: 'Fixed' });
      expect(overtimePolicyErrors(sent)).toEqual({});
    },
  );

  it('never sends hidden fields that are wrong', () => {
    const form = createPolicyForm({ ...newPolicyInput('2026-11-01'), name: 'Hidden' });
    form.patchValue({
      isEligible: false,
      maxBasicSalary: -5,
      roundingMode: 'None',
      roundingMinutes: null,
      divisorMethod: 'FixedDays',
      divisorValue: null,
      hoursPerDay: null,
      baseType: 'BasicPlusComponents',
      componentIds: [],
      hasNight: false,
      nightStart: '',
      nightRateValue: -1,
    });
    form.controls.rates.controls.Normal.at(0).patchValue({ rateType: 'FixedPerHour', value: 1700 });
    // Other days are hidden while every day has the same rate.
    form.controls.rates.controls.RestDay.at(0).patchValue({ value: null });
    expect(overtimePolicyErrors(policyFromForm(form))).toEqual({});
  });

  it('adds and removes ranges that always follow each other', () => {
    const form = createPolicyForm(newPolicyInput('2026-11-01'));
    const tiers = form.controls.rates.controls.Normal;
    addTier(tiers);
    addTier(tiers);
    const ranges = () =>
      policyFromForm(form)
        .rates.filter((r) => r.dayType === 'Normal')
        .map((r) => [r.fromMinutes, r.toMinutes]);
    expect(ranges()).toEqual([
      [0, 120],
      [120, 240],
      [240, null],
    ]);
    removeTier(tiers, 2);
    expect(ranges()).toEqual([
      [0, 120],
      [120, null],
    ]);
  });
});

describe('canRevise', () => {
  const version = (effectiveTo: string | null, lastUsedOn: string | null) => ({
    effectiveFrom: '2026-01-01',
    effectiveTo,
    lastUsedOn,
  });

  it('needs a day after the first and the last used day, inside the version', () => {
    expect(canRevise(version(null, '2026-06-30'))).toBe(true);
    expect(canRevise(version('2026-06-30', '2026-06-29'))).toBe(true);
    expect(canRevise(version('2026-06-30', '2026-06-30'))).toBe(false);
    expect(canRevise(version('2026-01-02', null))).toBe(true);
    expect(canRevise(version('2026-01-01', null))).toBe(false);
  });
});

describe('OvertimePoliciesPageComponent', () => {
  async function render() {
    TestBed.configureTestingModule({ imports: [MatDialogModule], providers });
    const fixture = TestBed.createComponent(OvertimePoliciesPageComponent);
    await settle(fixture);
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists the policies with group, rates, status and use', async () => {
    const { fixture, el } = await render();
    const rows = () => Array.from(el.querySelectorAll<HTMLElement>('tr.ot-row'));
    expect(rows()[0].textContent).toContain('Default');
    expect(rows()[0].textContent).toContain('Everyone');
    expect(rows()[0].textContent).toContain('×1.5');
    expect(rows()[0].textContent).toContain('Current');
    expect(rows()[0].textContent).toContain('Yes');
    // The counts sit in the summary beside the title; the status is chosen in the Filter drawer.
    expect(el.querySelector('app-list-summary')?.textContent).toContain('Ended');
    (fixture.componentInstance as unknown as { setTab(tab: string): void }).setTab('Ended');
    fixture.detectChanges();
    expect(el.querySelector('app-list-pager')?.textContent).toContain('of 1 policies');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('1,500 per hour');
  });

  it('offers only what a used policy for everyone allows', async () => {
    const { fixture, el } = await render();
    el.querySelector<HTMLElement>('tr.ot-row')!.click();
    await settle(fixture, 2);
    const dialog = document.querySelector('app-overtime-policy-details-dialog')!;
    const buttons = Array.from(dialog.querySelectorAll('mat-dialog-actions button')).map((b) =>
      b.textContent?.replace(/^\s*\w+\s+/, '').trim(),
    );
    expect(dialog.textContent).toContain('can’t be edited');
    expect(dialog.querySelector('mat-dialog-actions')?.textContent).toContain('Revise');
    expect(dialog.querySelector('mat-dialog-actions')?.textContent).not.toContain('Delete');
    expect(dialog.querySelector('mat-dialog-actions')?.textContent).not.toContain('Edit');
    expect(buttons).toHaveLength(2);
  });

  it('hides the buttons without the permissions', async () => {
    TestBed.configureTestingModule({ imports: [MatDialogModule], providers });
    vi.spyOn(TestBed.inject(PermissionService), 'can').mockImplementation(
      (key) => key === 'payroll:View',
    );
    const fixture = TestBed.createComponent(OvertimePoliciesPageComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Add policy');
    el.querySelector<HTMLElement>('tr.ot-row')!.click();
    await settle(fixture, 2);
    expect(document.querySelector('app-overtime-policy-details-dialog')?.textContent).not.toContain(
      'Revise\n',
    );
    expect(
      document.querySelectorAll('app-overtime-policy-details-dialog mat-dialog-actions button'),
    ).toHaveLength(1);
  });
});

describe('OvertimePolicyFormDialogComponent', () => {
  async function render(data: Partial<OvertimePolicyFormData> = {}) {
    const close = vi.fn();
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        ...providers,
        {
          provide: MAT_DIALOG_DATA,
          useValue: { mode: 'create', policy: null, ...names, earnings: [], ...data },
        },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(OvertimePolicyFormDialogComponent);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el); // focus needs the page
    const component = fixture.componentInstance as unknown as {
      form: ReturnType<typeof createPolicyForm>;
    };
    const submit = async () => {
      el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
      await settle(fixture, 3);
    };
    return { fixture, el, close, submit, form: component.form };
  }

  /** A new policy starts at an amount per hour still to be entered; these tests start from ×1.5. */
  const timesHourly = (form: ReturnType<typeof createPolicyForm>) =>
    form.controls.rates.controls.Normal.at(0).patchValue({ rateType: 'Multiplier', value: 1.5 });

  it('needs only a company and an amount for "1,700 per hour", and shows what it pays', async () => {
    const { fixture, el, close, submit, form } = await render();
    // A new policy starts at an amount per hour, so it needs no hourly rate.
    expect(form.controls.rates.controls.Normal.at(0).value).toMatchObject({
      rateType: 'FixedPerHour',
      value: null,
    });
    expect(el.textContent).not.toContain('Hourly rate');
    form.controls.companyId.setValue(1);
    form.controls.rates.controls.Normal.at(0).patchValue({ value: 1700 });
    await settle(fixture);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settle(fixture, 4);
    expect(el.querySelector('#op-hourly')).toBeNull();
    expect(el.querySelector('.preview')?.textContent).toContain('1,700 per hour');
    expect(el.querySelector('.preview__total')?.textContent).toContain('4,250');

    const create = vi
      .spyOn(TestBed.inject(OvertimePolicyDataService), 'create')
      .mockReturnValue(of(policy({ id: 9 })));
    await submit();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Overtime – Example Co',
        companyId: 1,
        divisorMethod: null,
        rates: everyDay('FixedPerHour', 1700),
      }),
    );
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ id: 9 }));
  });

  it('shows the messages after Save only, each on its field', async () => {
    const { fixture, el, close, submit, form } = await render();
    timesHourly(form);
    form.patchValue({ name: '', minMinutes: 5, divisorMethod: 'FixedDays', divisorValue: 0 });
    form.controls.rates.controls.Normal.at(0).patchValue({ value: null });
    await settle(fixture, 2);
    expect(el.textContent).not.toContain('Policy name is required.');
    await submit();
    for (const message of [
      'Policy name is required.',
      'Enter 15 to 720 minutes.',
      'Enter 1 to 31 days, with up to 4 decimal places.',
      'Enter a rate of 0 or more.',
    ]) {
      expect(el.textContent).toContain(message);
    }
    expect(close).not.toHaveBeenCalled();
    expect(el.querySelector('.banner')?.textContent).toContain('Please check the marked fields.');
    expect((document.activeElement as HTMLInputElement).getAttribute('formcontrolname')).toBe(
      'name',
    );
  });

  it('moves to a wrong range when it is the first mistake', async () => {
    const { fixture, el, submit, form } = await render();
    timesHourly(form);
    addTier(form.controls.rates.controls.Normal);
    await settle(fixture, 2);
    await submit();
    const second = el.querySelectorAll('.tier')[1].querySelector('input[formcontrolname=value]');
    expect(document.activeElement).toBe(second);
    expect(el.querySelector('.tier-error')?.textContent).toContain('Enter a rate of 0 or more.');
    // Corrected: the next Save is not held back by the old message.
    form.controls.rates.controls.Normal.at(1).patchValue({ value: 2 });
    const create = vi
      .spyOn(TestBed.inject(OvertimePolicyDataService), 'create')
      .mockReturnValue(of(policy({ id: 9 })));
    await submit();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('says why in the banner when the field is not on the screen', async () => {
    const { el, submit } = await render({
      mode: 'edit',
      policy: policy({ isUsed: false, effectiveFrom: '2026-12-01', effectiveTo: '2026-11-30' }),
    });
    await submit();
    expect(el.querySelector('.banner')?.textContent).toContain(
      'Must be on or after the start date.',
    );
    expect(document.activeElement).toBe(el.querySelector('.banner'));
  });

  it('shows a server message about the rates next to the rates, until something changes', async () => {
    const { fixture, el, submit, form } = await render();
    timesHourly(form);
    vi.spyOn(TestBed.inject(OvertimePolicyDataService), 'create').mockReturnValue(
      throwError(() => ({
        code: 'Validation',
        message: 'The policy is not valid.',
        fieldErrors: { rates: 'Too many rates.' },
      })),
    );
    await submit();
    expect(el.querySelector('[aria-labelledby=op-rates] .rates-error')?.textContent).toContain(
      'Too many rates.',
    );
    expect(el.querySelector('.banner')?.textContent).toContain('The policy is not valid.');
    expect(document.activeElement?.closest('fieldset')).toBeTruthy();
    form.controls.name.setValue('Other');
    await settle(fixture, 2);
    expect(el.querySelector('.rates-error')).toBeNull();
  });

  it('asks for the example with a first day even while the field is empty', async () => {
    const { fixture, form } = await render();
    timesHourly(form);
    const preview = vi.spyOn(TestBed.inject(OvertimePolicyDataService), 'preview');
    form.patchValue({ effectiveFrom: '' });
    await settle(fixture, 2);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(preview.mock.calls.at(-1)![0].policy.effectiveFrom).toBe(todayIso());
  });

  it('gives the other days their own rates back when "same rate every day" goes on and off', async () => {
    const { fixture, form } = await render();
    const { rates, sameEveryDay } = form.controls;
    sameEveryDay.setValue(false);
    rates.controls.RestDay.at(0).patchValue({ value: 2 });
    addTier(rates.controls.PublicHoliday);
    rates.controls.PublicHoliday.at(1).patchValue({ value: 3 });
    sameEveryDay.setValue(true);
    rates.controls.Normal.at(0).patchValue({ value: 1.25 });
    sameEveryDay.setValue(false);
    await settle(fixture, 2);
    expect(rates.controls.Normal.at(0).value.value).toBe(1.25);
    expect(rates.controls.RestDay.at(0).value.value).toBe(2);
    expect(rates.controls.PublicHoliday.length).toBe(2);
    expect(rates.controls.PublicHoliday.at(1).value.value).toBe(3);
  });

  it('keeps the different rates of a saved policy too', async () => {
    const rates = everyDay('Multiplier', 1.5);
    rates[1].value = 2;
    const { form } = await render({ mode: 'revise', policy: policy({ rates }) });
    form.controls.sameEveryDay.setValue(true);
    form.controls.sameEveryDay.setValue(false);
    expect(form.controls.rates.controls.RestDay.at(0).value.value).toBe(2);
  });

  it('keeps the dialog open with the server’s message', async () => {
    const { el, close, submit, form } = await render();
    timesHourly(form);
    vi.spyOn(TestBed.inject(OvertimePolicyDataService), 'create').mockReturnValue(
      throwError(() => ({
        code: 'Validation',
        message: 'Already applies to this group.',
        fieldErrors: { effectiveFrom: 'Choose other dates.' },
      })),
    );
    await submit();
    expect(el.querySelector('.banner')?.textContent).toContain('Already applies to this group.');
    expect(el.textContent).toContain('Choose other dates.');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows ranges of every kind of day once they differ', async () => {
    const { fixture, el, form } = await render();
    expect(el.querySelectorAll('fieldset.day')).toHaveLength(1);
    form.controls.rates.controls.Normal.at(0).patchValue({ value: 3 });
    form.controls.sameEveryDay.setValue(false);
    await settle(fixture, 2);
    expect(el.querySelectorAll('fieldset.day')).toHaveLength(4);
    expect(form.controls.rates.controls.PublicHoliday.at(0).value.value).toBe(3);
    el.querySelector<HTMLButtonElement>('fieldset.day > button')!.click();
    await settle(fixture, 2);
    expect(el.querySelector('fieldset.day')?.textContent).toContain('First 2 h');
    expect(el.querySelector('fieldset.day')?.textContent).toContain('After 2 h');
  });

  it('revises without the group, from a day after the last use', async () => {
    const { el, submit, form } = await render({
      mode: 'revise',
      policy: policy({ lastUsedOn: '2099-01-05' }),
    });
    expect(form.value.effectiveFrom).toBe('2099-01-06');
    expect(el.textContent).toContain('Everyone');
    expect(el.textContent).not.toContain('End date');
    const revise = vi
      .spyOn(TestBed.inject(OvertimePolicyDataService), 'revise')
      .mockReturnValue(of(policy({ id: 2 })));
    await submit();
    const [id, body, rowVersion] = revise.mock.calls[0];
    expect([id, rowVersion]).toEqual([1, 'V1']);
    expect(body).not.toHaveProperty('companyId');
    expect(body).not.toHaveProperty('effectiveTo');
  });
});
