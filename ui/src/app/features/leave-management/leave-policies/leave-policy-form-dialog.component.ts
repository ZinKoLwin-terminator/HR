import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { map, startWith } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { EMPLOYMENT_TYPES, EmploymentType } from '../../../core/models/employee.models';
import { LeaveAccrual, LeavePolicy, LeaveType } from '../../../core/models/leave.models';
import { JobGradeRef } from '../../../core/models/organization.models';
import { LeavePolicyDataService } from '../../../core/services/data/leave-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { contrastText } from '../leave-types/leave-type-utils';
import {
  daysText,
  isBasePolicy,
  monthlyDays,
  policyName,
  sameGroup,
  serviceText,
} from './leave-policy-utils';

export interface LeavePolicyFormData {
  /** The policy to edit, or null to add one. */
  policy: LeavePolicy | null;
  /** Leave types, in list order. */
  types: LeaveType[];
  /** Job grades, most junior first. */
  grades: JobGradeRef[];
  /** Every policy, to name the new one and to spot a policy for the same group. */
  policies: LeavePolicy[];
  /** Leave type to start with when adding (e.g. the open tab). */
  leaveTypeId: number | null;
}

/** Longest policy name the API accepts. */
const NAME_MAX = 100;

function withoutId(policy: LeavePolicy): Omit<LeavePolicy, 'id'> {
  const copy: Partial<LeavePolicy> = { ...policy };
  delete copy.id;
  return copy as Omit<LeavePolicy, 'id'>;
}

/**
 * Add or edit a leave policy: the leave type, the group it applies to (grade and employment type),
 * days, minimum service, accrual and status. The name is generated from the group.
 */
@Component({
  selector: 'app-leave-policy-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    FieldErrorComponent,
  ],
  template: `
    <header class="head">
      <span
        class="tile"
        [style.background]="type()?.color ?? '#6b7280'"
        [style.color]="tileText()"
        aria-hidden="true"
      >
        {{ type()?.code ?? 'NEW' }}
      </span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit leave policy' : 'Add leave policy' }}</h2>
        <p>
          {{ isEdit ? data.policy?.name : 'Override the yearly days for a group of employees' }}
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="body">
        @if (formError()) {
          <div class="banner banner--error" role="alert">
            <mat-icon aria-hidden="true">error</mat-icon>
            <span>{{ formError() }}</span>
          </div>
        }

        <!-- Leave -->
        <section class="section" aria-labelledby="lp-leave">
          <h3 class="section__title" id="lp-leave">Leave</h3>
          @if (typeChoices().length) {
            <div class="type-chips" role="radiogroup" aria-labelledby="lp-leave">
              @for (t of typeChoices(); track t.id) {
                @let on = values().leaveTypeId === t.id;
                <button
                  type="button"
                  role="radio"
                  class="type-chip"
                  [class.type-chip--on]="on"
                  [attr.aria-checked]="on"
                  (click)="setType(t.id)"
                >
                  <span class="dot" [style.background]="t.color" aria-hidden="true"></span>
                  {{ t.name }}
                </button>
              }
            </div>
          } @else {
            <p class="empty">Add a leave type first; policies change the days of a leave type.</p>
          }
          @if (form.controls.leaveTypeId.touched && form.controls.leaveTypeId.invalid) {
            <p class="field-error" role="alert">
              {{ form.controls.leaveTypeId.errors?.['server'] ?? 'Choose a leave type.' }}
            </p>
          }
        </section>

        <!-- Applies to -->
        <section class="section" aria-labelledby="lp-applies">
          <h3 class="section__title" id="lp-applies">Applies to</h3>
          <div class="row">
            <div class="field">
              <span class="label" id="lp-grade-label">Job grade</span>
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  canSelectNullableOptions
                  formControlName="jobGradeId"
                  aria-labelledby="lp-grade-label"
                >
                  <mat-option [value]="null">All grades</mat-option>
                  @for (g of data.grades; track g.id) {
                    <mat-option [value]="g.id">{{ g.code }} · {{ g.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>
            <div class="field">
              <span class="label" id="lp-employment-label">Employment type</span>
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  canSelectNullableOptions
                  formControlName="employmentType"
                  aria-labelledby="lp-employment-label"
                >
                  <mat-option [value]="null">All employment types</mat-option>
                  @for (e of employmentTypes; track e) {
                    <mat-option [value]="e">{{ e }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>
          </div>
        </section>

        <!-- Entitlement -->
        <section class="section" aria-labelledby="lp-entitlement">
          <h3 class="section__title" id="lp-entitlement">Entitlement</h3>
          <div class="row">
            <div class="field">
              <label class="label" for="lp-days">
                Days per year <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="lp-days"
                  type="number"
                  min="0"
                  max="365"
                  step="0.5"
                  formControlName="daysPerYear"
                />
                <span matTextSuffix class="unit">days</span>
                @if (type(); as t) {
                  <mat-hint>Leave type default: {{ days(t.defaultDaysPerYear) }}</mat-hint>
                }
                <mat-error
                  ><app-field-error [control]="form.controls.daysPerYear" label="Days per year"
                /></mat-error>
              </mat-form-field>
            </div>
            <div class="field">
              <label class="label" for="lp-service">
                Minimum service <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="lp-service"
                  type="number"
                  min="0"
                  max="120"
                  formControlName="minServiceMonths"
                />
                <span matTextSuffix class="unit">months</span>
                <mat-hint>0 = entitled from the first day</mat-hint>
                <mat-error
                  ><app-field-error
                    [control]="form.controls.minServiceMonths"
                    label="Minimum service"
                /></mat-error>
              </mat-form-field>
            </div>
          </div>

          <div class="field">
            <span class="label" id="lp-accrual">
              Accrual <span class="req" aria-hidden="true">*</span>
            </span>
            <div class="accruals" role="radiogroup" aria-labelledby="lp-accrual">
              @for (a of accruals(); track a.value) {
                @let on = values().accrual === a.value;
                <button
                  type="button"
                  role="radio"
                  class="accrual"
                  [class.accrual--on]="on"
                  [attr.aria-checked]="on"
                  (click)="setAccrual(a.value)"
                >
                  <span class="radio" aria-hidden="true"></span>
                  <span class="accrual__text">
                    <span class="accrual__title">{{ a.title }}</span>
                    <span class="accrual__hint">{{ a.hint }}</span>
                  </span>
                </button>
              }
            </div>
          </div>

          <div class="card">
            <div class="card__text">
              <span class="card__title" id="lp-active">Active</span>
              <span class="card__hint"
                >Inactive policies are skipped when working out entitlement</span
              >
            </div>
            <mat-slide-toggle formControlName="active" aria-labelledby="lp-active" />
          </div>
        </section>

        @if (clash(); as c) {
          <div class="banner banner--error" role="alert">
            <mat-icon aria-hidden="true">error_outline</mat-icon>
            <span
              >A policy for exactly this group already exists: {{ c.name }} ({{ days(c.daysPerYear)
              }}{{ c.status === 'Active' ? '' : ', inactive' }}). Edit that one instead, or change
              the grade or employment type.</span
            >
          </div>
        }

        <div class="summary" aria-live="polite">
          <mat-icon aria-hidden="true">check</mat-icon>
          <span>
            <strong>Policy name:</strong> {{ name() }}<br />
            {{ summary() }}
          </span>
        </div>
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
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create policy' }}</span>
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
      display: grid;
      place-items: center;
      flex: none;
      width: 46px;
      height: 46px;
      padding: 2px;
      border-radius: 12px;
      box-sizing: border-box;
      font-size: 11px;
      font-weight: 800;
      overflow-wrap: anywhere;
      transition: background-color 0.15s;
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      margin: 2px 0 0;
      font-size: 12px;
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
      gap: 18px;
      padding: 18px 22px !important;
      max-height: 70vh;
      overflow-x: hidden;
    }
    .banner {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 12px 14px;
      border: 1px solid transparent;
      border-radius: var(--app-radius-md);
      font-size: 13px;
      line-height: 1.5;
    }
    .banner mat-icon {
      flex: none;
      margin-top: 1px;
      font-size: 17px;
      width: 17px;
      height: 17px;
    }
    .banner--error {
      border-color: light-dark(#fecaca, #7f1d1d);
      background: light-dark(#fef2f2, #3b0d0d);
      color: light-dark(#991b1b, #fecaca);
    }
    .section {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .section__title {
      margin: 0;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--app-color-primary);
    }
    .row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
      align-items: start;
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
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .req {
      color: var(--mat-sys-error);
    }
    .unit {
      padding-left: 4px;
      font-size: 12px;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .empty,
    .field-error {
      margin: 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .field-error {
      color: var(--mat-sys-error);
    }
    .type-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .type-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 36px;
      padding: 0 13px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .type-chip:hover:not(.type-chip--on) {
      background: var(--mat-sys-surface-container-low);
    }
    .type-chip--on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
      font-weight: 700;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
    }
    .accruals {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .accrual {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 11px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .accrual:hover:not(.accrual--on) {
      background: var(--mat-sys-surface-container-low);
    }
    .accrual--on {
      border: 2px solid var(--app-color-primary);
      padding: 10px 13px;
      background: color-mix(in srgb, var(--app-color-primary) 5%, var(--mat-sys-surface));
    }
    .radio {
      flex: none;
      width: 18px;
      height: 18px;
      border: 2px solid var(--mat-sys-outline);
      border-radius: 50%;
      box-sizing: border-box;
    }
    .accrual--on .radio {
      border: 5px solid var(--app-color-primary);
    }
    .accrual__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .accrual__title {
      font-size: 13.5px;
      font-weight: 700;
    }
    .accrual__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .type-chip:focus-visible,
    .accrual:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      min-width: 0;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface);
    }
    .card__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .card__title {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .card__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .summary {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 12px 16px;
      border: 1px solid light-dark(#ccfbf1, #134e4a);
      border-radius: var(--app-radius-md);
      background: light-dark(#f0fdfa, #042f2e);
      color: var(--mat-sys-on-surface);
      font-size: 13px;
      line-height: 1.55;
    }
    .summary mat-icon {
      flex: none;
      margin-top: 1px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--apex-active);
    }
    .summary strong {
      color: light-dark(#115e59, var(--app-color-accent-light));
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
    @media (max-width: 599.98px) {
      .row,
      .accruals {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class LeavePolicyFormDialogComponent {
  protected readonly data = inject<LeavePolicyFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LeavePolicyFormDialogComponent, LeavePolicy>>(MatDialogRef);
  private readonly policiesApi = inject(LeavePolicyDataService);

  protected readonly isEdit = this.data.policy !== null;
  protected readonly employmentTypes = EMPLOYMENT_TYPES;

  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  /** Active leave types, plus the policy's own type when it is inactive. */
  protected readonly typeChoices = computed(() =>
    this.data.types.filter((t) => t.status === 'Active' || t.id === this.data.policy?.leaveTypeId),
  );

  private readonly startTypeId =
    this.data.policy?.leaveTypeId ??
    this.typeChoices().find((t) => t.id === this.data.leaveTypeId)?.id ??
    this.typeChoices()[0]?.id ??
    null;

  protected readonly form = new FormGroup({
    leaveTypeId: new FormControl<number | null>(this.startTypeId, {
      validators: [Validators.required],
    }),
    jobGradeId: new FormControl<number | null>(this.data.policy?.jobGradeId ?? null),
    employmentType: new FormControl<EmploymentType | null>(
      this.data.policy?.employmentType ?? null,
    ),
    daysPerYear: new FormControl<number | null>(this.data.policy?.daysPerYear ?? null, {
      validators: [Validators.required, HrmsValidators.numberBetween(0, 365)],
    }),
    minServiceMonths: new FormControl<number | null>(this.data.policy?.minServiceMonths ?? 0, {
      validators: [Validators.required, HrmsValidators.numberBetween(0, 120)],
    }),
    accrual: new FormControl<LeaveAccrual>(this.data.policy?.accrual ?? 'Upfront', {
      nonNullable: true,
    }),
    active: new FormControl((this.data.policy?.status ?? 'Active') === 'Active', {
      nonNullable: true,
    }),
  });

  /** Current values, updated on every change. */
  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly type = computed(
    () => this.data.types.find((t) => t.id === this.values().leaveTypeId) ?? null,
  );
  protected readonly tileText = computed(() => contrastText(this.type()?.color ?? '#6b7280'));

  private readonly group = computed(() => ({
    leaveTypeId: this.values().leaveTypeId ?? 0,
    jobGradeId: this.values().jobGradeId,
    employmentType: this.values().employmentType,
  }));

  /** Editing a policy without moving it to another group keeps its name and is never a clash. */
  private readonly sameAsBefore = computed(
    () => !!this.data.policy && sameGroup(this.data.policy, this.group()),
  );

  /** Another policy for exactly this leave type, grade and employment type. */
  protected readonly clash = computed(() =>
    this.sameAsBefore()
      ? null
      : (this.data.policies.find(
          (p) => p.id !== this.data.policy?.id && sameGroup(p, this.group()),
        ) ?? null),
  );

  protected readonly name = computed(() => {
    if (this.sameAsBefore()) {
      return this.data.policy!.name;
    }
    const type = this.type();
    if (!type) {
      return 'Choose a leave type';
    }
    const grade = this.data.grades.find((g) => g.id === this.values().jobGradeId);
    const base = policyName(type.name, grade?.name ?? null, this.values().employmentType).slice(
      0,
      NAME_MAX,
    );
    const taken = new Set(
      this.data.policies.filter((p) => p.id !== this.data.policy?.id).map((p) => p.name),
    );
    let name = base;
    for (let n = 2; taken.has(name); n++) {
      name = `${base.slice(0, NAME_MAX - 5)} (${n})`;
    }
    return name;
  });

  private readonly days$ = computed(() => {
    const raw = this.values().daysPerYear;
    return raw === null || (raw as unknown) === '' || !Number.isFinite(Number(raw))
      ? null
      : Number(raw);
  });

  protected readonly accruals = computed(() => {
    const days = this.days$();
    return [
      { value: 'Upfront' as const, title: 'Upfront', hint: 'Full amount on 1 January' },
      {
        value: 'Monthly' as const,
        title: 'Monthly',
        hint: days
          ? `Earned ${daysText(monthlyDays(days))} each month`
          : 'Earned a little each month',
      },
    ];
  });

  /** "Base policy · 15 days a year · given upfront · after 3 months of service." */
  protected readonly summary = computed(() => {
    const v = this.values();
    const days = this.days$();
    const service = Number(v.minServiceMonths) || 0;
    const parts = [
      isBasePolicy(v) ? 'Base policy' : 'Specific policy',
      `${days === null ? '—' : days} days a year`,
      v.accrual === 'Monthly' ? 'earned monthly' : 'given upfront',
    ];
    if (service > 0) parts.push(`after ${serviceText(service)} of service`);
    if (!v.active) parts.push('inactive');
    return `${parts.join(' · ')}.`;
  });

  constructor() {
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) {
        this.formError.set('');
      }
    });
  }

  protected days(n: number): string {
    return daysText(n);
  }

  protected setType(id: number): void {
    this.form.controls.leaveTypeId.setValue(id);
    this.form.controls.leaveTypeId.markAsDirty();
  }

  protected setAccrual(value: LeaveAccrual): void {
    this.form.controls.accrual.setValue(value);
    this.form.controls.accrual.markAsDirty();
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.form.markAllAsTouched();
    if (this.form.invalid || this.clash()) {
      return;
    }
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const values = {
      name: this.name(),
      leaveTypeId: Number(v.leaveTypeId),
      jobGradeId: v.jobGradeId,
      employmentType: v.employmentType,
      daysPerYear: Number(v.daysPerYear),
      accrual: v.accrual,
      minServiceMonths: Number(v.minServiceMonths),
      status: v.active ? ('Active' as const) : ('Inactive' as const),
    };
    const existing = this.data.policy;
    // Editing keeps any other fields of the policy (e.g. the row version the API issued).
    const request = existing
      ? this.policiesApi.update(existing.id, { ...withoutId(existing), ...values })
      : this.policiesApi.create(values);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            const control = this.form.get(key === 'status' ? 'active' : key);
            control?.setErrors({ server: message });
            control?.markAsTouched();
          }
        } else {
          this.formError.set('The leave policy could not be saved. Please try again.');
        }
      },
    });
  }
}
