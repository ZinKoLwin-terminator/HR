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
import { initialPolicyScope, dayLabel, policyRuleRows } from '../../../core/utilities/policy-scope';
import { todayIso } from '../../../shared/utilities/date.util';
import { PolicyRulesComponent } from '../../../shared/components/policy-rules/policy-rules.component';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { safeValue } from '../../../shared/utilities/resource-value';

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
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    PageHeaderComponent,
    PolicyRulesComponent,
    EmptyStateComponent,
  ],
  template: `
    <app-page-header
      title="Attendance policy"
      description="How much each late day costs. Fines are made in Staff fines and deducted only after approval. Sample rules, not legal advice."
    />

    @if (data.error()) {
      <app-empty-state icon="error" title="The policy could not be loaded" [message]="loadError()">
        <button mat-flat-button type="button" (click)="data.reload()">Try again</button>
      </app-empty-state>
    } @else if (data.hasValue()) {
      <app-policy-rules
        [rows]="rules()"
        [selected]="scope()"
        [locked]="form.dirty"
        (pick)="scope.set($event)"
      />
      <form [formGroup]="form" (ngSubmit)="save()" novalidate class="form">
        <div class="grid">
          <mat-form-field>
            <mat-label>Applies to</mat-label>
            <mat-select
              [value]="scope()"
              [disabled]="form.dirty"
              (selectionChange)="scope.set($event.value)"
            >
              <mat-option [value]="0">All companies</mat-option>
              @for (c of companies(); track c.id) {
                <mat-option [value]="c.id">
                  {{ c.name }}{{ hasOwn(c.id) ? ' (own rule)' : '' }}
                </mat-option>
              }
            </mat-select>
            <mat-hint>{{ form.dirty ? 'Save or reset to change this' : scopeHint() }}</mat-hint>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Mode</mat-label>
            <mat-select formControlName="mode">
              @for (m of modes; track m) {
                <mat-option [value]="m">{{ m }}</mat-option>
              }
            </mat-select>
            <mat-hint>{{ modeHint() }}</mat-hint>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Effective from</mat-label>
            <input matInput type="date" formControlName="effectiveFrom" />
            <mat-hint>Earlier days are never fined</mat-hint>
            <mat-error>{{ error(form.controls.effectiveFrom) }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Free late days a month</mat-label>
            <input matInput type="number" min="0" max="31" formControlName="freeOccurrences" />
            <mat-error>{{ error(form.controls.freeOccurrences) }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Staff fine limit a month (% of basic)</mat-label>
            <input
              matInput
              type="number"
              min="0"
              max="50"
              step="0.5"
              formControlName="capPercent"
            />
            <mat-hint>For staff fines only (late fines do not count), at most 50</mat-hint>
            <mat-error>{{ error(form.controls.capPercent) }}</mat-error>
          </mat-form-field>
        </div>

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
                  <input matInput type="number" min="1" max="1440" formControlName="fromMinutes" />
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

        <section class="panel" aria-labelledby="try-heading" [formGroup]="sample">
          <h2 id="try-heading">Try it</h2>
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
          <button mat-stroked-button type="button" [disabled]="form.pristine" (click)="load()">
            Reset
          </button>
          <button
            mat-flat-button
            type="submit"
            [disabled]="saving() || !canEdit() || (form.pristine && !!own())"
          >
            Save rule
          </button>
        </div>
      </form>
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the policy" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .form {
      display: flex;
      flex-direction: column;
      gap: 16px;
      max-width: 960px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
      gap: 8px 16px;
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
      grid-template-columns: 160px minmax(0, 1fr) minmax(0, 1fr) 48px;
      gap: 12px;
      margin-bottom: 8px;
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

  /** A company id, or 0 for every company. */
  protected readonly scope = signal(0);
  protected readonly own = computed(
    () => this.policies().find((p) => (p.companyId ?? 0) === this.scope()) ?? null,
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

  /** False until the first load has picked the scope to open on. */
  private scopeChosen = false;

  constructor() {
    // A saved or reloaded rule fills the form; so does another scope.
    effect(() => {
      if (!this.data.hasValue()) return;
      if (!this.scopeChosen) {
        // Open on the company's own rule when there is no rule for every company.
        this.scopeChosen = true;
        this.scope.set(untracked(() => initialPolicyScope(this.policies(), this.companies())));
      }
      this.own();
      this.scope();
      untracked(() => this.load());
    });
  }

  protected get tiers(): FormArray<TierForm> {
    return this.form.controls.tiers;
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  protected hasOwn(companyId: number): boolean {
    return this.policies().some((p) => p.companyId === companyId);
  }

  protected load(): void {
    const source = this.own() ?? this.shared();
    if (!source) return;
    this.formError.set('');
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
    return (control.getError('server') as string | null) ?? '';
  }

  protected save(): void {
    if (this.saving() || !this.canEdit()) return;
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
        this.form.markAsPristine();
        this.toast.success('Attendance policy saved.');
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
      companyId: this.scope() === 0 ? null : this.scope(),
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
