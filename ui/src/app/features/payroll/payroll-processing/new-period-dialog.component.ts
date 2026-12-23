import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { PayrollRun } from '../../../core/models/payroll.models';
import { PayrollRunDataService } from '../../../core/services/data/payroll-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import {
  ReadinessSources,
  employedIn,
  monthStart,
  monthTiles,
  salaryAt,
} from '../../../core/utilities/payroll-period';
import { endOfMonth } from '../../../shared/utilities/date.util';

export interface NewPeriodData {
  runs: readonly PayrollRun[];
  today: string;
  /** Employees and salaries, to say how many people have a salary; null when unknown. */
  sources: ReadinessSources | null;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** Pick a month (one period per month, none ahead of the current month) and a pay date. */
@Component({
  selector: 'app-new-period-dialog',
  imports: [MatDialogModule, MatButtonModule, MatDatepickerModule, MatIconModule],
  template: `
    <header class="head">
      <span class="head__icon" aria-hidden="true"><mat-icon>calendar_month</mat-icon></span>
      <div class="head__text">
        <h2 mat-dialog-title>New payroll period</h2>
        <p>Pick the month to pay. Each month can have one period.</p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <div class="row">
        <span class="label" id="np-month">Month <span class="req" aria-hidden="true">*</span></span>
        <span class="year">
          <button mat-icon-button type="button" aria-label="Previous year" (click)="changeYear(-1)">
            <mat-icon>chevron_left</mat-icon>
          </button>
          <strong aria-live="polite">{{ year() }}</strong>
          <button
            mat-icon-button
            type="button"
            aria-label="Next year"
            [disabled]="year() >= maxYear"
            (click)="changeYear(1)"
          >
            <mat-icon>chevron_right</mat-icon>
          </button>
        </span>
      </div>
      <div class="months" role="radiogroup" aria-labelledby="np-month">
        @for (t of tiles(); track t.month) {
          <button
            type="button"
            role="radio"
            class="month"
            [class.is-on]="month() === t.month"
            [attr.aria-checked]="month() === t.month"
            [attr.aria-label]="names[t.month - 1] + ' ' + year() + ', ' + t.note"
            [disabled]="t.state !== 'available'"
            (click)="pick(t.month)"
          >
            <span class="month__name">{{ t.label }}</span>
            <span class="month__note">{{ t.note }}</span>
          </button>
        }
      </div>
      @if (!hasAvailable()) {
        <p class="hint">Every open month of {{ year() }} already has a period.</p>
      }

      <div class="split">
        <div class="field">
          <label class="label" for="np-pay">
            Pay date <span class="req" aria-hidden="true">*</span>
          </label>
          <span class="date-wrap">
            <input
              id="np-pay"
              class="date"
              required
              placeholder="dd/mm/yyyy"
              autocomplete="off"
              [matDatepicker]="payDatePicker"
              [disabled]="month() === null"
              [min]="start() ?? ''"
              [value]="payDate()"
              (dateInput)="payDate.set($event.value ?? '')"
            />
            <mat-datepicker-toggle class="date-toggle" [for]="payDatePicker" />
            <mat-datepicker #payDatePicker />
          </span>
          <span class="hint">Last day of the month by default</span>
        </div>
        <div class="covers" aria-live="polite">
          @if (month() !== null) {
            <span class="covers__label">This period covers</span>
            <strong>{{ coverage() }}</strong>
            @if (salaryCount() !== null) {
              <span class="covers__meta"
                >{{ salaryCount() }} employee{{ salaryCount() === 1 ? '' : 's' }} have a salary for
                this month</span
              >
            }
          } @else {
            <span class="covers__label">Choose a month to see the dates it covers.</span>
          }
        </div>
      </div>

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </mat-dialog-content>

    <footer class="foot">
      <span class="foot__note">Starts as a draft. Nothing is calculated yet.</span>
      <button mat-stroked-button type="button" mat-dialog-close>Cancel</button>
      <button
        mat-flat-button
        type="button"
        [disabled]="month() === null || !payDate() || saving()"
        (click)="create()"
      >
        Create period
      </button>
    </footer>
  `,
  styles: `
    :host {
      display: block;
      --navy: var(--app-sidebar-bg-solid, var(--app-color-primary));
    }
    .head {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 20px 20px 16px 24px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .head__icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--navy) 10%, transparent);
      color: var(--navy);
    }
    .head__text {
      flex: 1;
      min-width: 0;
      h2 {
        margin: 0;
        padding: 0;
        font-size: 20px;
        font-weight: 800;
        &::before {
          display: none;
        }
      }
      p {
        margin: 2px 0 0;
        font-size: 13.5px;
        color: var(--mat-sys-on-surface-variant);
      }
    }
    .body {
      padding: 18px 24px 8px !important;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }
    .label {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .req {
      color: var(--app-danger, #c62828);
    }
    .year {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      strong {
        min-width: 48px;
        text-align: center;
        font-size: 16px;
      }
    }
    .months {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
    }
    .month {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 9px 4px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font: inherit;
      cursor: pointer;

      &:hover:not(:disabled):not(.is-on) {
        border-color: var(--navy);
      }
      &:disabled {
        background: var(--mat-sys-surface-container-low);
        color: var(--mat-sys-on-surface-variant);
        opacity: 0.7;
        cursor: default;
      }
      &.is-on {
        border-color: var(--navy);
        background: var(--navy);
        color: #fff;
      }
      &:focus-visible {
        outline: 2px solid var(--mat-sys-primary);
        outline-offset: 2px;
      }
    }
    .month__name {
      font-size: 14px;
      font-weight: 800;
    }
    .month__note {
      font-size: 11.5px;
      opacity: 0.85;
    }
    .split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-top: 18px;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .date-wrap {
      position: relative;
      display: flex;
    }
    .date-toggle {
      position: absolute;
      top: 50%;
      right: 2px;
      transform: translateY(-50%);
    }
    .date {
      flex: 1;
      min-width: 0;
      height: 44px;
      padding: 0 48px 0 12px;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 10px;
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 14px;
      color-scheme: light dark;
      &:focus {
        border-color: var(--navy);
        outline: 1px solid var(--navy);
      }
    }
    .hint {
      margin: 6px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .field .hint {
      margin: 0;
    }
    .covers {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 4px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface-container-low);
      strong {
        font-size: 16px;
      }
    }
    .covers__label,
    .covers__meta {
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      margin: 14px 0 0;
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--app-danger-container, #fdecea);
      color: var(--app-on-danger-container, #b71c1c);
      font-size: 13px;
    }
    .foot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      padding: 14px 24px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      flex: 1 1 200px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 599px) {
      .split {
        grid-template-columns: 1fr;
      }
      .months {
        grid-template-columns: repeat(3, 1fr);
      }
    }
  `,
})
export class NewPeriodDialogComponent {
  protected readonly data = inject<NewPeriodData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<NewPeriodDialogComponent, PayrollRun>);
  private readonly api = inject(PayrollRunDataService);

  protected readonly names = MONTH_NAMES;
  protected readonly maxYear = Number(this.data.today.slice(0, 4));
  protected readonly year = signal(this.maxYear);
  protected readonly month = signal<number | null>(null);
  protected readonly payDate = signal('');
  protected readonly saving = signal(false);
  protected readonly error = signal('');

  protected readonly tiles = computed(() =>
    monthTiles(this.year(), this.data.runs, this.data.today),
  );
  protected readonly hasAvailable = computed(() =>
    this.tiles().some((t) => t.state === 'available'),
  );
  protected readonly start = computed(() => {
    const m = this.month();
    return m === null ? null : monthStart(this.year(), m);
  });
  protected readonly coverage = computed(() => {
    const start = this.start();
    if (!start) return '';
    return `1–${Number(endOfMonth(start).slice(8))} ${MONTH_NAMES[this.month()! - 1]} ${this.year()}`;
  });
  protected readonly salaryCount = computed(() => {
    const start = this.start();
    const s = this.data.sources;
    if (!start || !s?.employees?.length || !s.assignments) return null;
    const period = { startDate: start, endDate: endOfMonth(start) };
    return employedIn(period, s.employees).filter((e) =>
      salaryAt(e.id, period.endDate, s.assignments!),
    ).length;
  });

  constructor() {
    this.selectLatest();
  }

  protected changeYear(step: number): void {
    this.year.update((y) => Math.min(this.maxYear, y + step));
    this.selectLatest();
  }

  protected pick(month: number): void {
    this.month.set(month);
    this.payDate.set(endOfMonth(monthStart(this.year(), month)));
    this.error.set('');
  }

  /** Preselects the latest open month of the shown year, if any. */
  private selectLatest(): void {
    const open = this.tiles().filter((t) => t.state === 'available');
    const latest = open[open.length - 1];
    if (latest) this.pick(latest.month);
    else {
      this.month.set(null);
      this.payDate.set('');
    }
  }

  protected create(): void {
    const month = this.month();
    if (month === null || !this.payDate()) return;
    this.saving.set(true);
    this.error.set('');
    this.api
      .create({
        year: this.year(),
        month,
        payDate: this.payDate(),
        // Server-owned: the period name and dates come from the year and month.
        periodName: '',
        startDate: '',
        endDate: '',
        status: 'Draft',
        employeeCount: 0,
        totalBasic: 0,
        totalAllowances: 0,
        totalGross: 0,
        totalDeductions: 0,
        totalNet: 0,
        warnings: [],
        processedOn: null,
        approvedBy: null,
        approvedOn: null,
        paidOn: null,
      })
      .subscribe({
        next: (run) => this.ref.close(run),
        error: (e: unknown) => {
          this.saving.set(false);
          this.error.set(errorMessage(e));
        },
      });
  }
}
