import { Component, afterNextRender, input, linkedSignal, output, viewChild } from '@angular/core';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import { MatDateRangePicker, MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { ISO_DATE_FORMATS, IsoDateAdapter } from '../../forms/iso-date-adapter';
import { DateRange } from '../../utilities/date-presets';

export type { DateRange } from '../../utilities/date-presets';

/**
 * Compact From – To filter field that opens a range calendar (dates can also be typed as
 * dd/mm/yyyy). Emits `rangeChange` once a range is complete: when the calendar closes, or when a
 * typed date changes while it is closed. A range with only a start covers that one day, and a
 * reversed one is put in order. With `clearable`, a clear button (or emptying both dates) emits
 * `{ from: null, to: null }`; without it, an emptied field goes back to the applied range.
 * With `openOnInit`, the calendar opens as soon as the field appears (a "Custom range" choice).
 */
@Component({
  selector: 'app-date-range-field',
  imports: [MatDatepickerModule, MatFormFieldModule, MatIconModule],
  providers: [
    { provide: DateAdapter, useClass: IsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ISO_DATE_FORMATS },
  ],
  template: `
    <mat-form-field appearance="outline" subscriptSizing="dynamic" class="range">
      <mat-date-range-input [rangePicker]="picker" [attr.aria-label]="label()">
        <input
          matStartDate
          placeholder="From"
          autocomplete="off"
          [attr.aria-label]="label() + ' from'"
          [value]="start()"
          (click)="picker.open()"
          (dateChange)="setStart($event.value)"
        />
        <input
          matEndDate
          placeholder="To"
          autocomplete="off"
          [attr.aria-label]="label() + ' to'"
          [value]="end()"
          (click)="picker.open()"
          (dateChange)="setEnd($event.value)"
        />
      </mat-date-range-input>
      <span matIconSuffix class="range__suffix">
        @if (clearable() && from()) {
          <button
            type="button"
            class="range__clear"
            [attr.aria-label]="'Clear ' + label().toLowerCase()"
            (click)="clear()"
          >
            <mat-icon aria-hidden="true">close</mat-icon>
          </button>
        }
        <mat-datepicker-toggle [for]="picker" />
      </span>
      <mat-date-range-picker #picker (closed)="commit()" />
    </mat-form-field>
  `,
  styles: `
    :host {
      display: block;
      flex: none;
    }
    .range {
      width: 100%;
    }
    .range__suffix {
      display: inline-flex;
      align-items: center;
    }
    .range__clear {
      display: inline-grid;
      place-items: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;

      &:hover {
        background: var(--mat-sys-surface-container-high);
      }
      &:focus-visible {
        outline: 2px solid var(--mat-sys-primary);
      }
      mat-icon {
        font-size: 18px;
        width: 18px;
        height: 18px;
      }
    }
  `,
})
export class DateRangeFieldComponent {
  /** Accessible name of the field, e.g. "Date". */
  readonly label = input('Date');
  readonly from = input<string | null>(null);
  readonly to = input<string | null>(null);
  /** Shows a clear button while a range is set (for lists where "no dates" means all). */
  readonly clearable = input(false);
  /** Opens the calendar once, right after the field is first drawn. */
  readonly openOnInit = input(false);
  readonly rangeChange = output<DateRange>();

  private readonly picker = viewChild.required<MatDateRangePicker<string>>('picker');

  constructor() {
    afterNextRender(() => {
      if (this.openOnInit()) this.picker().open();
    });
  }

  /** The range being picked or typed; reset whenever the applied range changes. */
  protected readonly start = linkedSignal(() => this.from());
  protected readonly end = linkedSignal(() => this.to());

  protected setStart(value: string | null): void {
    this.start.set(value);
    if (!this.picker().opened) this.commit();
  }

  protected setEnd(value: string | null): void {
    this.end.set(value);
    if (!this.picker().opened) this.commit();
  }

  protected clear(): void {
    this.start.set(null);
    this.end.set(null);
    this.emit({ from: null, to: null });
  }

  /** Applies the picked range: a lone end date counts as the start, a lone start as one day. */
  protected commit(): void {
    const first = this.start() ?? this.end();
    const second = this.end() ?? first;
    if (!first || !second) {
      // Emptied: "no dates" where that is allowed, else back to the applied range.
      if (this.clearable()) {
        this.emit({ from: null, to: null });
      } else {
        this.start.set(this.from());
        this.end.set(this.to());
      }
      return;
    }
    const range = first <= second ? { from: first, to: second } : { from: second, to: first };
    this.start.set(range.from);
    this.end.set(range.to);
    this.emit(range);
  }

  private emit(range: DateRange): void {
    if (range.from !== this.from() || range.to !== this.to()) this.rangeChange.emit(range);
  }
}
