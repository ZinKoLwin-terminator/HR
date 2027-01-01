import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { filter, forkJoin, map, startWith } from 'rxjs';
import { HasUnsavedChanges } from '../../../core/guards/unsaved-changes.guard';
import { isAppError } from '../../../core/models/common.models';
import { SandwichLeaveRule } from '../../../core/models/leave.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { SandwichLeaveRuleDataService } from '../../../core/services/data/leave-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  SANDWICH_MAX_EXEMPT_DAYS,
  SANDWICH_MIN_EXEMPT_DAYS,
  sandwichRuleErrors,
} from '../../../core/utilities/sandwich-leave';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { addMonths, startOfMonth, todayIso } from '../../../shared/utilities/date.util';
import { safeValue } from '../../../shared/utilities/resource-value';
import { OrganizationLookupService } from '../../organization/organization-lookups';
import { dayLabel, policyRuleRows } from '../../../core/utilities/policy-scope';
import { PolicyRulesComponent } from '../../../shared/components/policy-rules/policy-rules.component';
import { pickerMessage } from '../../../shared/validators/validation-messages';

/**
 * Sandwich leave rules: one for every company, and one for each company that differs. Leave on both
 * sides of a holiday or weekend makes the two days next to it unpaid (see sandwichUnpaidDays).
 */
@Component({
  selector: 'app-sandwich-leave-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSlideToggleModule,
    PageHeaderComponent,
    PolicyRulesComponent,
    EmptyStateComponent,
  ],
  template: `
    <app-page-header
      title="Sandwich leave"
      description="Leave on both sides of a holiday or weekend: the two days next to it become unpaid. Only leave types with the sandwich rule on are affected."
    />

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
                <mat-label>From date</mat-label>
                <input
                  matInput
                  formControlName="effectiveFrom"
                  placeholder="dd/mm/yyyy"
                  autocomplete="off"
                  [matDatepicker]="fromPicker"
                />
                <mat-datepicker-toggle matIconSuffix [for]="fromPicker" />
                <mat-datepicker #fromPicker />
                <mat-hint>Earlier holidays and weekends do not count</mat-hint>
                <mat-error>{{ error(form.controls.effectiveFrom) }}</mat-error>
              </mat-form-field>
              <mat-form-field subscriptSizing="dynamic">
                <mat-label>Long leave stays paid from</mat-label>
                <input
                  matInput
                  type="number"
                  [min]="minDays"
                  [max]="maxDays"
                  step="1"
                  formControlName="exemptFromDays"
                />
                <span matTextSuffix>working days</span>
                <mat-hint>{{ minDays }} to {{ maxDays }}; empty: no leave is exempt</mat-hint>
                <mat-error>{{ error(form.controls.exemptFromDays) }}</mat-error>
              </mat-form-field>
            </div>
            <div class="switches">
              <mat-slide-toggle formControlName="holidayEnabled">
                Holidays (and a weekend that touches one)
              </mat-slide-toggle>
              <mat-slide-toggle formControlName="weekendEnabled">
                Weekends without a holiday
              </mat-slide-toggle>
            </div>
            <p class="status" aria-live="polite">{{ statusText() }}</p>
          </section>

          <section class="panel" aria-labelledby="formula-heading">
            <h2 id="formula-heading">How it works</h2>
            <p class="formula">
              Leave on Friday and on Monday → both days are unpaid, Saturday and Sunday are not.
            </p>
            <ul class="steps">
              <li>Two separate requests count together. A half day does not count as a side.</li>
              <li>If the employee checked in on one of the days off, the leave stays paid.</li>
              <li>An approver can keep a day paid, with a reason.</li>
              <li>An unpaid day is deducted by payroll and does not use the leave balance.</li>
              <li>Leave that was approved before a change of this rule does not change.</li>
            </ul>
            <p class="notice">
              Sample rule, not legal advice. Check the law on paid leave before turning it on.
            </p>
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
    .switches {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-top: 12px;
    }
    .status {
      margin: 12px 0 0;
      font-weight: 700;
    }
    .notice {
      margin: 12px 0 0;
      color: var(--mat-sys-on-surface-variant);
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
export class SandwichLeavePageComponent implements HasUnsavedChanges {
  private readonly api = inject(SandwichLeaveRuleDataService);
  private readonly lookups = inject(OrganizationLookupService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly permissions = inject(PermissionService);
  private readonly fb = inject(FormBuilder);

  protected readonly minDays = SANDWICH_MIN_EXEMPT_DAYS;
  protected readonly maxDays = SANDWICH_MAX_EXEMPT_DAYS;
  protected readonly canEdit = computed(() => this.permissions.can('leave:Edit'));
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
      status: p.holidayEnabled || p.weekendEnabled ? 'On' : 'Off',
      tone: p.holidayEnabled || p.weekendEnabled ? 'success' : 'neutral',
      from: dayLabel(p.effectiveFrom),
      detail: switchText(p.holidayEnabled, p.weekendEnabled),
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
    holidayEnabled: this.fb.nonNullable.control(false),
    weekendEnabled: this.fb.nonNullable.control(false),
    exemptFromDays: this.fb.control<number | null>(5),
    /** yyyy-MM-dd */
    effectiveFrom: this.fb.nonNullable.control(''),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );
  protected readonly statusText = computed(() => {
    const { holidayEnabled, weekendEnabled } = this.values();
    return holidayEnabled || weekendEnabled
      ? `On: ${switchText(holidayEnabled, weekendEnabled).toLowerCase()}`
      : 'Off: leave around holidays and weekends stays paid';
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
    this.form.reset({
      holidayEnabled: false,
      weekendEnabled: false,
      exemptFromDays: null,
      effectiveFrom: '',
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

  /** The scope's rule, else the shared one to start from, else a new rule, off, from next month. */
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
      // A company starts from the shared rule, but switched off until saved as its own.
      holidayEnabled: this.own()?.holidayEnabled ?? false,
      weekendEnabled: this.own()?.weekendEnabled ?? false,
      exemptFromDays: source ? source.exemptFromDays : 5,
      effectiveFrom: source?.effectiveFrom ?? addMonths(startOfMonth(todayIso()), 1),
    });
    if (this.canEdit()) this.form.enable();
    else this.form.disable();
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
    const errors = sandwichRuleErrors(policy);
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
        this.toast.success('Sandwich leave rule saved.');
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

  /** The form as a rule. */
  private read(): Omit<SandwichLeaveRule, 'id'> {
    const v = this.values();
    return {
      companyId: this.scope() || null,
      holidayEnabled: v.holidayEnabled,
      weekendEnabled: v.weekendEnabled,
      exemptFromDays: v.exemptFromDays,
      effectiveFrom: v.effectiveFrom,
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

/** "Holidays and weekends", "Holidays", "Weekends" or "Off". */
function switchText(holidays: boolean, weekends: boolean): string {
  return holidays && weekends
    ? 'Holidays and weekends'
    : holidays
      ? 'Holidays'
      : weekends
        ? 'Weekends'
        : 'Off';
}
