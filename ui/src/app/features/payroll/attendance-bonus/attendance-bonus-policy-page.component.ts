import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MonthPickerDirective } from '../../../shared/forms/month-picker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { catchError, filter, forkJoin, map, of, startWith } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import {
  AttendanceBonusPolicy,
  AttendanceBonusTier,
  SalaryComponent,
} from '../../../core/models/payroll.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  AttendanceBonusPolicyDataService,
  SalaryComponentDataService,
} from '../../../core/services/data/payroll-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  BONUS_MAX_DAYS,
  bonusPolicyErrors,
  bonusTierRange,
} from '../../../core/utilities/attendance-bonus';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { FilterPopupComponent } from '../../../shared/components/filter-popup/filter-popup.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { monthLabel, policyRuleRows } from '../../../core/utilities/policy-scope';
import { PolicyRulesComponent } from '../../../shared/components/policy-rules/policy-rules.component';
import { bonusExample, bonusFormula, formatAmount } from '../../../core/utilities/policy-formulas';
import { pickerMessage } from '../../../shared/validators/validation-messages';

type TierForm = FormGroup<{
  fromDays: FormControl<number | null>;
  amount: FormControl<number | null>;
}>;

/** A new rule starts with three steps (0, 0.5 and 1.5 days); the amounts are filled in. */
const STARTER_TIERS: AttendanceBonusTier[] = [
  { fromDays: 0, amount: 0 },
  { fromDays: 0.5, amount: 0 },
  { fromDays: 1.5, amount: 0 },
];

/**
 * Attendance bonus rules: one for every company, and one for each company that differs. The
 * generator on Pay Items pays the tier of the days counted in a month.
 */
@Component({
  selector: 'app-attendance-bonus-policy-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MonthPickerDirective,
    MatFormFieldModule,
    MatIconModule,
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
      title="Attendance bonus"
      description="A monthly bonus for good attendance, paid by tier of the days counted (leave, absence, days outside employment). Lateness is ignored. Generate it on Pay Items. Sample rules."
    >
      <app-filter-popup
        pageActions
        title="Try it"
        buttonLabel="Try it"
        doneLabel="Close"
        [activeCount]="0"
      >
        <div class="try" [formGroup]="sample">
          <mat-form-field>
            <mat-label>Days counted</mat-label>
            <input matInput type="number" min="0" step="0.5" formControlName="days" />
          </mat-form-field>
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
            <p class="muted">Who the rule applies to, from which month, and what it pays as.</p>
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
                <mat-hint>Earlier months get no bonus</mat-hint>
                <mat-error>{{ error(form.controls.effectiveFrom) }}</mat-error>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>{{
                  scope() === null ? 'Select component' : 'Pay as component'
                }}</mat-label>
                <mat-select formControlName="salaryComponentId">
                  @for (c of earnings(); track c.id) {
                    <mat-option [value]="c.id">{{ c.name }} ({{ c.code }})</mat-option>
                  }
                </mat-select>
                <mat-hint>An active earning; the bonus is a pay item of it</mat-hint>
                <mat-error>{{ error(form.controls.salaryComponentId) }}</mat-error>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>{{
                  scope() === null ? 'Select job grades' : 'Excluded job grades'
                }}</mat-label>
                <mat-select formControlName="excludedJobGradeIds" multiple>
                  @for (g of grades(); track g.id) {
                    <mat-option [value]="g.id">{{ g.name }} ({{ g.code }})</mat-option>
                  }
                </mat-select>
                <mat-hint>Employees of these grades get no bonus</mat-hint>
                <mat-error>{{ error(form.controls.excludedJobGradeIds) }}</mat-error>
              </mat-form-field>
            </div>
            <mat-slide-toggle class="active-toggle" formControlName="isActive">
              {{ values().isActive ? 'Active: generating pays it' : 'Inactive: nobody is paid' }}
            </mat-slide-toggle>
          </section>

          <section class="panel" aria-labelledby="tiers-heading">
            <h2 id="tiers-heading">Bonus by days counted</h2>
            <p class="muted">
              Days count in steps of 0.5. Each tier runs up to the next one; the first starts at 0.
              An amount of 0 pays nothing.
            </p>
            @if (error(form.controls.tiers)) {
              <p class="form-error">{{ error(form.controls.tiers) }}</p>
            }
            <div formArrayName="tiers">
              @for (tier of tiers.controls; track tier; let i = $index) {
                <div class="tier" [formGroupName]="i">
                  <mat-form-field>
                    <mat-label>From days</mat-label>
                    <input
                      matInput
                      type="number"
                      min="0"
                      [max]="maxDays"
                      step="0.5"
                      formControlName="fromDays"
                    />
                    <mat-hint>{{ range(i) }}</mat-hint>
                    <mat-error>{{ error(tier.controls.fromDays) }}</mat-error>
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Bonus ({{ currency() }})</mat-label>
                    <input matInput type="number" min="0" formControlName="amount" />
                    <mat-error>{{ error(tier.controls.amount) }}</mat-error>
                  </mat-form-field>
                  <button
                    mat-icon-button
                    type="button"
                    [attr.aria-label]="'Remove tier ' + (i + 1)"
                    [disabled]="tiers.length === 1 || !canEdit()"
                    (click)="removeTier(i)"
                  >
                    <mat-icon>delete</mat-icon>
                  </button>
                </div>
              }
            </div>
            @if (canEdit()) {
              <button
                mat-stroked-button
                type="button"
                [disabled]="scope() === null && !fresh()"
                (click)="addTier()"
              >
                <mat-icon>add</mat-icon>Add tier
              </button>
            }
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
    .active-toggle {
      margin-top: 12px;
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
    .muted {
      margin: 0 0 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .tier {
      display: grid;
      grid-template-columns: 180px minmax(0, 240px) 48px;
      gap: 12px;
      margin-bottom: 8px;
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
    @media (max-width: 699.98px) {
      .tier {
        grid-template-columns: minmax(0, 1fr) 48px;
      }
      .tier > :not(button) {
        grid-column: 1;
      }
      .tier > button {
        grid-column: 2;
        grid-row: 1;
      }
    }
  `,
})
export class AttendanceBonusPolicyPageComponent implements HasUnsavedChanges {
  private readonly api = inject(AttendanceBonusPolicyDataService);
  private readonly componentsApi = inject(SalaryComponentDataService);
  private readonly lookups = inject(OrganizationLookupService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly fb = inject(FormBuilder);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  protected readonly maxDays = BONUS_MAX_DAYS;
  protected readonly canEdit = computed(() => this.permissions.can('payroll:Edit'));
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({
        policies: this.api.getAll(),
        components: this.componentsApi.getAll().pipe(catchError(() => of([] as SalaryComponent[]))),
        organization: this.lookups.organization(),
      }),
  });
  private readonly policies = computed(() => safeValue(this.data)?.policies ?? []);
  protected readonly companies = computed(() =>
    [...(safeValue(this.data)?.organization.companies ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
  );
  protected readonly grades = computed(() => safeValue(this.data)?.organization.jobGrades ?? []);
  /** Active earnings, and the one the rule already uses. */
  protected readonly earnings = computed(() =>
    (safeValue(this.data)?.components ?? [])
      .filter(
        (c) =>
          c.type === 'Earning' && (c.status === 'Active' || c.id === this.own()?.salaryComponentId),
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  /** Every saved rule, for the table above the form. */
  protected readonly rules = computed(() =>
    policyRuleRows(this.policies(), this.companies(), todayIso(), (p) => ({
      status: p.isActive ? 'Active' : 'Inactive',
      tone: p.isActive ? 'success' : 'neutral',
      from: monthLabel(p.effectiveFrom),
      detail: `${p.tiers.length} tier${p.tiers.length === 1 ? '' : 's'}, up to ${this.currency()} ${formatAmount(
        Math.max(0, ...p.tiers.map((t) => t.amount)),
      )}`,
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
    salaryComponentId: this.fb.control<number | null>(null),
    excludedJobGradeIds: this.fb.nonNullable.control<number[]>([]),
    tiers: this.fb.array<TierForm>([]),
  });
  protected readonly sample = this.fb.group({ days: this.fb.control<number | null>(1) });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  private readonly sampleValues = toSignal(this.sample.valueChanges, {
    initialValue: this.sample.value,
  });
  protected readonly sampleText = computed(() => {
    const days = this.sampleValues().days;
    const { tiers } = this.read();
    if (days == null || days < 0 || !tiers.length) return 'Enter the days counted.';
    return bonusExample(tiers, days, this.currency());
  });
  /** The formula with the rule's tiers and excluded grades, as the form stands. */
  protected readonly formula = computed(() => {
    const { tiers, excludedJobGradeIds } = this.read();
    const complete = tiers.filter((t) => Number.isFinite(t.fromDays) && Number.isFinite(t.amount));
    const grades = this.grades()
      .filter((g) => excludedJobGradeIds.includes(g.id))
      .map((g) => g.code);
    return bonusFormula(complete, this.currency(), grades);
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

  protected get tiers(): FormArray<TierForm> {
    return this.form.controls.tiers;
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
    this.tiers.clear();
    this.tiers.push(
      this.tierForm({ fromDays: null as unknown as number, amount: null as unknown as number }),
    );
    this.form.reset({
      isActive: false,
      effectiveFrom: '',
      salaryComponentId: null,
      excludedJobGradeIds: [],
      tiers: [{ fromDays: null as unknown as number, amount: null as unknown as number }],
    });
    if (this.canEdit()) this.form.enable();
    else this.form.disable();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  protected hasOwn(companyId: number): boolean {
    return this.policies().some((p) => p.companyId === companyId);
  }

  /** The scope's rule, else the shared one to start from, else a new inactive rule. */
  protected load(): void {
    if (this.fresh()) {
      if (this.scope() === null) this.blank();
      return;
    }
    const source = this.own() ?? this.shared();
    this.formError.set('');
    if (this.scope() === null) {
      // Nothing is chosen yet: the form stays empty.
      this.tiers.clear();
      this.form.reset();
      this.form.disable();
      return;
    }
    const tiers = source?.tiers ?? STARTER_TIERS;
    this.tiers.clear();
    for (const tier of tiers) this.tiers.push(this.tierForm(tier));
    this.form.reset({
      // A company starts from the shared rule, but never already paying.
      isActive: this.own() ? source!.isActive : false,
      effectiveFrom: (source?.effectiveFrom ?? todayIso()).slice(0, 7),
      salaryComponentId: source?.salaryComponentId ?? null,
      excludedJobGradeIds: [...(source?.excludedJobGradeIds ?? [])],
      tiers: tiers.map((t) => ({ ...t })),
    });
    if (this.canEdit()) this.form.enable();
    else this.form.disable();
  }

  protected range(index: number): string {
    const { tiers } = this.read();
    return Number.isFinite(tiers[index]?.fromDays) ? bonusTierRange(tiers, index) : '';
  }

  protected addTier(): void {
    const last = this.tiers.at(-1)?.controls.fromDays.value ?? -1;
    this.tiers.push(this.tierForm({ fromDays: last + 1, amount: 0 }));
    this.form.markAsDirty();
  }

  protected removeTier(index: number): void {
    this.tiers.removeAt(index);
    this.form.markAsDirty();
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
    const errors = bonusPolicyErrors(policy);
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
        this.toast.success('Attendance bonus rule saved.');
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

  /** The form as a rule. Blank numbers become NaN, which the rules reject. */
  private read(): Omit<AttendanceBonusPolicy, 'id'> {
    const v = this.values();
    const number = (value: number | null) => value ?? NaN;
    return {
      companyId: !this.scope() ? null : this.scope(),
      isActive: v.isActive,
      effectiveFrom: v.effectiveFrom ? `${v.effectiveFrom}-01` : '',
      salaryComponentId: v.salaryComponentId ?? 0,
      tiers: v.tiers.map((t) => ({ fromDays: number(t.fromDays), amount: number(t.amount) })),
      excludedJobGradeIds: [...v.excludedJobGradeIds],
    };
  }

  private tierForm(tier: AttendanceBonusTier): TierForm {
    return this.fb.group({
      fromDays: this.fb.control<number | null>(tier.fromDays),
      amount: this.fb.control<number | null>(tier.amount),
    });
  }

  private clearErrors(): void {
    this.formError.set('');
    const controls = [
      ...Object.values(this.form.controls),
      ...this.tiers.controls.flatMap((t) => Object.values(t.controls)),
    ];
    for (const control of controls) control.setErrors(null);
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
