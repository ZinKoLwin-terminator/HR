import { DestroyRef, Directive, Injectable, inject } from '@angular/core';
import { DateAdapter, MAT_DATE_FORMATS, MatDateFormats } from '@angular/material/core';
import { MatDatepicker } from '@angular/material/datepicker';

const MONTH_PATTERN = /^\d{4}-\d{2}$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Display / typing format of a month: 11/2026. */
export const MONTH_FORMATS: MatDateFormats = {
  parse: { dateInput: 'MM/yyyy' },
  display: {
    dateInput: 'MM/yyyy',
    monthYearLabel: { year: 'numeric', month: 'short' },
    dateA11yLabel: { year: 'numeric', month: 'long' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
  },
};

const pad = (n: number) => String(n).padStart(2, '0');

function realMonth(year: number, month: number): string | null {
  return year >= 1000 && year <= 9999 && month >= 1 && month <= 12 ? `${year}-${pad(month)}` : null;
}

function fromDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

/**
 * Material date adapter whose date type is a `yyyy-MM` month string, the value of the app's month
 * fields (it was the value of `<input type="month">`). Days are not kept: every month is its 1st.
 */
@Injectable()
export class IsoMonthAdapter extends DateAdapter<string> {
  private readonly locale$ = 'en-GB';

  private toDate(month: string): Date {
    return new Date(this.getYear(month), this.getMonth(month), 1);
  }

  override getYear(date: string): number {
    return Number(date.slice(0, 4));
  }
  override getMonth(date: string): number {
    return Number(date.slice(5, 7)) - 1;
  }
  override getDate(): number {
    return 1;
  }
  override getDayOfWeek(date: string): number {
    return this.toDate(date).getDay();
  }
  override getMonthNames(style: 'long' | 'short' | 'narrow'): string[] {
    const fmt = new Intl.DateTimeFormat(this.locale$, { month: style });
    return Array.from({ length: 12 }, (_, m) => fmt.format(new Date(2000, m, 1)));
  }
  override getDateNames(): string[] {
    return Array.from({ length: 31 }, (_, i) => String(i + 1));
  }
  override getDayOfWeekNames(style: 'long' | 'short' | 'narrow'): string[] {
    const fmt = new Intl.DateTimeFormat(this.locale$, { weekday: style });
    return Array.from({ length: 7 }, (_, d) => fmt.format(new Date(2000, 0, 2 + d)));
  }
  override getYearName(date: string): string {
    return String(this.getYear(date));
  }
  override getFirstDayOfWeek(): number {
    return 1;
  }
  override getNumDaysInMonth(date: string): number {
    return new Date(this.getYear(date), this.getMonth(date) + 1, 0).getDate();
  }
  override clone(date: string): string {
    return date;
  }
  override createDate(year: number, month: number): string {
    const value = realMonth(year, month + 1);
    if (!value) {
      throw Error(`Invalid month index "${month}". Month index has to be between 0 and 11.`);
    }
    return value;
  }
  override today(): string {
    return fromDate(new Date());
  }

  /** Accepts MM/yyyy, M/yyyy, MM-yyyy, MM.yyyy, yyyy-MM and "Nov 2026". */
  override parse(value: unknown): string | null {
    if (typeof value !== 'string') {
      return value == null ? null : this.invalid();
    }
    const text = value.trim();
    if (!text) {
      return null;
    }
    let match = /^(\d{4})[-/.](\d{1,2})$/.exec(text);
    if (match) {
      return realMonth(+match[1], +match[2]) ?? this.invalid();
    }
    match = /^(\d{1,2})[-/. ](\d{4})$/.exec(text);
    if (match) {
      return realMonth(+match[2], +match[1]) ?? this.invalid();
    }
    match = /^([a-z]{3})[a-z]*[-/. ,]*(\d{4})$/i.exec(text);
    if (match) {
      return realMonth(+match[2], MONTHS.indexOf(match[1].toLowerCase()) + 1) ?? this.invalid();
    }
    return this.invalid();
  }
  override format(date: string): string {
    if (!this.isValid(date)) {
      throw Error('IsoMonthAdapter: Cannot format invalid month.');
    }
    return `${date.slice(5, 7)}/${date.slice(0, 4)}`;
  }
  override addCalendarYears(date: string, years: number): string {
    return this.addCalendarMonths(date, years * 12);
  }
  override addCalendarMonths(date: string, months: number): string {
    return fromDate(new Date(this.getYear(date), this.getMonth(date) + months, 1));
  }
  override addCalendarDays(date: string, days: number): string {
    return fromDate(new Date(this.getYear(date), this.getMonth(date), 1 + days));
  }
  override toIso8601(date: string): string {
    return `${date}-01`;
  }
  override isDateInstance(obj: unknown): boolean {
    return typeof obj === 'string' && MONTH_PATTERN.test(obj);
  }
  override isValid(date: string): boolean {
    return (
      MONTH_PATTERN.test(date) && realMonth(this.getYear(date), this.getMonth(date) + 1) !== null
    );
  }
  override invalid(): string {
    return 'Invalid month';
  }
  /** Takes `yyyy-MM` and also a full `yyyy-MM-dd` date (for min / max bindings). */
  override deserialize(value: unknown): string | null {
    if (value == null || value === '') {
      return null;
    }
    if (typeof value === 'string') {
      const head = value.slice(0, 7);
      return this.isValid(head) ? head : this.invalid();
    }
    return this.invalid();
  }
}

/**
 * Turns a date picker into a month picker: put `appMonthPicker` on both the `[matDatepicker]`
 * input and its `<mat-datepicker>`. The field shows and takes MM/yyyy and its value is `yyyy-MM`.
 * The calendar opens on the years and closes as soon as a month is chosen.
 */
@Directive({
  selector: 'input[appMonthPicker], mat-datepicker[appMonthPicker]',
  providers: [
    { provide: DateAdapter, useClass: IsoMonthAdapter },
    { provide: MAT_DATE_FORMATS, useValue: MONTH_FORMATS },
  ],
})
export class MonthPickerDirective {
  constructor() {
    const picker = inject(MatDatepicker<string>, { self: true, optional: true });
    if (!picker) return;
    picker.startView = 'multi-year';
    const sub = picker.monthSelected.subscribe((month) => {
      picker.select(month);
      picker.close();
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
  }
}
