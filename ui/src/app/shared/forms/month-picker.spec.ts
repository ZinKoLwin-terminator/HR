import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDatepicker, MatDatepickerModule } from '@angular/material/datepicker';
import { By } from '@angular/platform-browser';
import { IsoMonthAdapter, MonthPickerDirective } from './month-picker';

describe('IsoMonthAdapter', () => {
  const adapter = new IsoMonthAdapter();

  it('shows a month as MM/yyyy', () => {
    expect(adapter.format('2026-11')).toBe('11/2026');
  });

  it('takes MM/yyyy, M/yyyy, yyyy-MM and a month name', () => {
    expect(adapter.parse('11/2026')).toBe('2026-11');
    expect(adapter.parse('3/2027')).toBe('2027-03');
    expect(adapter.parse('03-2027')).toBe('2027-03');
    expect(adapter.parse('2027-03')).toBe('2027-03');
    expect(adapter.parse('Mar 2027')).toBe('2027-03');
    expect(adapter.parse('')).toBeNull();
  });

  it('rejects a month that does not exist', () => {
    expect(adapter.isValid(adapter.parse('13/2026')!)).toBe(false);
    expect(adapter.isValid(adapter.parse('11/26')!)).toBe(false);
  });

  it('reads a month or a full date as its month', () => {
    expect(adapter.deserialize('2026-11')).toBe('2026-11');
    expect(adapter.deserialize('2026-11-19')).toBe('2026-11');
    expect(adapter.deserialize('')).toBeNull();
  });

  it('moves by months and years across the year end', () => {
    expect(adapter.addCalendarMonths('2026-12', 1)).toBe('2027-01');
    expect(adapter.addCalendarYears('2026-02', -1)).toBe('2025-02');
    expect(adapter.toIso8601('2026-02')).toBe('2026-02-01');
  });
});

@Component({
  imports: [ReactiveFormsModule, MatDatepickerModule, MonthPickerDirective],
  template: `
    <input appMonthPicker [matDatepicker]="picker" [formControl]="month" />
    <mat-datepicker #picker appMonthPicker />
  `,
})
class MonthHost {
  readonly month = new FormControl<string | null>('2026-11');
}

describe('MonthPickerDirective', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } }],
    });
  });

  function setup() {
    const fixture = TestBed.createComponent(MonthHost);
    fixture.detectChanges();
    const input = fixture.debugElement.query(By.css('input')).nativeElement as HTMLInputElement;
    const picker = fixture.debugElement
      .query(By.directive(MatDatepicker))
      .injector.get(MatDatepicker<string>);
    return { fixture, input, picker };
  }

  it('shows the month value as MM/yyyy', () => {
    const { input } = setup();
    expect(input.value).toBe('11/2026');
  });

  it('keeps a typed month as yyyy-MM', () => {
    const { fixture, input } = setup();
    input.value = '03/2027';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.month.value).toBe('2027-03');
  });

  it('opens on the years and closes once a month is chosen', () => {
    const { fixture, input, picker } = setup();
    expect(picker.startView).toBe('multi-year');
    picker.open();
    fixture.detectChanges();
    picker._selectMonth('2027-05');
    fixture.detectChanges();
    expect(picker.opened).toBe(false);
    expect(fixture.componentInstance.month.value).toBe('2027-05');
    expect(input.value).toBe('05/2027');
  });
});
