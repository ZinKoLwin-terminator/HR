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
import { ErrorStateMatcher } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { catchError, forkJoin, map, of, startWith } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import {
  ComponentType,
  SalaryComponent,
  SalaryStructure,
} from '../../../core/models/payroll.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import {
  PayItemDataService,
  SalaryStructureDataService,
} from '../../../core/services/data/payroll-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { UpperCaseInputDirective } from '../../../shared/forms/upper-case-input.directive';
import { normalizeCode } from '../../../shared/utilities/code.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { compareComponents } from '../salary-components/salary-component-utils';
import { addedPayItemComponents, chipText, employeesText } from './salary-structure-utils';
import { StructurePayPreviewComponent } from './structure-pay-preview.component';

export interface SalaryStructureFormData {
  /** The structure to edit, or null to add one. */
  structure: SalaryStructure | null;
  /** Every structure, for the duplicate code check. */
  structures: SalaryStructure[];
  /** Every component, active and inactive. */
  components: SalaryComponent[];
  /** Employees on the structure today (edit only): saving changes their pay. */
  employeeCount: number;
  basic: number;
  currency: string;
}

interface ComponentGroup {
  type: ComponentType;
  title: string;
  rows: SalaryComponent[];
}

/** Rejects a code another structure already has (case-insensitive). */
function uniqueCode(taken: ReadonlySet<string>): ValidatorFn {
  return (control) =>
    taken.has(
      String(control.value ?? '')
        .trim()
        .toUpperCase(),
    )
      ? { rule: 'Another structure already uses this code.' }
      : null;
}

/** At least one earning among the chosen components (the API's rule too). */
function needsEarning(earningIds: ReadonlySet<number>): ValidatorFn {
  return (control) => {
    const ids = (control.value as number[] | null) ?? [];
    if (!ids.length) return { rule: 'Choose at least one component.' };
    return ids.some((id) => earningIds.has(id)) ? null : { rule: 'Include at least one earning.' };
  };
}

function withoutId(structure: SalaryStructure): Omit<SalaryStructure, 'id'> {
  const copy: Partial<SalaryStructure> = { ...structure };
  delete copy.id;
  delete copy.modifiedAt;
  return copy as Omit<SalaryStructure, 'id'>;
}

/** Add or edit a salary structure: grouped component checkboxes with a live pay preview. */
@Component({
  selector: 'app-salary-structure-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    FieldErrorComponent,
    UpperCaseInputDirective,
    StructurePayPreviewComponent,
  ],
  template: `
    @let v = values();
    <header class="head">
      <span class="tile" aria-hidden="true">{{ v.code.trim() || 'NEW' }}</span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit salary structure' : 'Add salary structure' }}</h2>
        <p>
          @if (data.structure; as s) {
            {{ s.name }} · {{ employees(data.employeeCount) }}
          } @else {
            Pick the earnings and deductions this package includes
          }
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="body">
        <div class="main">
          @if (formError()) {
            <div class="banner" role="alert">
              <mat-icon aria-hidden="true">error</mat-icon>
              <span>{{ formError() }}</span>
            </div>
          }

          <div class="row">
            <div class="field">
              <label class="label" for="ss-code">
                Code <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="ss-code"
                  formControlName="code"
                  appUpperCase
                  maxlength="20"
                  autocomplete="off"
                  placeholder="e.g. SALES"
                  [errorStateMatcher]="afterSave"
                  [attr.cdkFocusInitial]="isEdit ? null : ''"
                />
                <mat-hint>{{ isEdit ? 'Can’t be changed' : 'Short, e.g. SALES' }}</mat-hint>
                <mat-error
                  ><app-field-error [control]="form.controls.code" label="Code"
                /></mat-error>
              </mat-form-field>
            </div>
            <div class="field">
              <label class="label" for="ss-name">
                Structure name <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="ss-name"
                  formControlName="name"
                  maxlength="60"
                  autocomplete="off"
                  placeholder="e.g. Sales structure"
                  [errorStateMatcher]="afterSave"
                  [attr.cdkFocusInitial]="isEdit ? '' : null"
                />
                <mat-error
                  ><app-field-error [control]="form.controls.name" label="Structure name"
                /></mat-error>
              </mat-form-field>
            </div>
          </div>

          <fieldset class="picker" aria-describedby="ss-components-hint">
            <legend class="picker__legend">
              <span class="label">Components <span class="req" aria-hidden="true">*</span></span>
              <span class="picker__hint" id="ss-components-hint">
                {{ v.componentIds.length }} selected · needs at least one earning
              </span>
            </legend>
            @if (componentsError(); as message) {
              <p class="picker__error" role="alert">{{ message }}</p>
            }
            @for (g of groups; track g.type) {
              @let earning = g.type === 'Earning';
              <div class="group" [class.group--minus]="!earning">
                <div class="group__head">
                  <span class="group__tile" aria-hidden="true">
                    <mat-icon>{{ earning ? 'add' : 'remove' }}</mat-icon>
                  </span>
                  <span class="group__title">{{ g.title }}</span>
                  <span class="group__count">{{ chosenIn(g) }} of {{ g.rows.length }}</span>
                </div>
                @for (c of g.rows; track c.id) {
                  @let on = isChosen(c.id);
                  @let off = c.status !== 'Active' && !on;
                  <label class="pick" [class.pick--on]="on" [class.pick--off]="off">
                    <input
                      type="checkbox"
                      [checked]="on"
                      [disabled]="off || saving()"
                      (change)="toggle(c.id)"
                    />
                    <span class="pick__text">
                      <span class="pick__name">{{ c.name }}</span>
                      <span class="pick__code">
                        {{ c.code }}
                        @if (payItemCount(c.id); as n) {
                          · used in {{ n }} pay item{{ n === 1 ? '' : 's' }}
                        }
                        @if (c.status !== 'Active') {
                          · inactive{{
                            on ? ', skipped in payroll' : ', turn it on in Salary components'
                          }}
                        }
                      </span>
                    </span>
                    <span [class]="'chip chip--' + c.calculation">{{ chip(c) }}</span>
                  </label>
                  @if (on && payItemCount(c.id)) {
                    <p class="pick__warn" role="note">
                      <mat-icon aria-hidden="true">warning</mat-icon>
                      A pay item component: in a structure its own value ({{ chip(c) }}) is paid
                      every month to everyone on it, on top of the pay items.
                    </p>
                  }
                }
              </div>
            } @empty {
              <p class="picker__none">No salary components yet. Add them in Salary components.</p>
            }
          </fieldset>

          <div class="field">
            <label class="label" for="ss-description">
              Who gets it <span class="optional">(optional)</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <textarea
                matInput
                id="ss-description"
                formControlName="description"
                rows="2"
                maxlength="250"
                placeholder="e.g. Grades G1–G5, all branches"
                [errorStateMatcher]="afterSave"
              ></textarea>
              <mat-error
                ><app-field-error [control]="form.controls.description" label="Who gets it"
              /></mat-error>
            </mat-form-field>
          </div>

          <div class="switch">
            <div class="switch__text">
              <span class="switch__title" id="ss-active">Active</span>
              <span class="switch__hint">Can be given to employees</span>
            </div>
            <mat-slide-toggle formControlName="active" aria-labelledby="ss-active" />
          </div>
        </div>

        <aside class="side">
          <app-structure-pay-preview
            [components]="chosen()"
            [currency]="data.currency"
            [(basic)]="basic"
          />
          @if (isEdit && data.employeeCount) {
            <p class="impact">
              <mat-icon aria-hidden="true">groups</mat-icon>
              <span
                >Saving updates pay for {{ employees(data.employeeCount) }} from the next payroll
                run. Past payslips don’t change.</span
              >
            </p>
          }
        </aside>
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
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create structure' }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    :host {
      display: block;
      --plus: light-dark(#0f766e, #5eead4);
      --minus: light-dark(#c62828, #fca5a5);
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
      min-width: 52px;
      max-width: 120px;
      height: 52px;
      padding: 0 6px;
      box-sizing: border-box;
      overflow: hidden;
      border-radius: 12px;
      background: var(--app-sidebar-bg-solid, var(--app-color-primary));
      color: #fff;
      font-size: 11px;
      font-weight: 800;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      margin: 2px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 18px;
      font-weight: 800;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: grid;
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      gap: 20px;
      align-items: start;
      padding: 18px 22px !important;
      max-height: 72vh;
      overflow-x: hidden;
    }
    .main {
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 0;
    }
    .side {
      position: sticky;
      top: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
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
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
      gap: 12px;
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
    .optional {
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .req {
      color: var(--mat-sys-error);
    }
    .picker {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .picker__legend {
      display: flex;
      width: 100%;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding: 0;
    }
    .picker__hint {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .picker__error {
      margin: 0 0 8px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--mat-sys-error);
    }
    .picker__none {
      margin: 0;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .group {
      --tone: var(--plus);
      overflow: hidden;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 12px;
    }
    .group + .group {
      margin-top: 10px;
    }
    .group--minus {
      --tone: var(--minus);
    }
    .group__head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 9px 12px;
      background: color-mix(in srgb, var(--tone) 8%, var(--mat-sys-surface));
    }
    .group__tile {
      display: grid;
      place-items: center;
      width: 20px;
      height: 20px;
      border-radius: 6px;
      background: var(--tone);
      color: light-dark(#fff, #111);
    }
    .group__tile mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .group__title {
      flex: 1;
      font-size: 13.5px;
      font-weight: 800;
      color: var(--tone);
    }
    .group__count {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pick {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 9px 12px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      cursor: pointer;
    }
    .pick:hover:not(.pick--off) {
      background: var(--mat-sys-surface-container-low);
    }
    .pick--on {
      background: color-mix(in srgb, var(--app-color-primary) 4%, var(--mat-sys-surface));
    }
    .pick--off {
      cursor: not-allowed;
      opacity: 0.6;
    }
    .pick:has(input:focus-visible) {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .pick input {
      flex: none;
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--app-color-primary);
      cursor: inherit;
    }
    .pick__text {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    .pick__name {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .pick__warn {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 2px 0 6px 28px;
      font-size: 12px;
      color: var(--mat-sys-error);
    }
    .pick__warn mat-icon {
      width: 16px;
      height: 16px;
      font-size: 16px;
    }
    .pick__code {
      font-size: 10.5px;
      font-family: var(--app-font-mono, ui-monospace, monospace);
      color: var(--mat-sys-on-surface-variant);
    }
    .chip {
      flex: none;
      padding: 3px 8px;
      border-radius: 6px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
    }
    .chip--PercentOfBasic {
      background: light-dark(#d5f5ef, #0b3b35);
      color: light-dark(#0f766e, #5eead4);
    }
    .chip--PercentOfGross {
      background: light-dark(#e0e7ff, #1e1b4b);
      color: light-dark(#3730a3, #c7d2fe);
    }
    .switch {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .switch__text {
      display: flex;
      flex-direction: column;
    }
    .switch__title {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .switch__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .impact {
      display: flex;
      gap: 8px;
      margin: 0;
      padding: 12px 14px;
      border: 1px solid color-mix(in srgb, var(--app-color-primary) 20%, transparent);
      border-radius: 12px;
      background: color-mix(in srgb, var(--app-color-primary) 6%, var(--mat-sys-surface));
      font-size: 13px;
      color: var(--app-color-primary);
    }
    .impact mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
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
    @media (max-width: 759.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
      .side {
        position: static;
      }
    }
    @media (max-width: 599.98px) {
      .row {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class SalaryStructureFormDialogComponent {
  protected readonly data = inject<SalaryStructureFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<SalaryStructureFormDialogComponent, SalaryStructure>>(MatDialogRef);
  private readonly api = inject(SalaryStructureDataService);
  private readonly payItems = inject(PayItemDataService);
  private readonly confirm = inject(ConfirmDialogService);

  protected readonly isEdit = this.data.structure !== null;
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  protected readonly basic = signal(this.data.basic);

  /** Errors show once Save has been pressed, not while the user is still filling the form in. */
  protected readonly afterSave: ErrorStateMatcher = {
    isErrorState: (control, form) => !!(control?.invalid && form?.submitted),
  };
  private readonly submitted = signal(false);

  private readonly byId = new Map(this.data.components.map((c) => [c.id, c]));

  protected readonly groups: ComponentGroup[] = (() => {
    const sorted = [...this.data.components].sort(compareComponents);
    return [
      {
        type: 'Earning' as const,
        title: 'Earnings',
        rows: sorted.filter((c) => c.type === 'Earning'),
      },
      {
        type: 'Deduction' as const,
        title: 'Deductions',
        rows: sorted.filter((c) => c.type === 'Deduction'),
      },
    ].filter((g) => g.rows.length);
  })();

  protected readonly form = new FormGroup({
    code: new FormControl(
      { value: this.data.structure?.code ?? '', disabled: this.isEdit },
      {
        nonNullable: true,
        validators: [
          Validators.required,
          HrmsValidators.notBlank,
          Validators.maxLength(20),
          HrmsValidators.code,
          uniqueCode(
            new Set(
              this.data.structures
                .filter((s) => s.id !== this.data.structure?.id)
                .map((s) => s.code.trim().toUpperCase()),
            ),
          ),
        ],
      },
    ),
    name: new FormControl(this.data.structure?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(60)],
    }),
    componentIds: new FormControl<number[]>(
      // Ids of components that no longer exist are dropped (the API would reject them).
      (this.data.structure?.componentIds ?? []).filter((id) => this.byId.has(id)),
      {
        nonNullable: true,
        validators: [
          needsEarning(
            new Set(this.data.components.filter((c) => c.type === 'Earning').map((c) => c.id)),
          ),
        ],
      },
    ),
    description: new FormControl(this.data.structure?.description ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(250)],
    }),
    active: new FormControl((this.data.structure?.status ?? 'Active') === 'Active', {
      nonNullable: true,
    }),
  });

  /** Current values (raw: includes the locked code), updated on every change. */
  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly chosen = computed(() =>
    this.values()
      .componentIds.map((id) => this.byId.get(id))
      .filter((c): c is SalaryComponent => !!c),
  );

  /**
   * Pay item count by component id (empty until loaded, or when pay items cannot be read). A component
   * with pay items is paid only as pay items; in a structure its own value is paid to everyone too.
   */
  protected readonly payItemCounts = toSignal(
    forkJoin(
      this.data.components.map((c) =>
        this.payItems.query({ pageIndex: 0, pageSize: 1, filters: { componentId: c.id } }).pipe(
          map((page) => [c.id, page.total] as const),
          catchError(() => of([c.id, 0] as const)),
        ),
      ),
    ).pipe(map((entries) => new Map<number, number>(entries))),
    { initialValue: new Map<number, number>() },
  );

  protected payItemCount(id: number): number {
    return this.payItemCounts().get(id) ?? 0;
  }

  /** The server's message about the components, until they are changed. */
  private readonly componentsServerError = signal('');

  protected readonly componentsError = computed(() => {
    const ids = this.values().componentIds;
    if (!this.submitted()) return '';
    const rule = this.form.controls.componentIds.validator?.(new FormControl(ids));
    return String(rule?.['rule'] ?? '') || this.componentsServerError();
  });

  constructor() {
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) {
        this.formError.set('');
      }
    });
  }

  protected employees(count: number): string {
    return employeesText(count);
  }

  protected chip(component: SalaryComponent): string {
    return chipText(component);
  }

  protected isChosen(id: number): boolean {
    return this.values().componentIds.includes(id);
  }

  protected chosenIn(group: ComponentGroup): number {
    const ids = this.values().componentIds;
    return group.rows.filter((c) => ids.includes(c.id)).length;
  }

  /** Adds or removes a component; the structure keeps its existing order and new ones go last. */
  protected toggle(id: number): void {
    const control = this.form.controls.componentIds;
    const ids = control.value;
    this.componentsServerError.set('');
    if (ids.includes(id)) {
      control.setValue(ids.filter((x) => x !== id));
    } else {
      const next = [...ids, id];
      const original = this.data.structure?.componentIds ?? [];
      const kept = next.filter((x) => original.includes(x));
      const added = next
        .filter((x) => !original.includes(x))
        .map((x) => this.byId.get(x)!)
        .sort(compareComponents)
        .map((c) => c.id);
      control.setValue([...kept, ...added]);
    }
    control.markAsDirty();
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.submitted.set(true);
    this.form.markAllAsTouched();
    this.form.updateValueAndValidity();
    if (this.form.invalid) {
      return;
    }
    const added = addedPayItemComponents(
      this.chosen(),
      this.data.structure?.componentIds ?? [],
      this.payItemCounts(),
    );
    if (added.length) {
      this.confirm
        .confirm({
          title: 'Add pay item components?',
          message:
            `${added.map((c) => `${c.name} (${c.code})`).join(', ')} ` +
            `${added.length === 1 ? 'is' : 'are'} paid as pay items, with the amount of each item. ` +
            'In a structure, the component’s own value is also paid every month to everyone on it ' +
            '(for example MMK 1 on every payslip). Pay items are paid without the structure.',
          confirmText: 'Add anyway',
          cancelText: 'Go back',
          destructive: true,
        })
        .subscribe((ok) => {
          if (ok) this.save();
        });
      return;
    }
    this.save();
  }

  private save(): void {
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const values = {
      code: normalizeCode(v.code),
      name: v.name.trim(),
      description: v.description.trim(),
      componentIds: v.componentIds,
      status: v.active ? ('Active' as const) : ('Inactive' as const),
    };
    const existing = this.data.structure;
    // Editing keeps any other fields of the structure (e.g. the row version the API issued).
    const request = existing
      ? this.api.update(existing.id, { ...withoutId(existing), ...values })
      : this.api.create(values);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            if (key === 'componentIds') {
              this.componentsServerError.set(message);
              continue;
            }
            const control = this.form.get(key === 'status' ? 'active' : key);
            control?.setErrors({ server: message });
            control?.markAsTouched();
          }
        } else {
          this.formError.set('The salary structure could not be saved. Please try again.');
        }
      },
    });
  }
}
