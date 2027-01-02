import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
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
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { map, startWith } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { Gender } from '../../../core/models/employee.models';
import { LeaveType } from '../../../core/models/leave.models';
import { LeaveTypeDataService } from '../../../core/services/data/leave-data.services';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { UpperCaseInputDirective } from '../../../shared/forms/upper-case-input.directive';
import { normalizeCode } from '../../../shared/utilities/code.util';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import {
  ELIGIBILITY_OPTIONS,
  LEAVE_COLORS,
  contrastText,
  eligibilityLabel,
  longestRequestText,
} from './leave-type-utils';

export interface LeaveTypeFormData {
  /** The leave type to edit, or null to add one. */
  type: LeaveType | null;
}

/** Sets (message) or clears (null) the `rule` error of a control, keeping its other errors. */
function setRule(control: AbstractControl | null, message: string | null): void {
  if (!control) return;
  const errors = { ...(control.errors ?? {}) };
  if (message) {
    errors['rule'] = message;
  } else {
    delete errors['rule'];
  }
  control.setErrors(Object.keys(errors).length ? errors : null, { emitEvent: false });
}

/**
 * Cross-field rules: one request cannot be longer than the year's days, and carried-forward days
 * cannot exceed them either. The carry-forward amount only counts while carry forward is on.
 */
type CutoffMode = 'none' | 'start' | 'before' | 'after';

const CUTOFF_MODES: readonly { value: CutoffMode; label: string }[] = [
  { value: 'none', label: 'Any time (no limit)' },
  { value: 'start', label: 'Until the shift starts' },
  { value: 'before', label: 'Until some hours before the shift' },
  { value: 'after', label: 'Until some hours after the shift starts' },
];

function cutoffMode(minutes: number | null | undefined): CutoffMode {
  if (minutes === null || minutes === undefined) return 'none';
  return minutes === 0 ? 'start' : minutes < 0 ? 'before' : 'after';
}

/** Fields whose control has another name than the API field. */
const SERVER_KEYS: Readonly<Record<string, string>> = {
  status: 'active',
  applyCutoffMinutes: 'cutoffMode',
};

const needsHours = (mode: CutoffMode): boolean => mode === 'before' || mode === 'after';

/** The setting as the API keeps it: minutes from the shift start, null without a limit. */
function cutoffMinutes(mode: CutoffMode, hours: number | null): number | null {
  if (mode === 'none') return null;
  const minutes = needsHours(mode) ? Math.round(Number(hours) * 60) : 0;
  return mode === 'before' ? -minutes : minutes;
}

const entitlementRules: ValidatorFn = (group) => {
  const days = Number(group.get('defaultDaysPerYear')?.value);
  const longest = group.get('maxConsecutiveDays');
  const carryOn = !!group.get('carryForward')?.value;
  const carry = group.get('maxCarryForwardDays');
  const known = Number.isFinite(days) && days > 0;

  const tooLong = known && Number(longest?.value) > days;
  setRule(longest, tooLong ? 'Can’t be more than the days per year.' : null);

  let carryProblem = false;
  if (!carryOn) {
    carry?.setErrors(null, { emitEvent: false });
  } else {
    const value = carry?.value as number | null | '';
    const blank = value === null || value === '';
    const n = Number(value);
    const message = blank
      ? null
      : n < 1
        ? 'Must be at least 1 day.'
        : known && n > days
          ? 'Can’t be more than the days per year.'
          : null;
    setRule(carry, message);
    carryProblem = !!message || blank;
    if (blank) carry?.setErrors({ ...(carry.errors ?? {}), required: true }, { emitEvent: false });
  }
  return tooLong || carryProblem ? { entitlement: true } : null;
};

function withoutId(type: LeaveType): Omit<LeaveType, 'id'> {
  const copy: Partial<LeaveType> = { ...type };
  delete copy.id;
  return copy as Omit<LeaveType, 'id'>;
}

/** Add or edit a leave type: basics, entitlement, rules, eligibility and colour, with a preview. */
@Component({
  selector: 'app-leave-type-form-dialog',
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
    UpperCaseInputDirective,
  ],
  template: `
    <header class="head">
      <span class="tile" [style.background]="color()" [style.color]="tileText()" aria-hidden="true">
        {{ tileLabel() }}
      </span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit leave type' : 'Add leave type' }}</h2>
        <p>
          @if (isEdit) {
            {{ data.type?.code }} · {{ data.type?.name }}
          } @else {
            A new kind of leave employees can apply for
          }
        </p>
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

        <!-- Basics -->
        <section class="section" aria-labelledby="lt-basics">
          <h3 class="section__title" id="lt-basics">Basics</h3>
          <div class="row row--name">
            <div class="field">
              <label class="label" for="lt-code">
                Code <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="lt-code"
                  formControlName="code"
                  appUpperCase
                  maxlength="6"
                  autocomplete="off"
                  placeholder="e.g. AL"
                  [attr.cdkFocusInitial]="isEdit ? null : ''"
                />
                <mat-hint>{{
                  isEdit ? "Can't be changed" : 'Short code shown on calendars'
                }}</mat-hint>
                <mat-error
                  ><app-field-error [control]="form.controls.code" label="Code"
                /></mat-error>
              </mat-form-field>
            </div>
            <div class="field">
              <label class="label" for="lt-name">
                Leave type name <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="lt-name"
                  formControlName="name"
                  maxlength="60"
                  autocomplete="off"
                  placeholder="e.g. Annual leave"
                  [attr.cdkFocusInitial]="isEdit ? '' : null"
                />
                <mat-error
                  ><app-field-error [control]="form.controls.name" label="Leave type name"
                /></mat-error>
              </mat-form-field>
            </div>
          </div>
          <div class="field">
            <label class="label" for="lt-description">
              Description <span class="optional">(optional)</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <textarea
                matInput
                id="lt-description"
                formControlName="description"
                rows="2"
                maxlength="250"
                placeholder="Shown to employees when they apply"
              ></textarea>
              <mat-error
                ><app-field-error [control]="form.controls.description" label="Description"
              /></mat-error>
            </mat-form-field>
          </div>
        </section>

        <!-- Entitlement -->
        <section class="section" aria-labelledby="lt-entitlement">
          <h3 class="section__title" id="lt-entitlement">Entitlement</h3>
          <div class="row">
            <div class="field">
              <label class="label" for="lt-days">
                Days per year <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="lt-days"
                  type="number"
                  min="0"
                  max="365"
                  formControlName="defaultDaysPerYear"
                />
                <span matTextSuffix class="unit">days</span>
                <mat-hint>Leave policies can change this per job grade</mat-hint>
                <mat-error
                  ><app-field-error
                    [control]="form.controls.defaultDaysPerYear"
                    label="Days per year"
                /></mat-error>
              </mat-form-field>
            </div>
            <div class="field">
              <label class="label" for="lt-longest">
                Longest single request <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="lt-longest"
                  type="number"
                  min="1"
                  max="365"
                  formControlName="maxConsecutiveDays"
                />
                <span matTextSuffix class="unit">days</span>
                <mat-hint>Longest single application</mat-hint>
                <mat-error
                  ><app-field-error
                    [control]="form.controls.maxConsecutiveDays"
                    label="Longest single request"
                /></mat-error>
              </mat-form-field>
            </div>
          </div>
        </section>

        <!-- Rules -->
        <section class="section" aria-labelledby="lt-rules">
          <h3 class="section__title" id="lt-rules">Rules</h3>
          <div class="cards">
            <div class="card">
              <div class="card__text">
                <span class="card__title" id="lt-paid">Paid leave</span>
                <span class="card__hint">Salary continues during this leave</span>
              </div>
              <mat-slide-toggle formControlName="isPaid" aria-labelledby="lt-paid" />
            </div>
            @if (values().isPaid) {
              <div class="card">
                <div class="card__text">
                  <span class="card__title" id="lt-sandwich">Sandwich rule</span>
                  <span class="card__hint"
                    >Days around a holiday or weekend can become unpaid, when the rule is on in
                    Sandwich Leave</span
                  >
                </div>
                <mat-slide-toggle formControlName="sandwichRule" aria-labelledby="lt-sandwich" />
              </div>
            }
            <div class="card">
              <div class="card__text">
                <span class="card__title" id="lt-doc">Supporting document</span>
                <span class="card__hint">e.g. medical certificate when applying</span>
              </div>
              <mat-slide-toggle formControlName="requiresDocument" aria-labelledby="lt-doc" />
            </div>
            <div class="card">
              <div class="card__text">
                <span class="card__title" id="lt-carry">Carry forward unused days</span>
                <span class="card__hint">Move unused days into next year</span>
              </div>
              <mat-slide-toggle formControlName="carryForward" aria-labelledby="lt-carry" />
            </div>
            <div class="field">
              <span class="label" id="lt-cutoff">Employees can apply</span>
              <mat-form-field subscriptSizing="dynamic">
                <mat-select formControlName="cutoffMode" aria-labelledby="lt-cutoff">
                  @for (o of cutoffModes; track o.value) {
                    <mat-option [value]="o.value">{{ o.label }}</mat-option>
                  }
                </mat-select>
                <mat-hint>After that, and for past days, only HR can apply for them</mat-hint>
                <mat-error
                  ><app-field-error
                    [control]="form.controls.cutoffMode"
                    label="Employees can apply"
                /></mat-error>
              </mat-form-field>
            </div>
            @if (cutoffNeedsHours()) {
              <div class="field">
                <label class="label" for="lt-cutoff-hours">
                  Hours {{ values().cutoffMode === 'before' ? 'before' : 'after' }} the shift starts
                  <span class="req" aria-hidden="true">*</span>
                </label>
                <mat-form-field subscriptSizing="dynamic">
                  <input
                    matInput
                    id="lt-cutoff-hours"
                    type="number"
                    min="0.25"
                    max="168"
                    step="0.25"
                    formControlName="cutoffHours"
                  />
                  <span matTextSuffix class="unit">hours</span>
                  <mat-hint>0.5 is 30 minutes; at most 168 (7 days)</mat-hint>
                  <mat-error
                    ><app-field-error
                      [control]="form.controls.cutoffHours"
                      label="Hours from the shift start"
                  /></mat-error>
                </mat-form-field>
              </div>
            }
            @if (values().carryForward) {
              <div class="field">
                <label class="label" for="lt-carry-days">
                  Carry forward up to <span class="req" aria-hidden="true">*</span>
                </label>
                <mat-form-field subscriptSizing="dynamic">
                  <input
                    matInput
                    id="lt-carry-days"
                    type="number"
                    min="1"
                    max="365"
                    formControlName="maxCarryForwardDays"
                  />
                  <span matTextSuffix class="unit">days</span>
                  <mat-hint>At most the days per year</mat-hint>
                  <mat-error
                    ><app-field-error
                      [control]="form.controls.maxCarryForwardDays"
                      label="Carry forward up to"
                  /></mat-error>
                </mat-form-field>
              </div>
            }
          </div>
        </section>

        <!-- Who can take it -->
        <section class="section" aria-labelledby="lt-who">
          <h3 class="section__title" id="lt-who">Who can take it</h3>
          <div class="segments" role="radiogroup" aria-labelledby="lt-who">
            @for (o of eligibility; track o.label) {
              @let on = values().eligibleGender === o.value;
              <button
                type="button"
                role="radio"
                class="segment"
                [class.segment--on]="on"
                [attr.aria-checked]="on"
                (click)="setEligibility(o.value)"
              >
                {{ o.label }}
              </button>
            }
          </div>
        </section>

        <!-- Display -->
        <section class="section" aria-labelledby="lt-display">
          <h3 class="section__title" id="lt-display">Display</h3>
          <div class="row row--bottom">
            <div class="field">
              <span class="label" id="lt-colour-label">Calendar colour</span>
              <div class="swatches" role="radiogroup" aria-labelledby="lt-colour-label">
                @for (c of colors(); track c) {
                  <button
                    type="button"
                    role="radio"
                    class="swatch"
                    [class.swatch--on]="color() === c"
                    [style.background]="c"
                    [style.color]="textFor(c)"
                    [attr.aria-checked]="color() === c"
                    [attr.aria-label]="c"
                    (click)="setColor(c)"
                  >
                    @if (color() === c) {
                      <mat-icon aria-hidden="true">check</mat-icon>
                    }
                  </button>
                }
              </div>
            </div>
            <div class="card">
              <div class="card__text">
                <span class="card__title" id="lt-active">Active</span>
                <span class="card__hint">Employees can apply for it</span>
              </div>
              <mat-slide-toggle formControlName="active" aria-labelledby="lt-active" />
            </div>
          </div>
        </section>

        <!-- Live preview -->
        <section class="section" aria-labelledby="lt-preview">
          <h3 class="section__title" id="lt-preview">Employees will see</h3>
          <div class="preview" aria-live="polite">
            <span
              class="preview__tile"
              [style.background]="color()"
              [style.color]="tileText()"
              aria-hidden="true"
              >{{ tileLabel() }}</span
            >
            <div class="preview__text">
              <span class="preview__name">{{ preview().name }}</span>
              <span class="preview__line">{{ preview().entitlement }}</span>
              <span class="preview__chips">
                <span class="chip" [class.chip--paid]="values().isPaid">{{
                  values().isPaid ? 'Paid' : 'Unpaid'
                }}</span>
                @if (values().requiresDocument) {
                  <span class="chip chip--doc">Document needed</span>
                }
                @if (values().carryForward && preview().carry) {
                  <span class="chip chip--carry">Carry forward {{ preview().carry }}</span>
                }
                <span class="chip">{{ preview().who }}</span>
                @if (!values().active) {
                  <span class="chip">Inactive · hidden</span>
                }
              </span>
            </div>
          </div>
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
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create leave type' }}</span>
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
      line-height: 1.1;
      text-align: center;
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
      align-items: center;
      gap: 8px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font-size: 13px;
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
    .row--name {
      grid-template-columns: minmax(0, 1fr) minmax(0, 2.6fr);
    }
    .row--bottom {
      align-items: end;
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
    .unit {
      padding-left: 4px;
      font-size: 12px;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
      align-items: start;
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
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .card__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .segments {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .segment {
      height: 36px;
      padding: 0 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .segment:hover:not(.segment--on) {
      background: var(--mat-sys-surface-container-low);
    }
    .segment--on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
      font-weight: 700;
    }
    .swatches {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 4px 0;
    }
    .swatch {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      padding: 0;
      border: 0;
      border-radius: 8px;
      cursor: pointer;
    }
    .swatch--on {
      box-shadow:
        0 0 0 2px var(--mat-sys-surface),
        0 0 0 4px var(--mat-sys-outline);
    }
    .swatch mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .segment:focus-visible,
    .swatch:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .preview {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 12px 14px;
      border: 1px dashed var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .preview__tile {
      display: grid;
      place-items: center;
      flex: none;
      width: 36px;
      height: 36px;
      padding: 2px;
      border-radius: 9px;
      box-sizing: border-box;
      font-size: 10px;
      font-weight: 800;
      overflow-wrap: anywhere;
      text-align: center;
    }
    .preview__text {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .preview__name {
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .preview__line {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview__chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }
    .chip {
      padding: 2px 8px;
      border-radius: 6px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 11px;
      font-weight: 600;
    }
    .chip--paid {
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .chip--doc {
      background: light-dark(#fef3c7, #3f2d0a);
      color: light-dark(#92400e, #fcd34d);
    }
    .chip--carry {
      background: light-dark(#dbeafe, #172554);
      color: light-dark(#1d4ed8, #bfdbfe);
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
      .row--name,
      .cards {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class LeaveTypeFormDialogComponent {
  protected readonly data = inject<LeaveTypeFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LeaveTypeFormDialogComponent, LeaveType>>(MatDialogRef);
  private readonly types = inject(LeaveTypeDataService);

  protected readonly isEdit = this.data.type !== null;
  protected readonly eligibility = ELIGIBILITY_OPTIONS;
  protected readonly cutoffModes = CUTOFF_MODES;

  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  protected readonly form = new FormGroup(
    {
      code: new FormControl(
        { value: this.data.type?.code ?? '', disabled: this.isEdit },
        {
          nonNullable: true,
          validators: [
            Validators.required,
            HrmsValidators.notBlank,
            Validators.maxLength(6),
            HrmsValidators.code,
          ],
        },
      ),
      name: new FormControl(this.data.type?.name ?? '', {
        nonNullable: true,
        validators: [Validators.required, HrmsValidators.notBlank, Validators.maxLength(60)],
      }),
      description: new FormControl(this.data.type?.description ?? '', {
        nonNullable: true,
        validators: [Validators.maxLength(250)],
      }),
      defaultDaysPerYear: new FormControl<number | null>(this.data.type?.defaultDaysPerYear ?? 10, {
        validators: [Validators.required, HrmsValidators.numberBetween(0, 365)],
      }),
      maxConsecutiveDays: new FormControl<number | null>(this.data.type?.maxConsecutiveDays ?? 5, {
        validators: [Validators.required, HrmsValidators.numberBetween(1, 365)],
      }),
      isPaid: new FormControl(this.data.type?.isPaid ?? true, { nonNullable: true }),
      sandwichRule: new FormControl(this.data.type?.sandwichRule ?? false, { nonNullable: true }),
      cutoffMode: new FormControl<CutoffMode>(cutoffMode(this.data.type?.applyCutoffMinutes), {
        nonNullable: true,
      }),
      // Two decimals keep every whole minute.
      cutoffHours: new FormControl<number | null>(
        Math.round((Math.abs(this.data.type?.applyCutoffMinutes || 60) / 60) * 100) / 100,
        { validators: [Validators.required, HrmsValidators.numberBetween(0.01, 168)] },
      ),
      requiresDocument: new FormControl(this.data.type?.requiresDocument ?? false, {
        nonNullable: true,
      }),
      carryForward: new FormControl(this.data.type?.carryForward ?? false, {
        nonNullable: true,
      }),
      maxCarryForwardDays: new FormControl<number | null>(
        this.data.type?.carryForward ? this.data.type.maxCarryForwardDays : 5,
      ),
      eligibleGender: new FormControl<Gender | null>(this.data.type?.eligibleGender ?? null),
      color: new FormControl(this.data.type?.color ?? LEAVE_COLORS[0], { nonNullable: true }),
      active: new FormControl((this.data.type?.status ?? 'Active') === 'Active', {
        nonNullable: true,
      }),
    },
    { validators: [entitlementRules] },
  );

  /** Current values (raw: includes the locked code), updated on every change. */
  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly cutoffNeedsHours = computed(() => needsHours(this.values().cutoffMode));

  /** The palette, plus the type's own colour when it is not one of them. */
  protected readonly colors = computed(() => {
    const own = this.data.type?.color;
    return own && !LEAVE_COLORS.includes(own) ? [...LEAVE_COLORS, own] : LEAVE_COLORS;
  });

  protected readonly color = computed(() => this.values().color);
  protected readonly tileText = computed(() => contrastText(this.color()));
  protected readonly tileLabel = computed(() => this.values().code.trim() || 'NEW');

  /** What an employee sees when applying, from the current values. */
  protected readonly preview = computed(() => {
    const v = this.values();
    const days = Number(v.defaultDaysPerYear) || 0;
    const longest = Number(v.maxConsecutiveDays) || 0;
    const carry = Number(v.maxCarryForwardDays) || 0;
    const entitlement = `${days} day${days === 1 ? '' : 's'} a year · ${longestRequestText({
      defaultDaysPerYear: days,
      maxConsecutiveDays: longest,
    } as LeaveType)}`;
    return {
      name: v.name.trim() || 'New leave type',
      entitlement,
      carry: carry > 0 ? `${carry} day${carry === 1 ? '' : 's'}` : '',
      who: eligibilityLabel(v.eligibleGender),
    };
  });

  constructor() {
    // Hidden hours must not block saving.
    const { cutoffMode: mode, cutoffHours: hours } = this.form.controls;
    const toggleHours = () => (needsHours(mode.value) ? hours.enable() : hours.disable());
    toggleHours();
    mode.valueChanges.subscribe(toggleHours);
    // A server message may depend on any field: editing anything lets the user try again.
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) {
        this.formError.set('');
      }
    });
  }

  protected textFor(color: string): string {
    return contrastText(color);
  }

  protected setEligibility(value: Gender | null): void {
    this.form.controls.eligibleGender.setValue(value);
    this.form.controls.eligibleGender.markAsDirty();
  }

  protected setColor(color: string): void {
    this.form.controls.color.setValue(color);
    this.form.controls.color.markAsDirty();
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
    this.saving.set(true);
    this.formError.set('');
    const v = this.form.getRawValue();
    const values = {
      code: normalizeCode(v.code),
      name: v.name.trim(),
      description: v.description.trim(),
      defaultDaysPerYear: Number(v.defaultDaysPerYear),
      maxConsecutiveDays: Number(v.maxConsecutiveDays),
      isPaid: v.isPaid,
      sandwichRule: v.isPaid && v.sandwichRule,
      applyCutoffMinutes: cutoffMinutes(v.cutoffMode, v.cutoffHours),
      requiresDocument: v.requiresDocument,
      carryForward: v.carryForward,
      maxCarryForwardDays: v.carryForward ? Number(v.maxCarryForwardDays) : 0,
      eligibleGender: v.eligibleGender,
      color: v.color,
      status: v.active ? ('Active' as const) : ('Inactive' as const),
    };
    const existing = this.data.type;
    // Editing keeps any other fields of the type (e.g. the row version the API issued).
    const request = existing
      ? this.types.update(existing.id, { ...withoutId(existing), ...values })
      : this.types.create(values);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            const control = this.form.get(SERVER_KEYS[key] ?? key);
            control?.setErrors({ server: message });
            control?.markAsTouched();
          }
        } else {
          this.formError.set('The leave type could not be saved. Please try again.');
        }
      },
    });
  }
}
