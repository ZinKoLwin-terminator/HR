import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { filter } from 'rxjs';
import { RecordStatus, isAppError } from '../../../core/models/common.models';
import {
  KpiCategory,
  KpiDirection,
  KpiMeasurementType,
  KpiScoringMethod,
  KpiTemplate,
} from '../../../core/models/kpi.models';
import { DepartmentRef } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { KpiTemplateDataService } from '../../../core/services/data/kpi-data.services';
import { validateKpiRule } from '../../../core/utilities/kpi-calculation';
import {
  DIRECTION_CHOICES,
  FREQUENCY_CHOICES,
  METHOD_CHOICES,
  PERCENT_MEASUREMENT_TYPES,
  TEMPLATE_CODE_MAX,
  TEMPLATE_DESCRIPTION_MAX,
  TEMPLATE_FIELD_ORDER,
  TEMPLATE_NAME_MAX,
  TEMPLATE_UNIT_MAX,
  TemplateFieldKey,
  TemplateFormValues,
  capAdvice,
  fieldsInUse,
  formValuesOf,
  methodChoice,
  requestOf,
  ruleIsComplete,
  ruleOf,
  ruleSentence,
  templateFormErrors,
  unitOf,
  usesDirection,
  weightOf,
} from './kpi-template-view';
import { KpiTryResultComponent } from './kpi-try-result.component';

export interface KpiTemplateFormData {
  /** The template to edit, or null to add one. */
  template: KpiTemplate | null;
  /** Every loaded template except the one edited, for the duplicate-code check. */
  others: Pick<KpiTemplate, 'code'>[];
  categories: KpiCategory[];
  departments: DepartmentRef[];
  /** Whether Delete is offered (edit only, `kpi-setup:Delete`). */
  canDelete: boolean;
}

export type KpiTemplateFormResult =
  { action: 'saved'; template: KpiTemplate } | { action: 'deleted'; name: string };

/** The id of each field's input, for labels and for focusing the first error. */
const FIELD_IDS: Partial<Record<TemplateFieldKey, string>> = {
  name: 'tpl-name',
  code: 'tpl-code',
  description: 'tpl-description',
  categoryId: 'tpl-category',
  departmentId: 'tpl-department',
  unit: 'tpl-unit',
  defaultTarget: 'tpl-target',
  maxRating: 'tpl-max-rating',
  rangeMin: 'tpl-range-min',
  rangeMax: 'tpl-range-max',
  maxAchievementPct: 'tpl-cap',
  defaultWeight: 'tpl-weight',
};

/** Server field names that differ from the form's. */
const SERVER_FIELDS: Record<string, TemplateFieldKey> = { target: 'defaultTarget' };

/** The fields that make up the scoring rule: the preview waits until they are all right. */
const RULE_FIELDS: readonly TemplateFieldKey[] = [
  'scoringMethod',
  'direction',
  'measurementType',
  'defaultTarget',
  'maxRating',
  'rangeMin',
  'rangeMax',
  'maxAchievementPct',
];

type TextKey = Exclude<
  TemplateFieldKey,
  'categoryId' | 'departmentId' | 'scoringMethod' | 'direction' | 'measurementType' | 'frequency'
>;

/**
 * Add or edit a KPI template in three steps: what it measures, how it is scored (the method first,
 * since it decides which other settings apply) and its target and limits. A preview scores any
 * result as a scorecard will. Errors show only after Save. The code is locked once saved.
 */
@Component({
  selector: 'app-kpi-template-form-dialog',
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
    KpiTryResultComponent,
  ],
  template: `
    <header class="head">
      <span class="head__icon" aria-hidden="true"
        ><mat-icon>{{ headIcon() }}</mat-icon></span
      >
      <div class="head__text">
        <h2 mat-dialog-title>
          {{ original ? 'Edit ' + original.name : 'Add KPI template' }}
        </h2>
        <p>
          @if (original) {
            <span class="mono">{{ original.code }}</span> · {{ categoryName(original.categoryId) }}
          } @else {
            A reusable KPI that can be copied onto scorecards
          }
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <form (submit)="$event.preventDefault(); submit()" novalidate>
      <mat-dialog-content class="body">
        <div class="fields">
          @if (formError()) {
            <div class="banner" role="alert">
              <mat-icon aria-hidden="true">error</mat-icon>
              <span>{{ formError() }}</span>
            </div>
          }

          <!-- 1. What it measures -->
          <section class="step" aria-labelledby="step-1">
            <header class="step__head">
              <span class="step__no" aria-hidden="true">1</span>
              <div>
                <h3 id="step-1">What it measures</h3>
                <p>Name, group and who can be given it</p>
              </div>
            </header>

            <div class="grid grid--2">
              <div class="field">
                <label class="label" for="tpl-name"
                  >KPI name <span class="req" aria-hidden="true">*</span></label
                >
                <mat-form-field subscriptSizing="dynamic">
                  <input
                    matInput
                    id="tpl-name"
                    autocomplete="off"
                    placeholder="e.g. Attendance rate"
                    cdkFocusInitial
                    [attr.maxlength]="nameMax"
                    [formControl]="controls.name"
                    [errorStateMatcher]="matcher('name')"
                    (input)="setText('name', $any($event.target).value)"
                  />
                  @if (shown('name'); as message) {
                    <mat-error>{{ message }}</mat-error>
                  } @else {
                    <mat-hint>Shown on scorecards and reviews</mat-hint>
                  }
                </mat-form-field>
              </div>

              <div class="field">
                <label class="label" for="tpl-code"
                  >Code <span class="req" aria-hidden="true">*</span></label
                >
                <mat-form-field subscriptSizing="dynamic" [class.locked]="!!original">
                  <input
                    matInput
                    id="tpl-code"
                    class="mono"
                    autocomplete="off"
                    placeholder="e.g. ATTENDANCE-RATE"
                    [attr.maxlength]="codeMax"
                    [formControl]="controls.code"
                    [errorStateMatcher]="matcher('code')"
                    (input)="onCode($any($event.target).value)"
                  />
                  @if (original) {
                    <mat-icon matSuffix class="lock" aria-hidden="true">lock</mat-icon>
                  }
                  @if (shown('code'); as message) {
                    <mat-error>{{ message }}</mat-error>
                  } @else if (original) {
                    <mat-hint>Can't be changed once saved</mat-hint>
                  } @else {
                    <mat-hint>Capital letters, numbers and dashes</mat-hint>
                  }
                </mat-form-field>
              </div>
            </div>

            <div class="field">
              <label class="label" for="tpl-description"
                >Description <span class="optional">(optional)</span></label
              >
              <mat-form-field subscriptSizing="dynamic">
                <textarea
                  matInput
                  id="tpl-description"
                  rows="2"
                  placeholder="What is measured and how to score it. For a rating, say what each level means."
                  [attr.maxlength]="descriptionMax"
                  [formControl]="controls.description"
                  [errorStateMatcher]="matcher('description')"
                  (input)="setText('description', $any($event.target).value)"
                ></textarea>
                @if (shown('description'); as message) {
                  <mat-error>{{ message }}</mat-error>
                }
                <mat-hint align="end"
                  >{{ values().description.length }} / {{ descriptionMax }}</mat-hint
                >
              </mat-form-field>
            </div>

            <div class="grid grid--2">
              <div class="field">
                <span class="label" id="tpl-category-label"
                  >Category <span class="req" aria-hidden="true">*</span></span
                >
                <mat-form-field subscriptSizing="dynamic">
                  <mat-select
                    id="tpl-category"
                    aria-labelledby="tpl-category-label"
                    placeholder="Choose a category"
                    [formControl]="controls.categoryId"
                    [errorStateMatcher]="matcher('categoryId')"
                    (selectionChange)="patch({ categoryId: $event.value })"
                  >
                    @for (c of categoryOptions(); track c.id) {
                      <mat-option [value]="c.id"
                        >{{ c.name }}{{ c.status === 'Active' ? '' : ' (inactive)' }}</mat-option
                      >
                    }
                  </mat-select>
                  @if (shown('categoryId'); as message) {
                    <mat-error>{{ message }}</mat-error>
                  }
                </mat-form-field>
              </div>

              <div class="field">
                <span class="label" id="tpl-department-label"
                  >Department <span class="optional">(optional)</span></span
                >
                <mat-form-field subscriptSizing="dynamic">
                  <mat-select
                    id="tpl-department"
                    aria-labelledby="tpl-department-label"
                    placeholder="All departments"
                    [formControl]="controls.departmentId"
                    [errorStateMatcher]="matcher('departmentId')"
                    (selectionChange)="patch({ departmentId: $event.value })"
                  >
                    <mat-option [value]="null">All departments</mat-option>
                    @for (d of data.departments; track d.id) {
                      <mat-option [value]="d.id">{{ d.name }}</mat-option>
                    }
                  </mat-select>
                  @if (shown('departmentId'); as message) {
                    <mat-error>{{ message }}</mat-error>
                  } @else {
                    <mat-hint>Leave as All departments to offer it to everyone</mat-hint>
                  }
                </mat-form-field>
              </div>
            </div>
          </section>

          <!-- 2. How it's scored -->
          <section class="step" aria-labelledby="step-2">
            <header class="step__head">
              <span class="step__no" aria-hidden="true">2</span>
              <div>
                <h3 id="step-2">How it's scored</h3>
                <p>Pick the method first: it decides which other settings apply</p>
              </div>
            </header>

            <div class="methods" role="radiogroup" aria-labelledby="step-2">
              @for (m of methods; track m.value) {
                <button
                  type="button"
                  role="radio"
                  class="method"
                  [class.method--on]="values().scoringMethod === m.value"
                  [attr.aria-checked]="values().scoringMethod === m.value"
                  (click)="setMethod(m.value)"
                >
                  <span class="method__icon" aria-hidden="true"
                    ><mat-icon>{{ m.icon }}</mat-icon></span
                  >
                  <span class="method__label">{{ m.label }}</span>
                  <span class="method__hint">{{ m.hint }}</span>
                </button>
              }
            </div>
            @if (shown('scoringMethod'); as message) {
              <p class="field-error" role="alert">{{ message }}</p>
            }

            @if (directionInUse()) {
              <div class="field">
                <span class="label" id="tpl-direction-label"
                  >Which result is better? <span class="req" aria-hidden="true">*</span></span
                >
                <div class="segments" role="radiogroup" aria-labelledby="tpl-direction-label">
                  @for (d of directions; track d.value) {
                    <button
                      type="button"
                      role="radio"
                      class="segment"
                      [class.segment--on]="rule().direction === d.value"
                      [attr.aria-checked]="rule().direction === d.value"
                      (click)="setDirection(d.value)"
                    >
                      <mat-icon aria-hidden="true">{{ d.icon }}</mat-icon
                      >{{ d.label }}
                    </button>
                  }
                </div>
                @if (switchNote()) {
                  <p class="note note--info" role="status">
                    <mat-icon aria-hidden="true">info</mat-icon><span>{{ switchNote() }}</span>
                  </p>
                }
                @if (rule().direction === 'Lower Is Better') {
                  <p class="hint">A smaller result scores higher; a result of 0 scores the cap.</p>
                }
              </div>
            } @else {
              <p class="note" role="note">
                <mat-icon aria-hidden="true">lock</mat-icon>
                <span>{{ directionLockText() }}</span>
              </p>
            }

            <div class="grid grid--2 grid--top">
              <div class="field">
                <span class="label" id="tpl-type-label"
                  >Result is entered as <span class="req" aria-hidden="true">*</span></span
                >
                <div class="segments" role="radiogroup" aria-labelledby="tpl-type-label">
                  @for (t of measurementChoices(); track t) {
                    <button
                      type="button"
                      role="radio"
                      class="segment"
                      [class.segment--on]="rule().measurementType === t"
                      [attr.aria-checked]="rule().measurementType === t"
                      (click)="patch({ measurementType: t })"
                    >
                      {{ t === 'Boolean' ? 'Yes / no' : t }}
                    </button>
                  }
                </div>
              </div>

              @if (rule().measurementType !== 'Boolean') {
                <div class="field">
                  <label class="label" for="tpl-unit"
                    >Unit <span class="optional">(optional)</span></label
                  >
                  @if (unitFixed()) {
                    <mat-form-field subscriptSizing="dynamic" class="locked">
                      <input matInput id="tpl-unit" value="%" readonly />
                      <mat-hint>Always %</mat-hint>
                    </mat-form-field>
                  } @else {
                    <mat-form-field subscriptSizing="dynamic">
                      <input
                        matInput
                        id="tpl-unit"
                        autocomplete="off"
                        placeholder="e.g. tasks, hours, MMK"
                        [attr.maxlength]="unitMax"
                        [formControl]="controls.unit"
                        [errorStateMatcher]="matcher('unit')"
                        (input)="setText('unit', $any($event.target).value)"
                      />
                      @if (shown('unit'); as message) {
                        <mat-error>{{ message }}</mat-error>
                      } @else {
                        <mat-hint>Shown next to results</mat-hint>
                      }
                    </mat-form-field>
                  }
                </div>
              }
            </div>
          </section>

          <!-- 3. Target and limits -->
          <section class="step" aria-labelledby="step-3">
            <header class="step__head">
              <span class="step__no" aria-hidden="true">3</span>
              <div>
                <h3 id="step-3">Target and limits</h3>
                <p>Prefilled when assigned, and can be changed per employee</p>
              </div>
            </header>

            <div class="grid grid--3">
              @if (use().target) {
                <div class="field">
                  <label class="label" for="tpl-target">
                    {{ targetLabel() }}
                    @if (use().targetRequired) {
                      <span class="req" aria-hidden="true">*</span>
                    } @else {
                      <span class="optional">(optional)</span>
                    }
                  </label>
                  <mat-form-field subscriptSizing="dynamic">
                    <input
                      matInput
                      id="tpl-target"
                      inputmode="decimal"
                      autocomplete="off"
                      [formControl]="controls.defaultTarget"
                      [errorStateMatcher]="matcher('defaultTarget')"
                      (input)="setText('defaultTarget', $any($event.target).value)"
                    />
                    @if (unit()) {
                      <span matSuffix class="suffix">{{ unit() }}</span>
                    }
                    @if (shown('defaultTarget'); as message) {
                      <mat-error>{{ message }}</mat-error>
                    } @else {
                      <mat-hint>{{ targetHint() }}</mat-hint>
                    }
                  </mat-form-field>
                </div>
              } @else {
                <div class="field">
                  <span class="label">Target</span>
                  <p class="fixed">Done <span>(a yes / no KPI's target is always done)</span></p>
                </div>
              }

              @if (use().maxRating) {
                <div class="field">
                  <label class="label" for="tpl-max-rating"
                    >Top of the rating scale <span class="req" aria-hidden="true">*</span></label
                  >
                  <mat-form-field subscriptSizing="dynamic">
                    <input
                      matInput
                      id="tpl-max-rating"
                      inputmode="decimal"
                      autocomplete="off"
                      [formControl]="controls.maxRating"
                      [errorStateMatcher]="matcher('maxRating')"
                      (input)="setText('maxRating', $any($event.target).value)"
                    />
                    @if (shown('maxRating'); as message) {
                      <mat-error>{{ message }}</mat-error>
                    } @else {
                      <mat-hint>e.g. 5 for a 1–5 scale</mat-hint>
                    }
                  </mat-form-field>
                </div>
              }

              @if (use().range) {
                <div class="field">
                  <label class="label" for="tpl-range-min"
                    >Range from <span class="req" aria-hidden="true">*</span></label
                  >
                  <mat-form-field subscriptSizing="dynamic">
                    <input
                      matInput
                      id="tpl-range-min"
                      inputmode="decimal"
                      autocomplete="off"
                      [formControl]="controls.rangeMin"
                      [errorStateMatcher]="matcher('rangeMin')"
                      (input)="setText('rangeMin', $any($event.target).value)"
                    />
                    @if (unit()) {
                      <span matSuffix class="suffix">{{ unit() }}</span>
                    }
                    @if (shown('rangeMin'); as message) {
                      <mat-error>{{ message }}</mat-error>
                    } @else {
                      <mat-hint>Above 0</mat-hint>
                    }
                  </mat-form-field>
                </div>
                <div class="field">
                  <label class="label" for="tpl-range-max"
                    >Range to <span class="req" aria-hidden="true">*</span></label
                  >
                  <mat-form-field subscriptSizing="dynamic">
                    <input
                      matInput
                      id="tpl-range-max"
                      inputmode="decimal"
                      autocomplete="off"
                      [formControl]="controls.rangeMax"
                      [errorStateMatcher]="matcher('rangeMax')"
                      (input)="setText('rangeMax', $any($event.target).value)"
                    />
                    @if (unit()) {
                      <span matSuffix class="suffix">{{ unit() }}</span>
                    }
                    @if (shown('rangeMax'); as message) {
                      <mat-error>{{ message }}</mat-error>
                    } @else {
                      <mat-hint>Above the "from" value</mat-hint>
                    }
                  </mat-form-field>
                </div>
              }

              @if (use().cap) {
                <div class="field">
                  <label class="label" for="tpl-cap">
                    Achievement cap
                    @if (use().capRequired) {
                      <span class="req" aria-hidden="true">*</span>
                    } @else {
                      <span class="optional">(optional)</span>
                    }
                  </label>
                  <mat-form-field subscriptSizing="dynamic">
                    <input
                      matInput
                      id="tpl-cap"
                      inputmode="decimal"
                      autocomplete="off"
                      placeholder="—"
                      [formControl]="controls.maxAchievementPct"
                      [errorStateMatcher]="matcher('maxAchievementPct')"
                      (input)="setText('maxAchievementPct', $any($event.target).value)"
                    />
                    <span matSuffix class="suffix">%</span>
                    @if (shown('maxAchievementPct'); as message) {
                      <mat-error>{{ message }}</mat-error>
                    } @else {
                      <mat-hint>{{ capHint() }}</mat-hint>
                    }
                  </mat-form-field>
                </div>
              }

              <div class="field">
                <label class="label" for="tpl-weight"
                  >Default weight <span class="req" aria-hidden="true">*</span></label
                >
                <mat-form-field subscriptSizing="dynamic">
                  <input
                    matInput
                    id="tpl-weight"
                    inputmode="decimal"
                    autocomplete="off"
                    [formControl]="controls.defaultWeight"
                    [errorStateMatcher]="matcher('defaultWeight')"
                    (input)="setText('defaultWeight', $any($event.target).value)"
                  />
                  <span matSuffix class="suffix">%</span>
                  @if (shown('defaultWeight'); as message) {
                    <mat-error>{{ message }}</mat-error>
                  } @else {
                    <mat-hint>Scorecard weights must add up to 100%</mat-hint>
                  }
                </mat-form-field>
              </div>
            </div>

            <div class="field">
              <span class="label" id="tpl-frequency-label"
                >How often it's measured <span class="req" aria-hidden="true">*</span></span
              >
              <div class="segments" role="radiogroup" aria-labelledby="tpl-frequency-label">
                @for (f of frequencies; track f) {
                  <button
                    type="button"
                    role="radio"
                    class="segment"
                    [class.segment--on]="values().frequency === f"
                    [attr.aria-checked]="values().frequency === f"
                    (click)="patch({ frequency: f })"
                  >
                    {{ f }}
                  </button>
                }
              </div>
            </div>

            <div class="switch-row">
              <div class="switch-row__text">
                <span class="switch-row__title" id="tpl-active-label">Active</span>
                <span class="switch-row__hint">Can be assigned to scorecards</span>
              </div>
              <mat-slide-toggle
                aria-labelledby="tpl-active-label"
                [checked]="active()"
                (change)="active.set($event.checked)"
              />
            </div>
          </section>
        </div>

        <aside class="side" aria-label="Preview">
          <app-kpi-try-result
            [rule]="rule()"
            [ready]="ruleReady()"
            [sentence]="sentence()"
            [weight]="weight()"
            [unit]="unit()"
            [measurementType]="rule().measurementType"
          />
          @if (advice()) {
            <p class="note note--warn" role="note">
              <mat-icon aria-hidden="true">warning</mat-icon><span>{{ advice() }}</span>
            </p>
          }
          @if (original) {
            <p class="note note--info" role="note">
              <mat-icon aria-hidden="true">info</mat-icon>
              <span
                >Saving changes the template only. Scorecards it was already copied into keep their
                copy.</span
              >
            </p>
          }
          @if (submitted() && errorList().length > 0) {
            <div class="fix" role="alert">
              <strong>Fix before saving</strong>
              <ul>
                @for (e of errorList(); track e.key) {
                  <li>
                    <button type="button" class="fix__link" (click)="focus(e.key)">
                      {{ e.message }}
                    </button>
                  </li>
                }
              </ul>
            </div>
          }
        </aside>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        @if (original && data.canDelete) {
          <button mat-button type="button" class="delete" [disabled]="saving()" (click)="remove()">
            <mat-icon>delete</mat-icon>Delete
          </button>
        }
        @if (submitted() && errorCount() > 0) {
          <span class="foot__note foot__note--error" aria-live="polite"
            >{{ errorCount() }} field{{ errorCount() === 1 ? ' needs' : 's need' }} your
            attention</span
          >
        } @else if (!original || !data.canDelete) {
          <span class="foot__note">Fields marked * are required</span>
        }
        <span class="spacer"></span>
        <button mat-stroked-button type="button" mat-dialog-close [disabled]="saving()">
          Cancel
        </button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          @if (saving()) {
            <mat-spinner diameter="18" aria-hidden="true" />
          }
          <span>{{ saving() ? 'Saving…' : original ? 'Save changes' : 'Create template' }}</span>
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
    .head__icon {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 10px;
      color: light-dark(#0f766e, #5eead4);
      background: light-dark(#e6f4f1, color-mix(in srgb, #0f766e 30%, transparent));
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      margin: 2px 0 0;
      overflow: hidden;
      font-size: 12.5px;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 18px;
      font-weight: 700;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: grid;
      grid-template-columns: minmax(0, 1.9fr) minmax(0, 1fr);
      gap: 22px;
      padding: 18px 22px !important;
      max-height: 76vh;
    }
    .fields {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .side {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
      align-self: start;
      position: sticky;
      top: 0;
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
    .step {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 6px 0 18px;
    }
    .step + .step {
      padding-top: 18px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .step__head {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }
    .step__head h3 {
      margin: 0;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .step__head p {
      margin: 1px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .step__no {
      display: inline-grid;
      flex: none;
      place-items: center;
      width: 22px;
      height: 22px;
      margin-top: 1px;
      border-radius: 50%;
      font-size: 11.5px;
      font-weight: 700;
      color: var(--mat-sys-on-primary);
      background: var(--app-color-primary);
    }
    .grid {
      display: grid;
      gap: 14px;
    }
    .grid--2 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .grid--3 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .grid--top {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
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
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .req {
      color: var(--mat-sys-error);
    }
    .optional {
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .mono {
      font-family: var(--app-font-mono, ui-monospace, 'SFMono-Regular', Consolas, monospace);
      letter-spacing: 0.02em;
    }
    .locked {
      --mat-form-field-disabled-input-text-color: var(--mat-sys-on-surface);
    }
    .lock {
      margin-right: 10px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .suffix {
      margin-right: 12px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .hint {
      margin: 6px 0 0;
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .field-error {
      margin: -6px 0 0;
      font-size: 12px;
      color: var(--mat-sys-error);
    }
    .fixed {
      margin: 0;
      padding: 12px 14px;
      border-radius: var(--app-radius-md);
      font-weight: 700;
      background: var(--mat-sys-surface-container-low);
    }
    .fixed span {
      font-size: 11.5px;
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .methods {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 8px;
    }
    .method {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      padding: 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--app-card-bg, transparent);
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .method:hover:not(.method--on) {
      background: color-mix(in srgb, var(--app-color-primary) 4%, transparent);
    }
    .method:focus-visible,
    .segment:focus-visible,
    .fix__link:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .method--on {
      border-color: var(--app-color-primary);
      box-shadow: inset 0 0 0 1px var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 6%, transparent);
    }
    .method__icon {
      display: inline-grid;
      place-items: center;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 10%, transparent);
    }
    .method--on .method__icon {
      color: var(--mat-sys-on-primary);
      background: var(--app-color-primary);
    }
    .method__icon mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .method__label {
      font-size: 12.5px;
      font-weight: 700;
    }
    .method__hint {
      font-size: 11px;
      line-height: 1.3;
      color: var(--mat-sys-on-surface-variant);
    }
    .segments {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .segment {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 36px;
      padding: 0 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--app-card-bg, transparent);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .segment mat-icon {
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .segment:hover:not(.segment--on) {
      background: color-mix(in srgb, var(--app-color-primary) 4%, transparent);
    }
    .segment--on {
      border-color: var(--app-color-primary);
      box-shadow: inset 0 0 0 1px var(--app-color-primary);
      color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 7%, transparent);
    }
    .note {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--app-radius-md);
      font-size: 12.5px;
      line-height: 1.45;
      color: var(--mat-sys-on-surface-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .note mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .field .note {
      margin-top: 8px;
    }
    .note--info {
      background: light-dark(#eff6ff, color-mix(in srgb, #3b82f6 18%, transparent));
      color: light-dark(#1e40af, #bfdbfe);
    }
    .note--warn {
      background: light-dark(#fffbeb, color-mix(in srgb, #f59e0b 18%, transparent));
      color: light-dark(#92400e, #fcd34d);
    }
    .fix {
      padding: 12px 14px;
      border: 1px solid color-mix(in srgb, var(--mat-sys-error) 35%, transparent);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
      font-size: 12.5px;
    }
    .fix ul {
      margin: 6px 0 0;
      padding: 0;
      list-style: none;
    }
    .fix__link {
      padding: 2px 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .fix__link::before {
      content: '· ';
    }
    .fix__link:hover {
      text-decoration: underline;
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .switch-row__text {
      display: flex;
      flex: 1;
      flex-direction: column;
    }
    .switch-row__title {
      font-size: 13px;
      font-weight: 700;
    }
    .switch-row__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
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
    .foot__note--error {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
    .delete {
      color: var(--mat-sys-error);
    }
    .spacer {
      flex: 1;
    }
    button mat-spinner {
      display: inline-block;
      margin-right: 8px;
    }
    @media (max-width: 959.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
      .side {
        position: static;
      }
      .methods {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }
    @media (max-width: 599.98px) {
      .grid--2,
      .grid--3 {
        grid-template-columns: minmax(0, 1fr);
      }
      .methods {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class KpiTemplateFormDialogComponent {
  protected readonly data = inject<KpiTemplateFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<KpiTemplateFormDialogComponent, KpiTemplateFormResult>>(MatDialogRef);
  private readonly templates = inject(KpiTemplateDataService);
  private readonly confirm = inject(ConfirmDialogService);

  protected readonly original = this.data.template;
  protected readonly nameMax = TEMPLATE_NAME_MAX;
  protected readonly codeMax = TEMPLATE_CODE_MAX;
  protected readonly descriptionMax = TEMPLATE_DESCRIPTION_MAX;
  protected readonly unitMax = TEMPLATE_UNIT_MAX;
  protected readonly methods = METHOD_CHOICES;
  protected readonly directions = DIRECTION_CHOICES;
  protected readonly frequencies = FREQUENCY_CHOICES;

  protected readonly values = signal<TemplateFormValues>(formValuesOf(this.original));
  protected readonly active = signal((this.original?.status ?? 'Active') === 'Active');

  /** The inputs' controls (Material shows errors only on inputs bound to a control); `values` holds the truth. */
  protected readonly controls = (() => {
    const v = this.values();
    const text = (value: string) => new FormControl(value, { nonNullable: true });
    return {
      name: text(v.name),
      code: new FormControl({ value: v.code, disabled: !!this.original }, { nonNullable: true }),
      description: text(v.description),
      unit: text(v.unit),
      defaultTarget: text(v.defaultTarget),
      maxRating: text(v.maxRating),
      rangeMin: text(v.rangeMin),
      rangeMax: text(v.rangeMax),
      maxAchievementPct: text(v.maxAchievementPct),
      defaultWeight: text(v.defaultWeight),
      categoryId: new FormControl<number | null>(v.categoryId),
      departmentId: new FormControl<number | null>(v.departmentId),
    };
  })();

  protected readonly submitted = signal(false);
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** Why the method or direction was changed for the user, if it was. */
  protected readonly switchNote = signal('');
  /** Errors the server reported on a field; cleared when that field changes. */
  private readonly serverErrors = signal<Partial<Record<TemplateFieldKey, string>>>({});

  protected readonly status = computed<RecordStatus>(() => (this.active() ? 'Active' : 'Inactive'));
  protected readonly rule = computed(() => ruleOf(this.values()));
  protected readonly use = computed(() =>
    fieldsInUse(this.values().scoringMethod, this.rule().direction),
  );
  protected readonly unit = computed(() => unitOf(this.values()));
  protected readonly unitFixed = computed(() => this.rule().measurementType === 'Percentage');
  protected readonly weight = computed(() => weightOf(this.values()));
  protected readonly directionInUse = computed(() => usesDirection(this.values().scoringMethod));

  /** New templates need an active category; an edited one may keep its current (inactive) one. */
  protected readonly categoryOptions = computed(() =>
    [...this.data.categories]
      .filter((c) => c.status === 'Active' || c.id === this.original?.categoryId)
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  protected readonly measurementChoices = computed<readonly KpiMeasurementType[]>(() => {
    const method = this.values().scoringMethod;
    if (method === 'Rating Based') return ['Rating'];
    if (method === 'Boolean') return ['Boolean'];
    return PERCENT_MEASUREMENT_TYPES;
  });

  private readonly clientErrors = computed(() =>
    templateFormErrors(this.values(), this.data.others),
  );
  private readonly errors = computed(() => ({ ...this.clientErrors(), ...this.serverErrors() }));
  protected readonly errorCount = computed(() => Object.keys(this.errors()).length);
  protected readonly errorList = computed(() => {
    const errors = this.errors();
    return TEMPLATE_FIELD_ORDER.filter((k) => errors[k]).map((key) => ({
      key,
      message: errors[key] as string,
    }));
  });

  /** The rule is complete and consistent, so the preview can score it. */
  protected readonly ruleReady = computed(() => {
    const errors = this.clientErrors();
    const rule = this.rule();
    return (
      ruleIsComplete(rule) &&
      Object.keys(validateKpiRule(rule)).length === 0 &&
      !RULE_FIELDS.some((k) => errors[k])
    );
  });
  protected readonly sentence = computed(() =>
    this.ruleReady() ? ruleSentence(this.rule(), this.unit()) : '',
  );
  protected readonly advice = computed(() => (this.ruleReady() ? capAdvice(this.rule()) : null));

  protected readonly headIcon = computed(() => {
    const method = this.values().scoringMethod;
    if (!usesDirection(method)) return methodChoice(method).icon;
    return DIRECTION_CHOICES.find((d) => d.value === this.rule().direction)?.icon ?? 'arrow_upward';
  });

  protected readonly directionLockText = computed(() => {
    switch (this.values().scoringMethod) {
      case 'Rating Based':
        return "Direction isn't used: the rating is divided by the top of the scale.";
      case 'Boolean':
        return "Direction isn't used: done scores 100%, not done 0%.";
      default:
        return 'Direction is fixed: a result inside the range scores 100%.';
    }
  });

  protected readonly targetLabel = computed(() =>
    this.values().scoringMethod === 'Rating Based' ? 'Default target rating' : 'Default target',
  );

  protected readonly targetHint = computed(() => {
    const method = this.values().scoringMethod;
    if (method === 'Rating Based') return 'Prefilled only: the score is rating ÷ top of the scale';
    if (method === 'Range Based') return 'Shown only: scoring uses the range';
    if (this.rule().direction === 'Lower Is Better') return 'Scores 100% · 0 means only 0 scores';
    return 'Scores 100% · up to 4 decimals';
  });

  protected readonly capHint = computed(() => {
    const use = this.use();
    if (this.rule().direction === 'Lower Is Better')
      return 'Required · a result of 0 scores it, 1–500';
    if (use.capRequired) return 'Required · the most a result can score, 1–500';
    return 'Optional · leave empty for no cap';
  });

  private readonly matchers = new Map<TemplateFieldKey, ErrorStateMatcher>();

  /** Error state for a field: only after Save was pressed (or the server refused it). */
  protected matcher(key: TemplateFieldKey): ErrorStateMatcher {
    let matcher = this.matchers.get(key);
    if (!matcher) {
      matcher = { isErrorState: () => !!this.shown(key) };
      this.matchers.set(key, matcher);
    }
    return matcher;
  }

  protected shown(key: TemplateFieldKey): string {
    const server = this.serverErrors()[key];
    if (server) return server;
    return this.submitted() ? (this.clientErrors()[key] ?? '') : '';
  }

  protected categoryName(id: number): string {
    return this.data.categories.find((c) => c.id === id)?.name ?? `#${id}`;
  }

  protected patch(changes: Partial<TemplateFormValues>): void {
    this.values.update((v) => ({ ...v, ...changes }));
    for (const key of Object.keys(changes) as TemplateFieldKey[]) this.clearServer(key);
  }

  protected setText(key: TextKey, value: string): void {
    this.patch({ [key]: value } as Partial<TemplateFormValues>);
  }

  protected onCode(value: string): void {
    const upper = value.toUpperCase();
    if (upper !== value) this.controls.code.setValue(upper, { emitEvent: false });
    this.patch({ code: upper });
  }

  /**
   * Picks the scoring method. Percent of target cannot score lower-is-better (a result of 0 would
   * have no limit), so choosing it then goes back to Higher is better, and says so.
   */
  protected setMethod(method: KpiScoringMethod): void {
    const v = this.values();
    this.switchNote.set('');
    const changes: Partial<TemplateFormValues> = { scoringMethod: method };
    if (method === 'Direct Percentage' && v.direction === 'Lower Is Better') {
      changes.direction = 'Higher Is Better';
      this.switchNote.set(
        'Percent of target has no cap, so it can only be higher is better or exact target. Choose Percent, capped for lower is better.',
      );
    }
    if (usesDirection(method) && v.direction === 'Range Based') {
      changes.direction = 'Higher Is Better';
    }
    this.patch(changes);
    this.clearServer('direction');
    this.clearServer('measurementType');
  }

  /** Picks the direction. Lower is better needs a cap, so Percent of target becomes Percent, capped. */
  protected setDirection(direction: KpiDirection): void {
    this.switchNote.set('');
    const changes: Partial<TemplateFormValues> = { direction };
    if (direction === 'Lower Is Better' && this.values().scoringMethod === 'Direct Percentage') {
      changes.scoringMethod = 'Capped Percentage';
      this.switchNote.set(
        'Changed to Percent, capped: with lower is better a result near 0 scores without limit, so a cap is needed. A result of 0 scores the cap.',
      );
    }
    this.patch(changes);
  }

  protected focus(key: TemplateFieldKey): void {
    const id = FIELD_IDS[key];
    const el = id ? document.getElementById(id) : document.getElementById('step-2');
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus();
  }

  private clearServer(key: TemplateFieldKey): void {
    if (this.serverErrors()[key]) {
      const { [key]: _removed, ...rest } = this.serverErrors();
      void _removed;
      this.serverErrors.set(rest);
    }
    if (!this.saving()) this.formError.set('');
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.formError.set('');
    const list = this.errorList();
    if (list.length > 0) {
      queueMicrotask(() => this.focus(list[0].key));
      return;
    }
    this.saving.set(true);
    const values = { ...requestOf(this.values()), status: this.status() };
    const request = this.original
      ? this.templates.update(this.original.id, values)
      : this.templates.create(values);
    request.subscribe({
      next: (template) => this.dialogRef.close({ action: 'saved', template }),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          const known: Partial<Record<TemplateFieldKey, string>> = {};
          for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
            const key = (SERVER_FIELDS[field] ?? field) as TemplateFieldKey;
            if (TEMPLATE_FIELD_ORDER.includes(key)) known[key] = message;
          }
          this.serverErrors.set(known);
          this.formError.set(Object.keys(known).length ? '' : error.message);
        } else {
          this.formError.set('The template could not be saved. Please try again.');
        }
      },
    });
  }

  protected remove(): void {
    const template = this.original;
    if (!template || this.saving()) return;
    this.confirm
      .confirmDelete('Template', `${template.code} ${template.name}`)
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.saving.set(true);
        this.templates.delete(template.id).subscribe({
          next: () => this.dialogRef.close({ action: 'deleted', name: template.name }),
          error: (error: unknown) => {
            this.saving.set(false);
            this.formError.set(
              isAppError(error) ? error.message : 'The template could not be deleted.',
            );
          },
        });
      });
  }
}
