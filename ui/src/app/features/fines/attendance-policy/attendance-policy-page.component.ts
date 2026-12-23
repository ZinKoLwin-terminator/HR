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
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { Observable, filter, forkJoin, map, of, startWith } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import {
  FINE_METHODS,
  FINE_POLICY_MODES,
  FineMethod,
  FinePolicyMode,
  FinePolicy,
  FinePolicyTier,
} from '../../../core/models/fine.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { FinePolicyDataService } from '../../../core/services/data/fine-data.services';
import { CompanyDataService } from '../../../core/services/data/organization-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  FINE_METHOD_LABELS,
  fineForDay,
  policyErrors,
  tierRange,
} from '../../../core/utilities/fines';
import { dayLabel, policyRuleRows } from '../../../core/utilities/policy-scope';
import { todayIso } from '../../../shared/utilities/date.util';
import { PolicyRulesComponent } from '../../../shared/components/policy-rules/policy-rules.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { FilterPopupComponent } from '../../../shared/components/filter-popup/filter-popup.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { pickerMessage } from '../../../shared/validators/validation-messages';

type TierForm = FormGroup<{
  fromMinutes: FormControl<number | null>;
  method: FormControl<FineMethod>;
  value: FormControl<number | null>;
}>;

const MODE_HINTS: Record<FinePolicyMode, string> = {
  Off: 'No attendance fines.',
  Preview: 'Generating shows the fines without keeping them.',
  On: 'Generating makes pending fines for approval.',
};

/** Attendance fine rules: one for every company, and one for each company that differs. */
@Component({
  selector: 'app-attendance-policy-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatDatepickerModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    PageHeaderComponent,
    FilterPopupComponent,
    PolicyRulesComponent,
    EmptyStateComponent,
  ],
  template: `
    <app-page-header
      title="Fine policy"
      description="How much each late day costs. Fines are made in Staff fines and deducted only after approval. Sample rules, not legal advice."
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
              <mat-label>Basic salary</mat-label>
              <input matInput type="number" min="0" formControlName="basicSalary" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Working days</mat-label>
              <input matInput type="number" min="1" max="31" formControlName="workingDays" />
            </mat-form-field>
            <mat-form-field>
              <mat-label>Minutes late</mat-label>
              <input matInput type="number" min="1" formControlName="minutes" />
            </mat-form-field>
          </div>
          <p class="result" aria-live="polite">{{ sampleText() }}</p>
        </div>
      </app-filter-popup>
    </app-page-header>

    @if (data.error()) {
      <app-empty-state icon="error" title="The policy could not be loaded" [message]="loadError()">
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
                <mat-label>Mode</mat-label>
                <mat-select formControlName="mode">
                  @for (m of modes; track m) {
                    <mat-option [value]="m">{{ m }}</mat-option>
                  }
                </mat-select>
                <mat-hint>{{ modeHint() }}</mat-hint>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>Effective from</mat-label>
                <input
                  matInput
                  formControlName="effectiveFrom"
                  placeholder="dd/mm/yyyy"
                  autocomplete="off"
                  [matDatepicker]="effectiveFromPicker"
                />
                <mat-datepicker-toggle matIconSuffix [for]="effectiveFromPicker" />
                <mat-datepicker #effectiveFromPicker />
                <mat-hint>Earlier days are never fined</mat-hint>
                <mat-error>{{ error(form.controls.effectiveFrom) }}</mat-error>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>Free late days a month</mat-label>
                <input matInput type="number" min="0" max="31" formControlName="freeOccurrences" />
                <mat-error>{{ error(form.controls.freeOccurrences) }}</mat-error>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>Staff fine limit a month (% of basic)</mat-label>
                <input
                  matInput
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  formControlName="capPercent"
                />
                <mat-hint>For staff fines only (late fines do not count), up to 100</mat-hint>
                <mat-error>{{ error(form.controls.capPercent) }}</mat-error>
              </mat-form-field>
            </div>
          </section>

          <section class="panel" aria-labelledby="tiers-heading">
            <h2 id="tiers-heading">Fine by minutes late</h2>
            <p class="muted">
              Minutes count from the shift start once the shift’s grace period has passed. Each tier
              runs up to the next one.
            </p>
            <div formArrayName="tiers">
              @for (tier of tiers.controls; track tier; let i = $index) {
                <div class="tier" [formGroupName]="i">
                  <mat-form-field>
                    <mat-label>From minute</mat-label>
                    <input
                      matInput
                      type="number"
                      min="1"
                      max="1440"
                      formControlName="fromMinutes"
                    />
                    <mat-hint>{{ range(i) }}</mat-hint>
                    <mat-error>{{ error(tier.controls.fromMinutes) }}</mat-error>
                  </mat-form-field>
                  <mat-form-field>
                    <mat-label>Fine</mat-label>
                    <mat-select formControlName="method">
                      @for (m of methods; track m) {
                        <mat-option [value]="m">{{ methodLabels[m] }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>
                  @if (tier.controls.method.value !== 'ProRata') {
                    <mat-form-field>
                      <mat-label>{{
                        tier.controls.method.value === 'PercentOfDailyRate'
                          ? 'Percentage'
                          : 'Amount (' + currency() + ')'
                      }}</mat-label>
                      <input matInput type="number" min="0" formControlName="value" />
                      <mat-hint>0 = no fine</mat-hint>
                      <mat-error>{{ error(tier.controls.value) }}</mat-error>
                    </mat-form-field>
                  } @else {
                    <span></span>
                  }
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
              <button mat-stroked-button type="button" (click)="addTier()">
                <mat-icon>add</mat-icon>Add tier
              </button>
            }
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
      <mat-progress-bar mode="indeterminate" aria-label="Loading the policy" />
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
    .tier {
      display: grid;
      grid-template-columns: 160px minmax(0, 1fr) minmax(0, 1fr) 48px;
      gap: 12px;
      margin-bottom: 8px;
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
export class AttendancePolicyPageComponent implements HasUnsavedChanges {
  private readonly api = inject(FinePolicyDataService);
  private readonly companiesApi = inject(CompanyDataService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly fb = inject(FormBuilder);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  protected readonly modes = FINE_POLICY_MODES;
  protected readonly methods = FINE_METHODS;
  protected readonly methodLabels = FINE_METHOD_LABELS;
  /**
   * Saving updates the scope's own rule (fines:Edit) or creates it (fines:Create), as the API
   * checks; removing an own rule needs fines:Edit, which `own()` implies here.
   */
  protected readonly canEdit = computed(() =>
    this.permissions.can(this.own() ? 'fines:Edit' : 'fines:Create'),
  );
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly data = rxResource({
    stream: () => forkJoin({ policies: this.api.getAll(), companies: this.companiesApi.getAll() }),
  });
  protected readonly companies = computed(() => safeValue(this.data)?.companies ?? []);
  private readonly policies = computed(() => safeValue(this.data)?.policies ?? []);
  /** Every saved rule, for the table above the form. */
  protected readonly rules = computed(() =>
    policyRuleRows(this.policies(), this.companies(), todayIso(), (p) => ({
      status: p.mode,
      tone: p.mode === 'On' ? 'success' : p.mode === 'Preview' ? 'warning' : 'neutral',
      from: dayLabel(p.effectiveFrom),
      detail: `${p.freeOccurrences} free late day${p.freeOccurrences === 1 ? '' : 's'}; ${
        p.capPercent ? `staff fine limit ${p.capPercent}% of basic` : 'no staff fine limit'
      }`,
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
    mode: this.fb.nonNullable.control<FinePolicyMode>('Off'),
    effectiveFrom: this.fb.nonNullable.control(''),
    freeOccurrences: this.fb.control<number | null>(0),
    capPercent: this.fb.control<number | null>(null),
    tiers: this.fb.array<TierForm>([]),
  });
  protected readonly sample = this.fb.group({
    basicSalary: this.fb.control<number | null>(600000),
    workingDays: this.fb.control<number | null>(22),
    minutes: this.fb.control<number | null>(30),
  });

  private readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  private readonly sampleValues = toSignal(this.sample.valueChanges, {
    initialValue: this.sample.value,
  });
  protected readonly modeHint = computed(() => MODE_HINTS[this.values().mode]);
  protected readonly sampleText = computed(() => {
    const { basicSalary, workingDays, minutes } = this.sampleValues();
    const { tiers } = this.read();
    if (!minutes || !tiers.length) return 'Enter the minutes late.';
    const fine = fineForDay(tiers, minutes, {
      basicSalary: basicSalary ?? 0,
      workingDays: workingDays ?? 0,
    });
    const text = fine.amount.toLocaleString('en-US');
    return `${this.currency()} ${text} (${fine.rule}), before free days and the monthly limit`;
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

  /** Every field empty (one empty tier), keeping the chosen company, if any. */
  private blank(): void {
    this.formError.set('');
    const empty = { fromMinutes: null, method: 'Fixed', value: null } as unknown as FinePolicyTier;
    this.tiers.clear();
    this.tiers.push(this.tierForm(empty));
    this.form.reset({
      mode: 'Off',
      effectiveFrom: '',
      freeOccurrences: null,
      capPercent: null,
      tiers: [{ ...empty }],
    });
    if (this.permissions.can('fines:Create')) this.form.enable();
    else this.form.disable();
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  protected hasOwn(companyId: number): boolean {
    return this.policies().some((p) => p.companyId === companyId);
  }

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
    if (!source) return;
    this.tiers.clear();
    for (const tier of source.tiers) this.tiers.push(this.tierForm(tier));
    this.form.reset({
      // A company starts from the shared rule, but never already deducting.
      mode: this.own() ? source.mode : 'Off',
      effectiveFrom: source.effectiveFrom,
      freeOccurrences: source.freeOccurrences,
      capPercent: source.capPercent,
      tiers: source.tiers.map((t) => ({ ...t })),
    });
    if (this.canEdit()) this.form.enable();
    else this.form.disable();
  }

  protected range(index: number): string {
    const { tiers } = this.read();
    return Number.isFinite(tiers[index]?.fromMinutes) ? tierRange(tiers, index) : '';
  }

  protected addTier(): void {
    const last = this.tiers.at(-1)?.controls.fromMinutes.value ?? 0;
    this.tiers.push(this.tierForm({ fromMinutes: last + 15, method: 'Fixed', value: 0 }));
    this.form.markAsDirty();
  }

  protected removeTier(index: number): void {
    this.tiers.removeAt(index);
    this.form.markAsDirty();
  }

  protected error(control: AbstractControl): string {
    return (
      (control.getError('server') as string | null) ?? pickerMessage(control.errors, 'Date', 'date')
    );
  }

  protected save(): void {
    if (this.saving() || !this.canEdit() || this.scope() === null) return;
    const policy = this.read();
    this.clearErrors();
    const errors = policyErrors(policy);
    if (Object.keys(errors).length > 0) {
      this.showErrors(errors, 'Please fix the highlighted fields.');
      return;
    }
    this.confirmTurningOn(policy)
      .pipe(filter(Boolean))
      .subscribe(() => this.send(policy));
  }

  private confirmTurningOn(policy: Omit<FinePolicy, 'id'>): Observable<boolean> {
    if (policy.mode !== 'On' || this.own()?.mode === 'On') return of(true);
    return this.confirm.confirm({
      title: 'Turn attendance fines on?',
      message: `Late days from ${policy.effectiveFrom} can be fined. Each fine still needs approval before payroll deducts it.`,
      confirmText: 'Turn on',
    });
  }

  private send(policy: Omit<FinePolicy, 'id'>): void {
    const own = this.own();
    this.saving.set(true);
    (own ? this.api.update(own.id, policy) : this.api.create(policy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.fresh.set(false);
        this.form.markAsPristine();
        this.toast.success('Fine policy saved.');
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

  /** The form as a policy. Blank numbers become NaN, which the rules reject. */
  private read(): Omit<FinePolicy, 'id'> {
    const v = this.values();
    const number = (value: number | null) => value ?? NaN;
    return {
      companyId: !this.scope() ? null : this.scope(),
      mode: v.mode,
      effectiveFrom: v.effectiveFrom,
      freeOccurrences: number(v.freeOccurrences),
      capPercent: v.capPercent,
      tiers: v.tiers.map((t) => ({
        fromMinutes: number(t.fromMinutes),
        method: t.method,
        value: t.method === 'ProRata' ? 0 : number(t.value),
      })),
    };
  }

  private tierForm(tier: FinePolicyTier): TierForm {
    return this.fb.group({
      fromMinutes: this.fb.control<number | null>(tier.fromMinutes),
      method: this.fb.nonNullable.control(tier.method),
      value: this.fb.control<number | null>(tier.value),
    });
  }

  private clearErrors(): void {
    this.formError.set('');
    const controls = [
      ...Object.values(this.form.controls).filter((c) => c !== this.tiers),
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
