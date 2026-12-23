import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Observable, catchError, concatMap, from, last, map, of, startWith } from 'rxjs';
import { Holiday } from '../../../core/models/attendance.models';
import { isAppError } from '../../../core/models/common.models';
import { Company } from '../../../core/models/organization.models';
import { HolidayDataService } from '../../../core/services/data/attendance-data.services';
import { CompanyDataService } from '../../../core/services/data/organization-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { diffInDays, todayIso } from '../../../shared/utilities/date.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { HolidayDateTileComponent } from './holiday-date-tile.component';
import { HolidayGroup, datesBetween, daysLabel, rangeLabel, workingDaysOff } from './holiday-utils';

export interface HolidayFormData {
  /** The holiday to edit, or null to add one. */
  holiday: HolidayGroup | null;
  /** Prefilled start date when adding (yyyy-MM-dd). */
  date?: string;
  /** Prefilled type when adding (default Public). */
  type?: Holiday['type'];
  /** Prefilled company when adding a Company holiday (null = all companies, the default). */
  companyId?: number | null;
}

/** What the dialog closes with after a save. */
export interface HolidayFormResult {
  name: string;
}

/** Select value for "All companies" (company ids start at 1); saved as companyId null. */
const ALL_COMPANIES = 0;

/** Longest holiday the form accepts. */
const MAX_DAYS = 31;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** With "Lasts more than one day": the end date is required, on/after the start, at most 31 days. */
const endDateRule: ValidatorFn = (group) => {
  const start = group.get('start');
  const end = group.get('end');
  const multiDay = group.get('multiDay')?.value === true;
  if (!start || !end) {
    return null;
  }
  const errors = { ...(end.errors ?? {}) };
  delete errors['rule'];
  delete errors['required'];
  let message: string | null = null;
  if (multiDay) {
    const s = String(start.value ?? '');
    const e = String(end.value ?? '');
    if (!ISO_DATE.test(e)) {
      errors['required'] = true;
    } else if (ISO_DATE.test(s) && e < s) {
      message = 'End date must be on or after the start date.';
    } else if (ISO_DATE.test(s) && diffInDays(s, e) + 1 > MAX_DAYS) {
      message = `A holiday can last at most ${MAX_DAYS} days.`;
    }
  }
  if (message) {
    errors['rule'] = message;
  }
  end.setErrors(Object.keys(errors).length ? errors : null, { emitEvent: false });
  return message || errors['required'] ? { endDate: true } : null;
};

/** Add or edit a holiday: name, type and one date or a range of consecutive dates. */
@Component({
  selector: 'app-holiday-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    FieldErrorComponent,
    HolidayDateTileComponent,
  ],
  template: `
    <header class="head">
      <app-holiday-date-tile class="tile" [date]="tileDate()" [type]="values().type" show="month" />
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit holiday' : 'Add holiday' }}</h2>
        <p>{{ subtitle() }}</p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="body">
        @if (formError()) {
          <div class="banner" role="alert">
            <mat-icon aria-hidden="true">error</mat-icon>
            <span>{{ formError() }}</span>
          </div>
        }

        <div class="field">
          <label class="label" for="holiday-name">
            Holiday name <span class="req" aria-hidden="true">*</span>
          </label>
          <mat-form-field subscriptSizing="dynamic">
            <input
              matInput
              id="holiday-name"
              formControlName="name"
              maxlength="100"
              autocomplete="off"
              placeholder="e.g. Christmas Day"
              cdkFocusInitial
            />
            <mat-error
              ><app-field-error [control]="form.controls.name" label="Holiday name"
            /></mat-error>
          </mat-form-field>
        </div>

        <div class="field">
          <span class="label" id="holiday-type-label">
            Type <span class="req" aria-hidden="true">*</span>
          </span>
          <div class="types" role="radiogroup" aria-labelledby="holiday-type-label">
            @for (t of types; track t.value) {
              <label class="type" [class.type--on]="values().type === t.value">
                <input type="radio" formControlName="type" [value]="t.value" />
                <span class="type__dot" aria-hidden="true"></span>
                <span class="type__text">
                  <span class="type__title">{{ t.title }}</span>
                  <span class="type__hint">{{ t.hint }}</span>
                </span>
              </label>
            }
          </div>
        </div>

        @if (values().type === 'Company') {
          <div class="field">
            <label class="label" id="holiday-company-label" for="holiday-company">
              Company <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <mat-select
                id="holiday-company"
                formControlName="companyId"
                aria-labelledby="holiday-company-label"
              >
                <mat-option [value]="allCompanies">All companies</mat-option>
                @for (c of companyOptions(); track c.id) {
                  <mat-option [value]="c.id">{{ c.label }}</mat-option>
                }
              </mat-select>
              <mat-hint>Staff of other companies work as usual on this day</mat-hint>
              <mat-error
                ><app-field-error [control]="form.controls.companyId" label="Company"
              /></mat-error>
            </mat-form-field>
          </div>
        }

        <section class="panel" aria-label="Dates">
          <div class="dates" [class.dates--range]="values().multiDay">
            <div class="field">
              <label class="label" for="holiday-start">
                {{ values().multiDay ? 'Start date' : 'Date' }}
                <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="holiday-start"
                  formControlName="start"
                  placeholder="dd/mm/yyyy"
                  autocomplete="off"
                  [matDatepicker]="holidayStartPicker"
                />
                <mat-datepicker-toggle matIconSuffix [for]="holidayStartPicker" />
                <mat-datepicker #holidayStartPicker />
                <mat-hint>One holiday per company per date</mat-hint>
                <mat-error
                  ><app-field-error
                    [control]="form.controls.start"
                    [label]="values().multiDay ? 'Start date' : 'Date'"
                /></mat-error>
              </mat-form-field>
            </div>
            @if (values().multiDay) {
              <div class="field">
                <label class="label" for="holiday-end">
                  End date <span class="req" aria-hidden="true">*</span>
                </label>
                <mat-form-field subscriptSizing="dynamic">
                  <input
                    matInput
                    id="holiday-end"
                    formControlName="end"
                    placeholder="dd/mm/yyyy"
                    autocomplete="off"
                    [matDatepicker]="holidayEndPicker"
                    [min]="values().start"
                  />
                  <mat-datepicker-toggle matIconSuffix [for]="holidayEndPicker" />
                  <mat-datepicker #holidayEndPicker />
                  <mat-error
                    ><app-field-error [control]="form.controls.end" label="End date"
                  /></mat-error>
                </mat-form-field>
              </div>
            }
          </div>
          <mat-slide-toggle formControlName="multiDay" (change)="onMultiDay($event.checked)">
            Lasts more than one day
          </mat-slide-toggle>
          @if (summary(); as text) {
            <p class="summary" aria-live="polite">{{ text }}</p>
          }
        </section>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        <span class="foot__note">Fields marked * are required</span>
        <span class="spacer"></span>
        <button mat-stroked-button type="button" mat-dialog-close [disabled]="saving()">
          Cancel
        </button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="18" aria-hidden="true" />
          }
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create holiday' }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 18px 16px 14px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .tile {
      --tile-size: 42px;
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      margin: 2px 0 0;
      overflow: hidden;
      font-size: 12px;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 17px;
      font-weight: 700;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 18px 22px !important;
      max-height: 70vh;
    }
    .banner {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font-size: 13px;
    }
    .field {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .field mat-form-field {
      width: 100%;
    }
    .label {
      display: block;
      margin: 0 0 5px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .req {
      color: var(--mat-sys-error);
    }
    .types {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .type {
      position: relative;
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface);
      cursor: pointer;
      transition:
        border-color 0.15s,
        background-color 0.15s;
    }
    .type:hover:not(.type--on) {
      background: var(--mat-sys-surface-container-low);
    }
    .type--on {
      border-color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 7%, transparent);
    }
    /* The real radio stays in the accessibility tree and keyboard order, visually hidden. */
    .type input {
      position: absolute;
      opacity: 0;
      width: 1px;
      height: 1px;
      margin: 0;
    }
    .type:has(input:focus-visible) {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .type__dot {
      flex: none;
      width: 16px;
      height: 16px;
      margin-top: 1px;
      border: 2px solid var(--mat-sys-outline);
      border-radius: 50%;
      box-sizing: border-box;
    }
    .type--on .type__dot {
      border-color: var(--app-color-primary);
      background: radial-gradient(circle, var(--app-color-primary) 0 4px, transparent 4.5px);
    }
    .type__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .type__title {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .type__hint {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .panel {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
      padding: 14px 16px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .dates {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 12px;
      width: 100%;
    }
    .dates:not(.dates--range) .field {
      grid-column: 1 / 2;
    }
    .summary {
      margin: 0;
      font-size: 12.5px;
      font-weight: 700;
      color: var(--app-color-primary);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .spacer {
      flex: 1;
    }
    button mat-spinner {
      display: inline-block;
      margin-right: 8px;
    }
    @media (max-width: 499.98px) {
      .types,
      .dates {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class HolidayFormDialogComponent {
  protected readonly data = inject<HolidayFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<HolidayFormDialogComponent, HolidayFormResult>>(MatDialogRef);
  private readonly holidays = inject(HolidayDataService);
  private readonly companiesApi = inject(CompanyDataService);

  protected readonly isEdit = this.data.holiday !== null;
  protected readonly types: { value: Holiday['type']; title: string; hint: string }[] = [
    { value: 'Public', title: 'Public holiday', hint: 'Official holiday for everyone' },
    { value: 'Company', title: 'Company holiday', hint: 'Set by the company for its staff' },
  ];

  protected readonly allCompanies = ALL_COMPANIES;
  /** The saved company of the holiday being edited (null = all companies). */
  private readonly savedCompanyId = this.data.holiday?.companyId ?? null;

  /** Companies for the select; empty when the role cannot list them (the server still checks). */
  private readonly companies = toSignal(
    this.companiesApi.getAll().pipe(catchError(() => of([] as Company[]))),
    { initialValue: [] as Company[] },
  );
  /** Active companies, plus the saved one on edit even when it is inactive or not listed. */
  protected readonly companyOptions = computed(() => {
    const options = this.companies()
      .filter((c) => c.status === 'Active' || c.id === this.savedCompanyId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((c) => ({
        id: c.id,
        label: c.status === 'Active' ? c.name : `${c.name} (inactive)`,
      }));
    const pinned = this.savedCompanyId ?? this.data.companyId ?? null;
    if (pinned !== null && !options.some((o) => o.id === pinned)) {
      options.unshift({ id: pinned, label: 'Current company (name not available)' });
    }
    return options;
  });

  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly form = new FormGroup(
    {
      name: new FormControl(this.data.holiday?.name ?? '', {
        nonNullable: true,
        validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(100)],
      }),
      type: new FormControl<Holiday['type']>(
        this.data.holiday?.type ?? this.data.type ?? 'Public',
        {
          nonNullable: true,
          validators: [Validators.required],
        },
      ),
      /** Only used for a Company holiday; ALL_COMPANIES = every company. */
      companyId: new FormControl<number>(
        (this.data.holiday ? this.savedCompanyId : this.data.companyId) ?? ALL_COMPANIES,
        { nonNullable: true },
      ),
      start: new FormControl(this.data.holiday?.start ?? this.data.date ?? '', {
        nonNullable: true,
        validators: [Validators.required],
      }),
      multiDay: new FormControl(
        !!this.data.holiday && this.data.holiday.end !== this.data.holiday.start,
        { nonNullable: true },
      ),
      end: new FormControl(this.data.holiday?.end ?? '', { nonNullable: true }),
    },
    { validators: [endDateRule] },
  );

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  /** The dates the holiday will cover (empty while the dates are incomplete or invalid). */
  private readonly targetDates = computed(() => {
    const v = this.values();
    if (!ISO_DATE.test(v.start)) return [];
    if (!v.multiDay) return [v.start];
    if (!ISO_DATE.test(v.end) || v.end < v.start) return [];
    return datesBetween(v.start, v.end);
  });

  /** Header line: the holiday's name on edit, and who a Company holiday is for. */
  protected readonly subtitle = computed(() => {
    const v = this.values();
    const base = this.isEdit ? (this.data.holiday?.name ?? '') : 'Public or company day off';
    if (v.type !== 'Company') return base;
    const company =
      v.companyId === ALL_COMPANIES
        ? 'All companies'
        : (this.companyOptions().find((o) => o.id === v.companyId)?.label ?? '');
    return company ? `${base} · ${company}` : base;
  });

  protected readonly tileDate = computed(() =>
    ISO_DATE.test(this.values().start) ? this.values().start : todayIso(),
  );

  /** "1 day · Thu, 24 December 2026" or "5 days · Mon, 13 – Fri, 17 April 2026 · 4 working days". */
  protected readonly summary = computed(() => {
    const dates = this.targetDates();
    if (!dates.length) return '';
    const start = dates[0];
    const end = dates[dates.length - 1];
    const text = `${daysLabel(dates.length)} · ${rangeLabel(start, end)}`;
    if (dates.length === 1) return text;
    const working = workingDaysOff({ start, end });
    return `${text} · ${working} working day${working === 1 ? '' : 's'}`;
  });

  constructor() {
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) {
        this.formError.set('');
      }
    });
  }

  /** Turning the range on starts the end date at the start date. */
  protected onMultiDay(on: boolean): void {
    const end = this.form.controls.end;
    if (on && !ISO_DATE.test(end.value)) {
      end.setValue(this.form.controls.start.value);
    }
    this.form.updateValueAndValidity();
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.form.markAllAsTouched();
    this.form.updateValueAndValidity();
    if (this.form.invalid) {
      return;
    }
    const dates = this.targetDates();
    if (!dates.length) {
      return;
    }
    const name = this.form.controls.name.value.trim();
    const type = this.form.controls.type.value;
    // A Public holiday is always for every company.
    const selected = this.form.controls.companyId.value;
    const companyId = type === 'Company' && selected !== ALL_COMPANIES ? selected : null;
    // Only this holiday's own records (by id): other companies' holidays on the same dates are
    // separate records and stay untouched.
    const existing = this.data.holiday?.days ?? [];

    // Deletes first (they free dates), then changes, then new dates: a clash stops the run early.
    const ops: Observable<unknown>[] = [
      ...existing.filter((d) => !dates.includes(d.date)).map((d) => this.holidays.delete(d.id)),
      ...existing
        .filter(
          (d) =>
            dates.includes(d.date) &&
            (d.name !== name || d.type !== type || (d.companyId ?? null) !== companyId),
        )
        // The API's PUT replaces every field: send the date too, or the record loses it.
        .map((d) => this.holidays.update(d.id, { date: d.date, name, type, companyId })),
      ...dates
        .filter((date) => !existing.some((d) => d.date === date))
        .map((date) => this.holidays.create({ date, name, type, companyId })),
    ];
    if (!ops.length) {
      this.dialogRef.close({ name });
      return;
    }

    this.saving.set(true);
    this.formError.set('');
    from(ops)
      .pipe(
        concatMap((op) => op),
        last(),
      )
      .subscribe({
        next: () => this.dialogRef.close({ name }),
        error: (error: unknown) => {
          this.saving.set(false);
          if (isAppError(error)) {
            this.formError.set(error.message);
            for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
              const control = this.form.get(key === 'date' ? 'start' : key);
              control?.setErrors({ server: message });
              control?.markAsTouched();
            }
          } else {
            this.formError.set('The holiday could not be saved. Please try again.');
          }
        },
      });
  }
}
