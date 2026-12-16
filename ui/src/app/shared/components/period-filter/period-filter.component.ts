import { Component, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { DateRange } from '../../utilities/date-presets';
import { DateRangeFieldComponent } from '../date-range-field/date-range-field.component';

/**
 * Period filter of a list: a dropdown of presets ending with "Custom range". Choosing it shows
 * the From – To calendar field joined to the dropdown (one control, one shared border) and opens
 * the calendar. The parent keeps the state: `period` and, for a custom range, `from` / `to`.
 */
@Component({
  selector: 'app-period-filter',
  imports: [MatFormFieldModule, MatSelectModule, DateRangeFieldComponent],
  template: `
    <div class="pf" [class.pf--custom]="period() === 'custom'">
      <mat-form-field appearance="outline" subscriptSizing="dynamic" class="pf__select">
        <mat-select
          [aria-label]="label()"
          panelWidth=""
          [value]="period()"
          (selectionChange)="periodChange.emit($event.value)"
        >
          @for (option of options(); track option.key) {
            <mat-option [value]="option.key">{{ option.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      @if (period() === 'custom') {
        <app-date-range-field
          class="pf__dates"
          [label]="dateLabel()"
          [openOnInit]="true"
          [from]="from()"
          [to]="to()"
          (rangeChange)="rangeChange.emit($event)"
        />
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      flex: none;
      min-width: 0;
    }
    .pf {
      display: flex;
      align-items: center;
    }
    .pf__select {
      flex: none;
      width: 156px;
      min-width: 0;
      max-width: none;

      ::ng-deep .mat-mdc-select-value {
        font-weight: 600;
      }
    }
    .pf__dates {
      flex: none;
      width: 244px;
    }
    // Joined: square inner corners and overlap the borders by 1px, so both read as one control.
    .pf--custom {
      .pf__select ::ng-deep .mdc-notched-outline__trailing {
        border-top-right-radius: 0;
        border-bottom-right-radius: 0;
      }
      .pf__dates {
        margin-left: -1px;

        ::ng-deep .mdc-notched-outline__leading {
          border-top-left-radius: 0;
          border-bottom-left-radius: 0;
        }
      }
    }
    // Small screens: the dropdown and the calendar field each take a full line.
    @media (max-width: 599.98px) {
      :host {
        flex: 1 1 100%;
      }
      .pf {
        flex-wrap: wrap;
        gap: 8px;
      }
      .pf__select,
      .pf__dates {
        flex: 1 1 100%;
        width: auto;
      }
      .pf--custom {
        .pf__select ::ng-deep .mdc-notched-outline__trailing {
          border-top-right-radius: var(--mat-form-field-outlined-container-shape, 10px);
          border-bottom-right-radius: var(--mat-form-field-outlined-container-shape, 10px);
        }
        .pf__dates {
          margin-left: 0;

          ::ng-deep .mdc-notched-outline__leading {
            border-top-left-radius: var(--mat-form-field-outlined-container-shape, 10px);
            border-bottom-left-radius: var(--mat-form-field-outlined-container-shape, 10px);
          }
        }
      }
    }
  `,
})
export class PeriodFilterComponent<T extends string> {
  /** Accessible name of the dropdown, e.g. "Period". */
  readonly label = input('Period');
  /** Accessible name of the calendar field, e.g. "Date" (its inputs add "from" / "to"). */
  readonly dateLabel = input('Date');
  readonly options = input.required<readonly { key: T; label: string }[]>();
  /** The chosen option; the calendar field shows while it is `custom`. */
  readonly period = input.required<T>();
  /** The custom range. */
  readonly from = input<string | null>(null);
  readonly to = input<string | null>(null);
  readonly periodChange = output<T>();
  readonly rangeChange = output<DateRange>();
}
