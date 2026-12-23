import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MonthPickerDirective } from '../../../shared/forms/month-picker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { filter, forkJoin, map, startWith } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import { ProrationMethod, ProrationPolicy } from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { ProrationPolicyDataService } from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  PRORATION_MAX_FIXED_DAYS,
  PRORATION_METHODS,
  PRORATION_MIN_FIXED_DAYS,
  prorationDaysPastFixed,
  prorationPolicyErrors,
  prorationUsesDays,
} from '../../../core/utilities/proration';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { FilterPopupComponent } from '../../../shared/components/filter-popup/filter-popup.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { addMonths, startOfMonth, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { monthLabel, policyRuleRows } from '../../../core/utilities/policy-scope';
import { PolicyRulesComponent } from '../../../shared/components/policy-rules/policy-rules.component';
import { prorationExample, prorationFormula } from '../../../core/utilities/policy-formulas';
import { pickerMessage } from '../../../shared/validators/validation-messages';

/**
 * Salary proration rules: one for every company, and one for each company that differs. Payroll
 * processing prorates the basic and the Fixed components of a part month by calendar days or on a
 * fixed month (see calculatePay).
 */
@Component({
  selector: 'app-proration-policy-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MonthPickerDirective,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
    PageHeaderComponent,
    FilterPopupComponent,
    PolicyRulesComponent,
    EmptyStateComponent,
  ],
  template: `
    <app-page-header
      title="Salary proration"
      description="How the basic salary and Fixed components are prorated for a part month (joining or leaving): by calendar days, on a fixed month, or by days employed. Without an active rule, calendar days are used."
    >
      <app-filter-popup
        pageActions
        title="Try it"
        buttonLabel="Try it"
        doneLabel="Close"
        [activeCount]="0"
      >
        <div class="try" [formGroup]="sample">
          <div class="grid">
            <mat-form-field>
              <mat-label>Basic salary ({{ currency() }})</mat-label>
              <input matInput type="number" min="0" formControlName="basic" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Days in the month</mat-label>
              <input
                matInput
                type="number"
                min="28"
                max="31"
                step="1"
                formControlName="monthDays"
              />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Days employed</mat-label>
              <input matInput type="number" min="1" step="1" formControlName="daysEmployed" />
              <mat-hint>From joining, or up to leaving</mat-hint>
            </mat-form-field>
            @if (values().method === 'DaysEmployed') {
              <mat-form-field>
                <mat-label>Part month</mat-label>
                <mat-select formControlName="partMonth">
                  <mat-option value="Joined">Joined in the month</mat-option>
                  <mat-option value="Left">Left in the month</mat-option>
                </mat-select>
                <mat-hint>Days after the fixed days are not paid</mat-hint>
              </mat-form-field>
            }
          </div>
          <p class="result" aria-live="polite">{{ sampleText() }}</p>
        </div>
      </app-filter-popup>
    </app-page-header>

    @if (data.error()) {
      <app-empty-state icon="error" title="The rule could not be loaded" [message]="loadError()">
        <button mat-flat-button type="button" (click)="data.reload()">Try again</button>
      </app-empty-state>
    } @else if (data.hasValue()) {
      <div class="split">
        <app-policy-rules
          [rows]="rules()"
          [selected]="scope() ?? -1"
          [addable]="canEdit()"
          [canAdd]="nextFreeScope() !== null"
          (pick)="changeScope($event)"
          (add)="addRule()"
        />
        <form [formGroup]="form" (ngSubmit)="save()" novalidate class="form">
          <section class="panel" aria-labelledby="details-heading">
            <h2 id="details-heading">Rule details</h2>
            <p class="muted">Who the rule applies to, from which month, and how it works.</p>
            <div class="grid">
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>{{ scope() === null ? 'Select company' : 'Applies to' }}</mat-label>
                <mat-select
                  [value]="scope()"
                  (selectionChange)="changeScope($event.value, $event.source)"
                >
                  <mat-option [value]="0">All companies</mat-option>
                  @for (c of companies(); track c.id) {
                    <mat-option [value]="c.id">
                      {{ c.name }}{{ hasOwn(c.id) ? ' (own rule)' : '' }}
                    </mat-option>
                  }
                </mat-select>
                <mat-hint>{{ scopeHint() }}</mat-hint>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>From month</mat-label>
                <input
                  matInput
                  formControlName="effectiveFrom"
                  placeholder="mm/yyyy"
                  autocomplete="off"
                  appMonthPicker
                  [matDatepicker]="fromMonthPicker"
                />
                <mat-datepicker-toggle matIconSuffix [for]="fromMonthPicker" />
                <mat-datepicker #fromMonthPicker appMonthPicker />
                <mat-hint>Earlier months use calendar days</mat-hint>
                <mat-error>{{ error(form.controls.effectiveFrom) }}</mat-error>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>Prorate a part month by</mat-label>
                <mat-select formControlName="method">
                  @for (m of methods; track m.value) {
                    <mat-option [value]="m.value">{{ m.label }}</mat-option>
                  }
                </mat-select>
                <mat-error>{{ error(form.controls.method) }}</mat-error>
              </mat-form-field>
              @if (usesDays()) {
                <mat-form-field subscriptSizing="dynamic">
                  <mat-label>Days in the fixed month</mat-label>
                  <input
                    matInput
                    type="number"
                    [min]="minDays"
                    [max]="maxDays"
                    step="1"
                    formControlName="fixedDays"
                  />
                  <mat-hint>{{ minDays }} to {{ maxDays }}, for example 30</mat-hint>
                  <mat-error>{{ error(form.controls.fixedDays) }}</mat-error>
                </mat-form-field>
              }
            </div>
            <mat-slide-toggle class="active-toggle" formControlName="isActive">
              {{
                values().isActive
                  ? 'Active: payroll prorates by this rule'
                  : 'Inactive: payroll uses calendar days'
              }}
            </mat-slide-toggle>
          </section>

          <section class="panel" aria-labelledby="formula-heading">
            <h2 id="formula-heading">How it is worked out</h2>
            <p class="formula">{{ formula().formula }}</p>
            <ul class="steps">
              @for (step of formula().steps; track $index) {
                <li>{{ step }}</li>
              }
            </ul>
          </section>

          @if (formError()) {
            <p class="form-error" role="alert">{{ formError() }}</p>
          }
          <div class="actions">
            @if (own() && scope() !== 0 && canEdit()) {
              <button mat-stroked-button type="button" class="danger" (click)="removeOwn()">
                Remove own rule
              </button>
            }
            <span class="spacer"></span>
            <button mat-stroked-button type="button" [disabled]="form.pristine" (click)="reset()">
              Reset
            </button>
            <button
              mat-flat-button
              type="submit"
              [disabled]="saving() || !canEdit() || scope() === null || (form.pristine && !!own())"
            >
              Save rule
            </button>
          </div>
        </form>
      </div>
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the rule" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .split {
      display: grid;
      grid-template-columns: minmax(0, 5fr) minmax(0, 7fr);
      gap: 16px;
      align-items: start;
    }
    .split > app-policy-rules {
      max-width: none;
      margin-bottom: 0;
      position: sticky;
      top: 16px;
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 0;
    }
    .active-toggle {
      margin-top: 12px;
    }
    .muted {
      margin: 0 0 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 1199.98px) {
      .split {
        grid-template-columns: minmax(0, 1fr);
      }
      .split > app-policy-rules {
        position: static;
        margin-bottom: 16px;
      }
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 8px 16px;
      align-items: start;
    }
    .panel {
      padding: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    h2 {
      margin: 0 0 4px;
      font: var(--mat-sys-title-medium);
    }
    .formula {
      margin: 8px 0;
      padding: 8px 12px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container);
      font-weight: 700;
    }
    .steps {
      margin: 0;
      padding-left: 20px;
    }
    .steps li {
      margin: 2px 0;
    }
    .try {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .result {
      margin: 0;
      font-weight: 700;
    }
    .form-error {
      margin: 0;
      color: var(--mat-sys-error);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .spacer {
      flex: 1;
    }
    .danger {
      color: var(--mat-sys-error);
    }
  `,
})
export class ProrationPolicyPageComponent implements HasUnsavedChanges {
  private readonly api = inject(ProrationPolicyDataService);
  private readonly lookups = inject(OrganizationLookupService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly fb = inject(FormBuilder);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  protected readonly methods = PRORATION_METHODS;
  protected readonly minDays = PRORATION_MIN_FIXED_DAYS;
  protected readonly maxDays = PRORATION_MAX_FIXED_DAYS;
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({
        policies: this.api.getAll(),
        organization: this.lookups.organization(),
      }),
  });
  private readonly policies = computed(() => safeValue(this.data)?.policies ?? []);
  protected readonly companies = computed(() =>
    [...(safeValue(this.data)?.organization.companies ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
  );
  /** Every saved rule, for the table above the form. */
  protected readonly rules = computed(() =>
    policyRuleRows(this.policies(), this.companies(), todayIso(), (p) => ({
      status: p.isActive ? 'Active' : 'Inactive',
      tone: p.isActive ? 'success' : 'neutral',
      from: monthLabel(p.effectiveFrom),
      detail:
        p.method === 'FixedDays'
          ? `Part months on a ${p.fixedDays ?? '?'}-day month`
          : p.method === 'DaysEmployed'
            ? `Part months: days employed ÷ ${p.fixedDays ?? '?'}`
            : 'Part months by calendar days',
    })),
  );

  protected readonly loadError = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );

  /** A company id, 0 for every company, or null until one is chosen (the form stays empty). */
  protected readonly scope = signal<number | null>(null);
  protected readonly own = computed(() =>
    this.scope() === null
      ? null
      : (this.policies().find((p) => (p.companyId ?? 0) === this.scope()) ?? null),
  );
  private readonly shared = computed(
    () => this.policies().find((p) => p.companyId === null) ?? null,
  );
  protected readonly scopeHint = computed(() =>
    this.scope() === 0
      ? 'Companies without their own rule'
      : this.own()
        ? 'This company has its own rule'
        : 'Follows All companies until saved here',
  );

  protected readonly form = this.fb.group({
    isActive: this.fb.nonNullable.control(false),
    /** yyyy-MM */
    effectiveFrom: this.fb.nonNullable.control(''),
    method: this.fb.nonNullable.control<ProrationMethod>('FixedDays'),
    fixedDays: this.fb.control<number | null>(30),
  });
  protected readonly sample = this.fb.group({
    basic: this.fb.control<number | null>(330000),
    monthDays: this.fb.control<number | null>(31),
    daysEmployed: this.fb.control<number | null>(5),
    /** DaysEmployed: a joiner is employed to the month end, a leaver from the 1st. */
    partMonth: this.fb.nonNullable.control<'Joined' | 'Left'>('Joined'),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  /** The method prorates on a number of days (the days field shows). */
  protected readonly usesDays = computed(() => prorationUsesDays(this.values().method));
  private readonly sampleValues = toSignal(this.sample.valueChanges, {
    initialValue: this.sample.value,
  });
  protected readonly sampleText = computed(() => {
    const { basic, monthDays, daysEmployed, partMonth } = this.sampleValues();
    const policy = this.read();
    if (
      basic == null ||
      basic < 0 ||
      monthDays == null ||
      !Number.isInteger(monthDays) ||
      monthDays < 28 ||
      monthDays > 31 ||
      daysEmployed == null ||
      !Number.isInteger(daysEmployed) ||
      daysEmployed < 1 ||
      daysEmployed > monthDays
    ) {
      return 'Enter a basic salary, the days of the month (28–31) and the days employed in it.';
    }
    if (Object.keys(prorationPolicyErrors(policy)).length > 0) return 'Complete the rule first.';
    const fixedDays = prorationUsesDays(policy.method) ? (policy.fixedDays ?? null) : null;
    const countsDaysEmployed = policy.method === 'DaysEmployed';
    // The days employed, as days of the month: a joiner to the month end, a leaver from the 1st.
    const [firstDay, lastDay] =
      partMonth === 'Left' ? [1, daysEmployed] : [monthDays - daysEmployed + 1, monthDays];
    return prorationExample(
      basic,
      monthDays,
      daysEmployed,
      fixedDays,
      this.currency(),
      countsDaysEmployed,
      countsDaysEmployed && fixedDays ? prorationDaysPastFixed(fixedDays, firstDay, lastDay) : 0,
    );
  });
  /** The formula with the rule's method, as the form stands. */
  protected readonly formula = computed(() => {
    const { method, fixedDays } = this.values();
    return prorationFormula(method, fixedDays);
  });

  constructor() {
    // A saved or reloaded rule fills the form; so does another scope.
    effect(() => {
      if (!this.data.hasValue()) return;
      this.own();
      this.scope();
      untracked(() => this.load());
    });
  }

  /** Opens another rule; unsaved edits to the current one are discarded only after asking. */
  protected changeScope(next: number, select?: { value: unknown }): void {
    if (next === this.scope()) return;
    if (this.fresh()) {
      if (!this.policies().some((p) => (p.companyId ?? 0) === next)) {
        // Still a new rule: only the company changes, what was typed stays.
        this.scope.set(next);
        return;
      }
      // That scope already has a rule: open it instead.
      this.fresh.set(false);
    }
    if (!this.form.dirty) {
      this.scope.set(next);
      return;
    }
    this.confirm
      .confirm({
        title: 'Discard unsaved changes?',
        message: 'This rule has changes that are not saved. Opening another rule discards them.',
        confirmText: 'Discard and open',
        destructive: true,
      })
      .subscribe((ok) => {
        if (ok) this.scope.set(next);
        else if (select) select.value = this.scope();
      });
  }

  /** The first scope without a rule of its own: All companies, then each company. */
  protected readonly nextFreeScope = computed<number | null>(() => {
    const taken = new Set(this.policies().map((p) => p.companyId ?? 0));
    if (!taken.has(0)) return 0;
    return this.companies().find((c) => !taken.has(c.id))?.id ?? null;
  });

  /** True while a new, blank rule is being filled in (nothing is copied from another rule). */
  protected readonly fresh = signal(false);

  /** Starts a new rule with every field cleared; the company is chosen in "Applies to". */
  protected addRule(): void {
    if (!this.canEdit() || this.nextFreeScope() === null) return;
    const start = () => {
      this.fresh.set(true);
      this.scope.set(null);
      this.blank();
    };
    if (!this.form.dirty) {
      start();
      return;
    }
    this.confirm
      .confirm({
        title: 'Discard unsaved changes?',
        message: 'This rule has changes that are not saved. Starting a new rule discards them.',
        confirmText: 'Discard and start new',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(start);
  }

  protected reset(): void {
    if (this.fresh()) this.blank();
    else this.load();
  }

  /** Every field empty, keeping the chosen company, if any. */
  private blank(): void {
    this.formError.set('');
    this.form.reset({ isActive: false, effectiveFrom: '', method: 'FixedDays', fixedDays: null });
    if (this.canEdit()) this.form.enable();
    else this.form.disable();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  protected hasOwn(companyId: number): boolean {
    return this.policies().some((p) => p.companyId === companyId);
  }

  /** The scope's rule, else the shared one to start from, else a new inactive rule from next month. */
  protected load(): void {
    if (this.fresh()) {
      if (this.scope() === null) this.blank();
      return;
    }
    const source = this.own() ?? this.shared();
    this.formError.set('');
    if (this.scope() === null) {
      // Nothing is chosen yet: the form stays empty.
      this.form.reset();
      this.form.disable();
      return;
    }
    this.formError.set('');
    this.form.reset({
      // A company starts from the shared rule, but inactive until saved as its own.
      isActive: this.own() ? source!.isActive : false,
      effectiveFrom: (source?.effectiveFrom ?? addMonths(startOfMonth(todayIso()), 1)).slice(0, 7),
      method: source?.method ?? 'FixedDays',
      fixedDays: prorationUsesDays(source?.method) ? source!.fixedDays : 30,
    });
    if (this.canEdit()) this.form.enable();
    else this.form.disable();
  }

  protected error(control: AbstractControl): string {
    return (
      (control.getError('server') as string | null) ??
      pickerMessage(control.errors, 'Month', 'month')
    );
  }

  protected save(): void {
    if (this.saving() || !this.canEdit() || this.scope() === null) return;
    const policy = this.read();
    this.clearErrors();
    const errors = prorationPolicyErrors(policy);
    if (Object.keys(errors).length > 0) {
      this.showErrors(errors, 'Please fix the highlighted fields.');
      return;
    }
    const own = this.own();
    this.saving.set(true);
    (own ? this.api.update(own.id, policy) : this.api.create(policy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.fresh.set(false);
        this.form.markAsPristine();
        this.toast.success('Proration rule saved.');
        this.data.reload();
      },
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error) && error.fieldErrors) {
          this.showErrors(error.fieldErrors, error.message);
        }
        this.toast.error(error);
      },
    });
  }

  protected removeOwn(): void {
    const own = this.own();
    if (!own) return;
    this.confirm
      .confirm({
        title: 'Remove this company’s rule?',
        message: 'The company will follow the rule for all companies again.',
        confirmText: 'Remove',
        destructive: true,
      })
      .pipe(filter(Boolean))
      .subscribe(() =>
        this.api.delete(own.id).subscribe({
          next: () => {
            this.form.markAsPristine();
            this.toast.success('Rule removed.');
            this.data.reload();
          },
          error: (error: unknown) => this.toast.error(error),
        }),
      );
  }

  /** The form as a rule. A blank number of days is null, which the rules reject for a method on days. */
  private read(): Omit<ProrationPolicy, 'id'> {
    const v = this.values();
    return {
      companyId: !this.scope() ? null : this.scope(),
      isActive: v.isActive,
      effectiveFrom: v.effectiveFrom ? `${v.effectiveFrom}-01` : '',
      method: v.method,
      fixedDays: prorationUsesDays(v.method) ? v.fixedDays : null,
    };
  }

  private clearErrors(): void {
    this.formError.set('');
    for (const control of Object.values(this.form.controls)) control.setErrors(null);
  }

  private showErrors(errors: Record<string, string>, message: string): void {
    this.formError.set(message);
    for (const [key, text] of Object.entries(errors)) {
      const control = this.form.get(key);
      control?.setErrors({ server: text });
      control?.markAsTouched();
    }
  }
}
