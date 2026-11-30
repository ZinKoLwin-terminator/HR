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
  LATE_FINE_METHODS,
  LATE_FINE_MODES,
  LateFineMethod,
  LateFineMode,
  LateFinePolicy,
  LateFineTier,
} from '../../../core/models/late-fine.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { LateFineDataService } from '../../../core/services/data/late-fine-data.services';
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
} from '../../../core/utilities/late-fine';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';

type TierForm = FormGroup<{
  fromMinutes: FormControl<number | null>;
  method: FormControl<LateFineMethod>;
  value: FormControl<number | null>;
}>;

const MODE_HINTS: Record<LateFineMode, string> = {
  Off: 'Nothing is worked out.',
  Preview: 'Shown in the payroll review. Nothing is deducted.',
  On: 'Deducted from pay when payroll is processed.',
};

/** Late-fine rules: one for every company, and one for each company that differs. */
@Component({
  selector: 'app-late-fines-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    PageHeaderComponent,
    EmptyStateComponent,
  ],
  template: `
    <app-page-header
      title="Late fines"
      description="How much each late day costs and whether payroll deducts it. Sample rules: get legal advice before deducting from wages."
    />

    @if (data.error()) {
      <app-empty-state icon="error" title="Late fines could not be loaded" [message]="loadError()">
        <button mat-flat-button type="button" (click)="data.reload()">Try again</button>
      </app-empty-state>
    } @else if (data.hasValue()) {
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
            <mat-label>Payroll</mat-label>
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
            <mat-label>Monthly limit (% of basic)</mat-label>
            <input
              matInput
              type="number"
              min="0"
              max="50"
              step="0.5"
              formControlName="capPercent"
            />
            <mat-hint>At most 50. The rest is dropped</mat-hint>
            <mat-error>{{ error(form.controls.capPercent) }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Approval number</mat-label>
            <input matInput formControlName="approvalReference" maxlength="60" />
            <mat-hint>Labour department permission</mat-hint>
            <mat-error>{{ error(form.controls.approvalReference) }}</mat-error>
          </mat-form-field>
          <mat-form-field>
            <mat-label>Approval date</mat-label>
            <input matInput type="date" formControlName="approvalDate" />
            <mat-error>{{ error(form.controls.approvalDate) }}</mat-error>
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
      <mat-progress-bar mode="indeterminate" aria-label="Loading late fines" />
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
export class LateFinesPageComponent implements HasUnsavedChanges {
  private readonly api = inject(LateFineDataService);
  private readonly companiesApi = inject(CompanyDataService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly fb = inject(FormBuilder);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  protected readonly modes = LATE_FINE_MODES;
  protected readonly methods = LATE_FINE_METHODS;
  protected readonly methodLabels = FINE_METHOD_LABELS;
  protected readonly canEdit = computed(() => this.permissions.can('late-fines:Edit'));
  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly data = rxResource({
    stream: () =>
      forkJoin({ policies: this.api.getPolicies(), companies: this.companiesApi.getAll() }),
  });
  protected readonly companies = computed(() => safeValue(this.data)?.companies ?? []);
  private readonly policies = computed(() => safeValue(this.data)?.policies ?? []);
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
    mode: this.fb.nonNullable.control<LateFineMode>('Off'),
    effectiveFrom: this.fb.nonNullable.control(''),
    freeOccurrences: this.fb.control<number | null>(0),
    capPercent: this.fb.control<number | null>(null),
    approvalReference: this.fb.nonNullable.control(''),
    approvalDate: this.fb.control<string | null>(null),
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
      approvalReference: this.own() ? source.approvalReference : '',
      approvalDate: this.own() ? source.approvalDate : null,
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
    const errors = policyErrors(policy, todayIso());
    if (Object.keys(errors).length > 0) {
      this.showErrors(errors, 'Please fix the highlighted fields.');
      return;
    }
    this.confirmTurningOn(policy)
      .pipe(filter(Boolean))
      .subscribe(() => this.send(policy));
  }

  private confirmTurningOn(policy: Omit<LateFinePolicy, 'id'>): Observable<boolean> {
    if (policy.mode !== 'On' || this.own()?.mode === 'On') return of(true);
    return this.confirm.confirm({
      title: 'Turn late fines on?',
      message: `Fines from ${policy.effectiveFrom} will be deducted from pay the next time payroll is processed.`,
      confirmText: 'Turn on',
    });
  }

  private send(policy: Omit<LateFinePolicy, 'id'>): void {
    const own = this.own();
    this.saving.set(true);
    (own ? this.api.updatePolicy(own.id, policy) : this.api.createPolicy(policy)).subscribe({
      next: () => {
        this.saving.set(false);
        this.form.markAsPristine();
        this.toast.success('Late-fine rule saved (simulation).');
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
        this.api.deletePolicy(own.id).subscribe({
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
  private read(): Omit<LateFinePolicy, 'id'> {
    const v = this.values();
    const number = (value: number | null) => value ?? NaN;
    return {
      companyId: this.scope() === 0 ? null : this.scope(),
      mode: v.mode,
      effectiveFrom: v.effectiveFrom,
      freeOccurrences: number(v.freeOccurrences),
      capPercent: v.capPercent,
      approvalReference: v.approvalReference,
      approvalDate: v.approvalDate || null,
      tiers: v.tiers.map((t) => ({
        fromMinutes: number(t.fromMinutes),
        method: t.method,
        value: t.method === 'ProRata' ? 0 : number(t.value),
      })),
    };
  }

  private tierForm(tier: LateFineTier): TierForm {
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
