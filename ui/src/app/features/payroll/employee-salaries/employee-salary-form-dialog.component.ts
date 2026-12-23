import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import {
  SalaryAssignment,
  SalaryPreview,
  SalaryStructure,
} from '../../../core/models/payroll.models';
import { SalaryAssignmentDataService } from '../../../core/services/data/payroll-data.services';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { addMonths, startOfMonth } from '../../../shared/utilities/date.util';
import {
  SALARY_REASONS,
  SalaryReason,
  amount,
  bandPosition,
  composeRemarks,
  dayMonth,
  noteMaxLength,
  parseRemarks,
  percentText,
  relativeDate,
} from './employee-salary-utils';

/** An employee as the salary screens show them. */
export interface SalaryPerson {
  id: number;
  name: string;
  code: string;
  position: string;
  photoUrl: string | null;
  /** Grade and band from Job grades; empty / null when they could not be read. */
  gradeCode: string;
  bandMin: number | null;
  bandMax: number | null;
}

/** `assign` adds a first (or any) row, `revise` adds a later row, `edit` fixes one row. */
export type SalaryFormMode = 'assign' | 'revise' | 'edit';

export interface SalaryFormData {
  mode: SalaryFormMode;
  /** Edit: the row. Revise: the row the revision starts from (its structure and basic). */
  assignment: SalaryAssignment | null;
  /** The employee, when already chosen (revise, edit, or Assign from the banner). */
  employeeId: number | null;
  /** Employees that can be picked (assign) and the names of everyone else. */
  people: ReadonlyMap<number, SalaryPerson>;
  pickable: SalaryPerson[];
  structures: SalaryStructure[];
  currency: string;
  today: string;
}

interface PreviewState {
  loading: boolean;
  preview: SalaryPreview | null;
  error: string;
}

const IDLE: PreviewState = { loading: false, preview: null, error: '' };

/**
 * Assign, revise or fix a salary row. A live preview from the server shows the band, the change
 * against the salary before it and a sample month of pay, with the rules a save would break.
 */
@Component({
  selector: 'app-employee-salary-form-dialog',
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
    AvatarComponent,
    FieldErrorComponent,
  ],
  template: `
    @let person = selected();
    @let p = state().preview;
    @let b = band();
    <header class="head">
      @if (person) {
        <app-avatar [name]="person.name" [photoUrl]="person.photoUrl" [size]="48" />
      } @else {
        <span class="tile" aria-hidden="true"><mat-icon>add</mat-icon></span>
      }
      <div class="head__text">
        <h2 mat-dialog-title>{{ title }}</h2>
        <p>
          @switch (data.mode) {
            @case ('edit') {
              Fixes this row only. To give a raise, use Revise salary instead.
            }
            @case ('revise') {
              {{ person?.name }} · {{ person?.code }}
            }
            @default {
              Set a basic salary and structure for an employee
            }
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

          @if (canPick) {
            <div class="field">
              <label class="label" id="es-employee-label" for="es-employee">
                Employee <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  id="es-employee"
                  formControlName="employeeId"
                  placeholder="Choose an employee"
                  aria-labelledby="es-employee-label"
                  [errorStateMatcher]="afterSave"
                >
                  @for (e of data.pickable; track e.id) {
                    <mat-option [value]="e.id">{{ e.name }} · {{ e.code }}</mat-option>
                  }
                </mat-select>
                <mat-error><app-field-error [control]="form.controls.employeeId" /></mat-error>
              </mat-form-field>
              <span class="hint">Only active employees are listed</span>
            </div>
          }
          @if (person) {
            <div class="person">
              <app-avatar [name]="person.name" [photoUrl]="person.photoUrl" [size]="38" />
              <div class="person__text">
                <strong>{{ person.name }}</strong>
                <span>{{ person.code }}{{ person.position ? ' · ' + person.position : '' }}</span>
              </div>
              @if (b) {
                <div class="person__band">
                  <strong>{{ b.code }} grade</strong>
                  <span>{{ amount(b.min) }}–{{ amount(b.max) }}</span>
                </div>
              }
            </div>
          }

          <fieldset class="structures">
            <legend class="label">
              Salary structure <span class="req" aria-hidden="true">*</span>
            </legend>
            <div class="structures__list" role="radiogroup" aria-label="Salary structure">
              @for (s of structureChoices; track s.id) {
                <label class="st" [class.is-on]="values().structureId === s.id">
                  <input
                    type="radio"
                    class="st__radio"
                    name="structureId"
                    [value]="s.id"
                    formControlName="structureId"
                  />
                  <span class="st__text">
                    <strong>{{ s.name }}</strong>
                    <span>{{ s.status === 'Active' ? s.description || s.code : 'Inactive' }}</span>
                  </span>
                </label>
              }
            </div>
            @if (issue('structureId'); as msg) {
              <p class="error" role="alert">{{ msg }}</p>
            }
          </fieldset>

          <div class="row">
            <div class="field">
              <label class="label" for="es-basic">
                Monthly basic salary <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <span matTextPrefix class="prefix">{{ data.currency }}&nbsp;</span>
                <input
                  matInput
                  id="es-basic"
                  type="number"
                  inputmode="decimal"
                  min="1"
                  formControlName="basicSalary"
                  [errorStateMatcher]="afterSave"
                />
                <mat-error><app-field-error [control]="form.controls.basicSalary" /></mat-error>
              </mat-form-field>
              @if (b) {
                <div class="band" aria-hidden="true">
                  <span class="band__track">
                    <span
                      class="band__dot"
                      [class.is-out]="!!bandProblem()"
                      [style.left.%]="b.position"
                    ></span>
                  </span>
                  <span class="band__ends"
                    ><span>{{ amount(b.min) }}</span
                    ><span>{{ amount(b.max) }}</span></span
                  >
                </div>
                @if (bandProblem(); as msg) {
                  <p class="error" role="alert">{{ msg }}</p>
                } @else {
                  <span class="hint">Must stay inside the {{ b.code }} band</span>
                }
              } @else {
                <span class="hint">{{
                  person ? 'Inside the job-grade band' : 'Choose an employee to see the band'
                }}</span>
              }
            </div>
            <div class="field">
              <label class="label" for="es-date">
                Effective from <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="es-date"
                  formControlName="effectiveFrom"
                  placeholder="dd/mm/yyyy"
                  autocomplete="off"
                  [matDatepicker]="esDatePicker"
                  [errorStateMatcher]="afterSave"
                />
                <mat-datepicker-toggle matIconSuffix [for]="esDatePicker" />
                <mat-datepicker #esDatePicker />
                <mat-error><app-field-error [control]="form.controls.effectiveFrom" /></mat-error>
              </mat-form-field>
              @if (issue('effectiveFrom'); as msg) {
                <p class="error" role="alert">{{ msg }}</p>
              } @else if (values().effectiveFrom) {
                <span class="hint">{{ dateHint() }}</span>
              }
            </div>
          </div>

          <div class="field">
            <span class="label" id="es-reason"
              >Reason <span class="optional">(optional)</span></span
            >
            <div class="reasons" role="radiogroup" aria-labelledby="es-reason">
              @for (r of reasons; track r) {
                <button
                  type="button"
                  role="radio"
                  class="reason"
                  [class.is-on]="reason() === r"
                  [attr.aria-checked]="reason() === r"
                  (click)="pickReason(r)"
                >
                  {{ r }}
                </button>
              }
            </div>
            <mat-form-field subscriptSizing="dynamic" class="note">
              <input
                matInput
                formControlName="note"
                aria-label="Remarks"
                placeholder="Remarks shown in salary history"
                [maxlength]="noteMax()"
              />
              <mat-error><app-field-error [control]="form.controls.note" /></mat-error>
            </mat-form-field>
          </div>
        </div>

        <aside class="side" aria-live="polite">
          <section class="card change">
            <h3 class="card__title">Change</h3>
            <div class="change__row">
              <div class="change__col">
                <span class="change__label"
                  >Before{{ p?.previous ? ' · ' + day(p!.previous!.effectiveFrom) : '' }}</span
                >
                <strong>{{ p?.previous ? amount(p!.previous!.basicSalary) : 'None' }}</strong>
              </div>
              <mat-icon class="change__arrow" aria-hidden="true">chevron_right</mat-icon>
              <div class="change__col">
                <span class="change__label">New</span>
                <strong>{{ basic() > 0 ? amount(basic()) : '—' }}</strong>
              </div>
              <span class="spacer"></span>
              @if (p && !p.previous) {
                <span class="badge">First salary</span>
              } @else if (
                p?.changePercent !== null && p?.changePercent !== undefined && basic() > 0
              ) {
                <span
                  class="badge"
                  [class.badge--up]="p!.changePercent! > 0"
                  [class.badge--down]="p!.changePercent! < 0"
                  >{{ percent(p!.changePercent!) }}</span
                >
              } @else {
                <span class="badge">—</span>
              }
            </div>
            @if (p?.previousEndsOn) {
              <p class="change__note">
                {{ amount(p!.previous!.basicSalary) }} applies until {{ day(p!.previousEndsOn!) }}.
              </p>
              @if (startsMidMonth()) {
                <p class="change__note">
                  Payroll splits that month by days: the old salary to
                  {{ day(p!.previousEndsOn!) }}, the new one from the next day.
                </p>
              }
            }
            @if (p?.nextEffectiveFrom) {
              <p class="change__note">
                A later row takes over on {{ day(p!.nextEffectiveFrom!) }}.
              </p>
            }
          </section>

          <section class="card pay">
            <h3 class="card__title">
              Monthly pay preview
              @if (state().loading) {
                <mat-spinner diameter="14" aria-label="Updating preview" />
              }
            </h3>
            @if (state().error) {
              <p class="pay__empty">{{ state().error }}</p>
            } @else if (!p || basic() <= 0) {
              <p class="pay__empty">
                {{ person ? 'Enter a basic salary to see pay.' : 'Choose an employee to see pay.' }}
              </p>
            } @else {
              <dl class="pay__lines">
                <div>
                  <dt>Basic salary</dt>
                  <dd>{{ amount(p.basic) }}</dd>
                </div>
                <div>
                  <dt>+ Earnings</dt>
                  <dd class="plus">+ {{ amount(p.gross - p.basic) }}</dd>
                </div>
                <div>
                  <dt>Gross pay</dt>
                  <dd>{{ amount(p.gross) }}</dd>
                </div>
                <div>
                  <dt>– Deductions</dt>
                  <dd class="minus">– {{ amount(p.totalDeductions) }}</dd>
                </div>
              </dl>
              <div class="pay__net">
                <span>Net pay</span>
                <strong>{{ data.currency }} {{ amount(p.net) }}</strong>
              </div>
              <p class="pay__foot">Sample month at this salary. Not real tax or statutory pay.</p>
            }
          </section>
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
          <span>{{
            saving() ? 'Saving…' : data.mode === 'edit' ? 'Save changes' : 'Save salary'
          }}</span>
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    :host {
      display: block;
      --plus: var(--apex-active);
      --minus: light-dark(#c62828, #fca5a5);
      --navy: var(--app-sidebar-bg-solid, var(--app-color-primary));
    }
    .spacer {
      flex: 1;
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
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--navy);
      color: #fff;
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
      max-height: 74vh;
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
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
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
      padding: 0;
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
    .hint {
      margin-top: 4px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      margin: 4px 0 0;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--mat-sys-error);
    }
    .prefix {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface-variant);
    }
    .person {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .person__text,
    .person__band {
      display: flex;
      flex-direction: column;
      min-width: 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .person__text {
      flex: 1;
    }
    .person__text strong {
      font-size: 14.5px;
      color: var(--mat-sys-on-surface);
    }
    .person__band {
      align-items: flex-end;
      text-align: right;
    }
    .person__band strong {
      color: var(--app-color-primary);
    }
    .structures {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .structures__list {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 8px;
    }
    .st {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 11px 12px;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-md);
      background: var(--app-card-bg);
      cursor: pointer;
    }
    .st.is-on {
      border-color: var(--navy);
      box-shadow: 0 0 0 1px var(--navy);
      background: color-mix(in srgb, var(--navy) 5%, var(--app-card-bg));
    }
    .st__radio {
      flex: none;
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--navy);
    }
    .st__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .st__text strong {
      font-size: 13.5px;
      color: var(--mat-sys-on-surface);
    }
    .st__text span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .band {
      margin-top: 8px;
    }
    .band__track {
      position: relative;
      display: block;
      height: 6px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
    }
    .band__dot {
      position: absolute;
      top: 50%;
      width: 12px;
      height: 12px;
      border: 2px solid var(--app-card-bg);
      border-radius: 50%;
      background: var(--plus);
      box-shadow: 0 0 0 1px var(--plus);
      transform: translate(-50%, -50%);
    }
    .band__dot.is-out {
      background: var(--minus);
      box-shadow: 0 0 0 1px var(--minus);
    }
    .band__ends {
      display: flex;
      justify-content: space-between;
      margin-top: 4px;
      font-size: 11.5px;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .reasons {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }
    .reason {
      height: 32px;
      padding: 0 12px;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: 999px;
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .reason.is-on {
      border-color: var(--navy);
      background: var(--navy);
      color: #fff;
    }
    .reason:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .card {
      overflow: hidden;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .card__title {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      padding: 14px 16px 6px;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .change__row {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 4px 16px 14px;
    }
    .change__col {
      display: flex;
      flex-direction: column;
    }
    .change__col strong {
      font-size: 17px;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .change__label {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .change__arrow {
      color: var(--mat-sys-on-surface-variant);
    }
    .change__note {
      margin: -6px 16px 12px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .badge {
      padding: 3px 10px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
      font-size: 12px;
      font-weight: 800;
    }
    .badge--up {
      background: color-mix(in srgb, var(--plus) 14%, transparent);
      color: var(--plus);
    }
    .badge--down {
      background: color-mix(in srgb, var(--minus) 14%, transparent);
      color: var(--minus);
    }
    .pay {
      background: var(--app-card-bg);
    }
    .pay__empty {
      margin: 0;
      padding: 8px 16px 18px;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pay__lines {
      margin: 0;
      padding: 0 16px 8px;
    }
    .pay__lines div {
      display: flex;
      justify-content: space-between;
      padding: 6px 0;
      font-size: 13px;
    }
    .pay__lines dt {
      color: var(--mat-sys-on-surface-variant);
    }
    .pay__lines dd {
      margin: 0;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .plus {
      color: var(--plus);
    }
    .minus {
      color: var(--minus);
    }
    .pay__net {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      background: color-mix(in srgb, var(--plus) 8%, var(--app-card-bg));
      font-size: 13.5px;
      font-weight: 700;
    }
    .pay__net strong {
      font-size: 20px;
      font-variant-numeric: tabular-nums;
      color: var(--plus);
    }
    .pay__foot {
      margin: 0;
      padding: 8px 16px 12px;
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot mat-spinner {
      display: inline-block;
      margin-right: 6px;
    }
    @media (max-width: 760px) {
      .body,
      .row {
        grid-template-columns: minmax(0, 1fr);
      }
      .side {
        position: static;
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class EmployeeSalaryFormDialogComponent {
  protected readonly data = inject<SalaryFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<EmployeeSalaryFormDialogComponent, SalaryAssignment>>(MatDialogRef);
  private readonly api = inject(SalaryAssignmentDataService);

  protected readonly reasons = SALARY_REASONS;
  protected readonly canPick = this.data.mode === 'assign' && this.data.employeeId === null;
  protected readonly title =
    this.data.mode === 'edit'
      ? 'Edit salary row'
      : this.data.mode === 'revise'
        ? 'Revise salary'
        : 'Assign salary';

  protected readonly saving = signal(false);
  protected readonly formError = signal('');

  /** Errors show once Save has been pressed, not while the user is still filling the form in. */
  protected readonly afterSave: ErrorStateMatcher = {
    isErrorState: (control, form) => !!(control?.invalid && form?.submitted),
  };

  /** Active structures, plus the row's own structure when it has been made inactive since. */
  protected readonly structureChoices: SalaryStructure[] = this.data.structures.filter(
    (s) => s.status === 'Active' || s.id === this.data.assignment?.structureId,
  );

  private readonly initial = this.initialValues();
  protected readonly reason = signal<SalaryReason | null>(this.initial.reason);

  protected readonly form = new FormGroup({
    employeeId: new FormControl<number | null>(this.data.employeeId, {
      validators: [Validators.required],
    }),
    structureId: new FormControl<number | null>(this.initial.structureId, {
      validators: [Validators.required],
    }),
    basicSalary: new FormControl<number | null>(this.initial.basic, {
      validators: [Validators.required, Validators.min(1), Validators.max(1_000_000_000)],
    }),
    effectiveFrom: new FormControl(this.initial.date, {
      nonNullable: true,
      validators: [Validators.required],
    }),
    note: new FormControl(this.initial.note, {
      nonNullable: true,
      validators: [Validators.maxLength(noteMaxLength(this.initial.reason))],
    }),
  });

  protected readonly values = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  protected readonly basic = computed(() => Number(this.values().basicSalary) || 0);

  protected readonly selected = computed(() => {
    const id = this.values().employeeId;
    return id === null ? null : (this.data.people.get(id) ?? null);
  });

  protected readonly noteMax = computed(() => noteMaxLength(this.reason()));

  /** The server's preview of the form values, refreshed shortly after each change. */
  protected readonly state = toSignal(
    toObservable(
      computed(() => {
        const v = this.values();
        return v.employeeId && v.structureId && v.effectiveFrom
          ? {
              employeeId: v.employeeId,
              structureId: v.structureId,
              basicSalary: Math.max(0, Number(v.basicSalary) || 0),
              effectiveFrom: v.effectiveFrom,
              assignmentId: this.data.mode === 'edit' ? (this.data.assignment?.id ?? null) : null,
            }
          : null;
      }),
    ).pipe(
      debounceTime(250),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      switchMap((request) =>
        !request
          ? of(IDLE)
          : this.api.preview(request).pipe(
              map((preview): PreviewState => ({ loading: false, preview, error: '' })),
              startWith<PreviewState>({ ...this.lastState(), loading: true }),
              catchError((error: unknown) =>
                of<PreviewState>({
                  loading: false,
                  preview: null,
                  error: isAppError(error) ? error.message : 'The preview is not available.',
                }),
              ),
            ),
      ),
    ),
    { initialValue: IDLE },
  );

  /** The band from the preview, or from Job grades until the preview arrives. */
  protected readonly band = computed(() => {
    const p = this.state().preview;
    const basic = this.basic();
    if (p && p.employeeId === this.values().employeeId && p.gradeCode !== '—') {
      return {
        code: p.gradeCode,
        min: p.bandMin,
        max: p.bandMax,
        position: bandPosition(basic, p.bandMin, p.bandMax),
      };
    }
    const person = this.selected();
    if (person && person.bandMin !== null && person.bandMax !== null) {
      return {
        code: person.gradeCode,
        min: person.bandMin,
        max: person.bandMax,
        position: bandPosition(basic, person.bandMin, person.bandMax),
      };
    }
    return null;
  });

  /** Below / above the band, worked out at once (the server repeats it on save). */
  protected readonly bandProblem = computed(() => {
    const b = this.band();
    const basic = this.basic();
    if (!b || basic <= 0) return '';
    const range = `${amount(b.min)}–${amount(b.max)}`;
    if (basic < b.min) return `Below the ${b.code} band (${range})`;
    if (basic > b.max) return `Above the ${b.code} band (${range})`;
    return '';
  });

  protected readonly dateHint = computed(() => {
    const date = this.values().effectiveFrom;
    const rel = relativeDate(date, this.data.today);
    if (rel === 'today') return 'Starts today';
    return date > this.data.today ? `Scheduled · starts ${rel}` : `Started ${rel}`;
  });

  /** The new salary does not start on the 1st: payroll pays each salary for its own days. */
  protected readonly startsMidMonth = computed(
    () => !!this.values().effectiveFrom && !this.values().effectiveFrom.endsWith('-01'),
  );

  constructor() {
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  protected amount(value: number): string {
    return amount(value);
  }

  protected percent(value: number): string {
    return percentText(value);
  }

  protected day(iso: string): string {
    return dayMonth(iso);
  }

  /** The preview's message for a field, while the value is unchanged since it was checked. */
  protected issue(field: string): string {
    const p = this.state().preview;
    return p?.issues.find((i) => i.field === field)?.message ?? '';
  }

  protected pickReason(reason: SalaryReason): void {
    this.reason.set(this.reason() === reason ? null : reason);
    const note = this.form.controls.note;
    note.setValidators([Validators.maxLength(noteMaxLength(this.reason()))]);
    note.updateValueAndValidity();
  }

  protected submit(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const values = {
      employeeId: v.employeeId!,
      structureId: v.structureId!,
      basicSalary: Number(v.basicSalary),
      effectiveFrom: v.effectiveFrom,
      remarks: composeRemarks(this.reason(), v.note),
    };
    this.saving.set(true);
    this.formError.set('');
    const row = this.data.assignment;
    const request =
      this.data.mode === 'edit' && row
        ? this.api.update(row.id, {
            structureId: values.structureId,
            basicSalary: values.basicSalary,
            effectiveFrom: values.effectiveFrom,
            remarks: values.remarks,
          })
        : this.api.create(values);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (!isAppError(error)) {
          this.formError.set('The salary could not be saved. Please try again.');
          return;
        }
        this.formError.set(error.message);
        for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
          const control = this.form.get(key === 'remarks' ? 'note' : key);
          control?.setErrors({ server: message });
          control?.markAsTouched();
        }
      },
    });
  }

  private lastState(): PreviewState {
    // Keeps the previous figures on screen while the next preview loads.
    return this.state?.() ?? IDLE;
  }

  private initialValues(): {
    structureId: number | null;
    basic: number | null;
    date: string;
    reason: SalaryReason | null;
    note: string;
  } {
    const row = this.data.assignment;
    const firstActive = this.data.structures.find((s) => s.status === 'Active')?.id ?? null;
    if (this.data.mode === 'edit' && row) {
      const parsed = parseRemarks(row.remarks);
      return {
        structureId: row.structureId,
        basic: row.basicSalary,
        date: row.effectiveFrom,
        reason: parsed.reason,
        note: parsed.note,
      };
    }
    if (this.data.mode === 'revise' && row) {
      const active = this.data.structures.some(
        (s) => s.id === row.structureId && s.status === 'Active',
      );
      return {
        structureId: active ? row.structureId : firstActive,
        basic: null,
        // Revisions usually start with a pay month.
        date: startOfMonth(addMonths(this.data.today, 1)),
        reason: 'Annual revision',
        note: '',
      };
    }
    return {
      structureId: firstActive,
      basic: null,
      date: this.data.today,
      reason: 'Starting salary',
      note: '',
    };
  }
}
