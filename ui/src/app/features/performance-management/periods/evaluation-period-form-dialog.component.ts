import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { DateAdapter, ErrorStateMatcher, MAT_DATE_FORMATS } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { filter } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { EvaluationPeriod, KPI_FREQUENCIES, KpiFrequency } from '../../../core/models/kpi.models';
import { CompanyRef } from '../../../core/models/organization.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { EvaluationPeriodDataService } from '../../../core/services/data/kpi-data.services';
import { ISO_DATE_FORMATS, IsoDateAdapter } from '../../../shared/forms/iso-date-adapter';
import {
  PERIOD_NAME_MAX,
  PeriodField,
  PeriodSlot,
  barGeometry,
  checkPeriodForm,
  dateRange,
  defaultDueDate,
  dueOffsetText,
  fieldsLocked,
  firstFreeSlot,
  longDate,
  periodDays,
  periodFormNotice,
  periodSlots,
  slotTaken,
} from './evaluation-period-view';
import { addMonths } from '../../../shared/utilities/date.util';

export interface EvaluationPeriodFormData {
  /** The period to edit (Draft or Active), or null to add one. */
  period: EvaluationPeriod | null;
  /** Every company; the picker offers the active ones (and the period's own). */
  companies: CompanyRef[];
  /** Every loaded period, of every company, for the overlap and name checks. */
  periods: EvaluationPeriod[];
  /** The company a new period starts with (the one the page shows). */
  defaultCompanyId: number | null;
  today: string;
  /** Whether Delete is offered (a Draft period, `kpi-setup:Delete`). */
  canDelete: boolean;
}

export type EvaluationPeriodFormResult =
  { action: 'saved'; period: EvaluationPeriod } | { action: 'deleted'; name: string };

const FIELD_ORDER: PeriodField[] = [
  'companyId',
  'name',
  'periodType',
  'startDate',
  'endDate',
  'submissionDueDate',
];

/**
 * Add or edit an evaluation period. Quick fill sets the name and dates of a standard period; the
 * Check panel shows, as you type, the other periods of the same type and whether the dates, name
 * and due date pass. Once a period is Active its company, type, dates and HR review are locked.
 */
@Component({
  selector: 'app-evaluation-period-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTooltipModule,
  ],
  providers: [
    { provide: DateAdapter, useClass: IsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ISO_DATE_FORMATS },
  ],
  template: `
    <header class="head">
      <span class="head__icon" aria-hidden="true"><mat-icon>calendar_month</mat-icon></span>
      <div class="head__text">
        <h2 mat-dialog-title>
          {{ original ? 'Edit ' + original.name : 'Add evaluation period' }}
        </h2>
        <p>
          @if (original) {
            {{ companyName() }} · {{ original.status }}
          } @else {
            A window that KPIs are planned and reviewed in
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
          @if (notice) {
            <p class="info" role="note">
              <mat-icon aria-hidden="true">lock</mat-icon>
              <span>{{ notice }}</span>
            </p>
          }

          <div class="row row--2">
            <div class="field">
              <label class="label" id="period-company-label" for="period-company">
                Company <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic" [class.locked]="locked">
                <mat-select
                  id="period-company"
                  aria-labelledby="period-company-label"
                  [formControl]="controls.companyId"
                  [errorStateMatcher]="matcher('companyId')"
                  (selectionChange)="onCompany($event.value)"
                >
                  @for (c of companyOptions; track c.id) {
                    <mat-option [value]="c.id">{{ c.name }}</mat-option>
                  }
                </mat-select>
                @if (locked) {
                  <mat-icon matSuffix class="lock" aria-hidden="true">lock</mat-icon>
                }
                @if (shown('companyId'); as message) {
                  <mat-error>{{ message }}</mat-error>
                } @else {
                  <mat-hint>Fixed once the period is Active</mat-hint>
                }
              </mat-form-field>
            </div>

            <div class="field">
              <label class="label" for="period-name">
                Period name <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="period-name"
                  autocomplete="off"
                  placeholder="e.g. 2027 Q1"
                  [attr.maxlength]="nameMax"
                  [formControl]="controls.name"
                  [errorStateMatcher]="matcher('name')"
                  (input)="onName($any($event.target).value)"
                />
                @if (shown('name'); as message) {
                  <mat-error>{{ message }}</mat-error>
                } @else {
                  <mat-hint>e.g. 2027 Q1 · unique in the company</mat-hint>
                }
              </mat-form-field>
            </div>
          </div>

          <div class="field">
            <span class="label" id="period-type-label">
              Period type <span class="req" aria-hidden="true">*</span>
              @if (locked) {
                <mat-icon class="lock lock--inline" aria-hidden="true">lock</mat-icon>
              }
            </span>
            <div class="segments" role="radiogroup" aria-labelledby="period-type-label">
              @for (t of types; track t) {
                <button
                  type="button"
                  role="radio"
                  class="segment"
                  [class.segment--on]="periodType() === t"
                  [attr.aria-checked]="periodType() === t"
                  [disabled]="locked"
                  (click)="onType(t)"
                >
                  {{ t }}
                </button>
              }
            </div>
          </div>

          @if (!locked && slots().length > 0) {
            <div class="field">
              <span class="label" id="period-fill-label">
                Quick fill <span class="optional">· sets the name and dates</span>
              </span>
              <div class="quick" role="group" aria-labelledby="period-fill-label">
                <div class="year">
                  <button
                    mat-icon-button
                    type="button"
                    aria-label="Previous year"
                    (click)="year.set(year() - 1)"
                  >
                    <mat-icon>chevron_left</mat-icon>
                  </button>
                  <span class="year__value" aria-live="polite">{{ year() }}</span>
                  <button
                    mat-icon-button
                    type="button"
                    aria-label="Next year"
                    (click)="year.set(year() + 1)"
                  >
                    <mat-icon>chevron_right</mat-icon>
                  </button>
                </div>
                <div class="slots">
                  @for (s of slots(); track s.key) {
                    <button
                      type="button"
                      class="slot"
                      [class.slot--on]="isCurrent(s)"
                      [attr.aria-pressed]="isCurrent(s)"
                      [attr.aria-label]="s.name"
                      [disabled]="taken(s) && !isCurrent(s)"
                      [matTooltip]="taken(s) && !isCurrent(s) ? s.name + ' already exists' : ''"
                      (click)="applySlot(s)"
                    >
                      {{ s.key }}
                    </button>
                  }
                </div>
              </div>
            </div>
          }

          <div class="row row--3">
            <div class="field">
              <label class="label" for="period-start">
                Start date <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic" [class.locked]="locked">
                <input
                  matInput
                  id="period-start"
                  autocomplete="off"
                  placeholder="dd/mm/yyyy"
                  [matDatepicker]="startPicker"
                  [formControl]="controls.startDate"
                  [errorStateMatcher]="matcher('startDate')"
                  (dateChange)="onDate('startDate', $event.value)"
                  (input)="onDateText('startDate')"
                />
                @if (locked) {
                  <mat-icon matSuffix class="lock" aria-hidden="true">lock</mat-icon>
                } @else {
                  <mat-datepicker-toggle matIconSuffix [for]="startPicker" />
                }
                <mat-datepicker #startPicker />
                @if (shown('startDate'); as message) {
                  <mat-error>{{ message }}</mat-error>
                } @else {
                  <mat-hint>Fixed once Active</mat-hint>
                }
              </mat-form-field>
            </div>

            <div class="field">
              <label class="label" for="period-end">
                End date <span class="req" aria-hidden="true">*</span>
              </label>
              <mat-form-field subscriptSizing="dynamic" [class.locked]="locked">
                <input
                  matInput
                  id="period-end"
                  autocomplete="off"
                  placeholder="dd/mm/yyyy"
                  [matDatepicker]="endPicker"
                  [min]="startDate()"
                  [formControl]="controls.endDate"
                  [errorStateMatcher]="matcher('endDate')"
                  (dateChange)="onDate('endDate', $event.value)"
                  (input)="onDateText('endDate')"
                />
                @if (locked) {
                  <mat-icon matSuffix class="lock" aria-hidden="true">lock</mat-icon>
                } @else {
                  <mat-datepicker-toggle matIconSuffix [for]="endPicker" />
                }
                <mat-datepicker #endPicker [startAt]="startDate()" />
                @if (shown('endDate'); as message) {
                  <mat-error>{{ message }}</mat-error>
                } @else {
                  <mat-hint>After the start date</mat-hint>
                }
              </mat-form-field>
            </div>

            <div class="field">
              <label class="label" for="period-due"> Submission due date </label>
              <mat-form-field subscriptSizing="dynamic">
                <input
                  matInput
                  id="period-due"
                  autocomplete="off"
                  placeholder="dd/mm/yyyy"
                  [matDatepicker]="duePicker"
                  [formControl]="controls.submissionDueDate"
                  [errorStateMatcher]="matcher('submissionDueDate')"
                  (dateChange)="onDate('submissionDueDate', $event.value)"
                  (input)="onDateText('submissionDueDate')"
                />
                <mat-datepicker-toggle matIconSuffix [for]="duePicker" />
                <mat-datepicker #duePicker [startAt]="endDate()" />
                @if (shown('submissionDueDate'); as message) {
                  <mat-error>{{ message }}</mat-error>
                } @else {
                  <mat-hint>{{ dueHint() }}</mat-hint>
                }
              </mat-form-field>
            </div>
          </div>

          <div class="switch-row" [class.switch-row--locked]="locked">
            <div class="switch-row__text">
              <span class="switch-row__title" id="period-hr-label">Requires HR final review</span>
              <span class="switch-row__hint">
                After the manager approves, HR gives a final review before the scorecard is final.
                @if (locked) {
                  Fixed once Active.
                }
              </span>
            </div>
            <mat-slide-toggle
              aria-labelledby="period-hr-label"
              [checked]="hrReview()"
              [disabled]="locked"
              (change)="hrReview.set($event.checked)"
            />
          </div>
        </div>

        <aside class="check" aria-labelledby="period-check-title">
          <span class="check__title" id="period-check-title">Check</span>
          <div class="check__card">
            <div class="check__head">
              <strong>{{ name().trim() || 'New period' }}</strong>
              @if (days(); as d) {
                <span>{{ d }} days</span>
              }
            </div>
            <p class="check__dates">{{ summaryLine() }}</p>
            @if (lane(); as l) {
              <span class="check__lane-title">Other {{ periodType() }} periods</span>
              <div class="lane" aria-hidden="true">
                @for (bar of l.bars; track bar.id) {
                  <span
                    class="lane__bar"
                    [class.lane__bar--self]="bar.self"
                    [class.lane__bar--clash]="bar.clash"
                    [style.left.%]="bar.left"
                    [style.width.%]="bar.width"
                    >{{ bar.name }}</span
                  >
                }
              </div>
              <div class="lane__ends" aria-hidden="true">
                <span>{{ l.from }}</span
                ><span>{{ l.to }}</span>
              </div>
            }
          </div>
          <ul class="checks" aria-live="polite">
            @for (c of check().checks; track c.text) {
              <li [class]="'checks__item checks__item--' + c.tone">
                <mat-icon aria-hidden="true">{{ icons[c.tone] }}</mat-icon>
                <span>{{ c.text }}</span>
              </li>
            }
            <li class="checks__item checks__item--info">
              <mat-icon aria-hidden="true">info</mat-icon>
              <span>{{ statusLine }}</span>
            </li>
          </ul>
        </aside>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        @if (errorCount() > 0) {
          <span class="foot__note foot__note--error" aria-live="polite"
            >{{ errorCount() }} field{{ errorCount() === 1 ? ' needs' : 's need' }} your
            attention</span
          >
        } @else if (original && data.canDelete && original.status === 'Draft') {
          <button mat-button type="button" class="delete" [disabled]="saving()" (click)="remove()">
            <mat-icon>delete</mat-icon>Delete
          </button>
        } @else {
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
          <span>{{
            saving() ? 'Saving…' : original ? 'Save changes' : 'Create evaluation period'
          }}</span>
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
      display: grid;
      flex: none;
      place-items: center;
      width: 38px;
      height: 38px;
      border-radius: 10px;
      color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 9%, var(--mat-sys-surface));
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
      font-size: 16px;
      font-weight: 700;
      line-height: 22px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: grid;
      grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
      gap: 20px;
      padding: 16px 22px !important;
      max-height: 76vh;
    }
    .fields {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .row {
      display: grid;
      gap: 14px;
    }
    .row--2 {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .row--3 {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .field {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .field mat-form-field {
      width: 100%;
    }
    /* Hints sit under their own field and wrap; they never cover the next label. */
    .field mat-hint,
    .field mat-error {
      white-space: normal;
    }
    .label {
      display: block;
      margin: 0 0 4px;
      font-size: 12px;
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
    .info {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--app-radius-md);
      font-size: 12px;
      line-height: 1.45;
      background: light-dark(#eff6ff, color-mix(in srgb, #3b82f6 18%, transparent));
      color: light-dark(#1e40af, #bfdbfe);
    }
    .info mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .locked input:disabled,
    .locked .mat-mdc-select-disabled .mat-mdc-select-value {
      color: var(--mat-sys-on-surface);
      -webkit-text-fill-color: currentColor;
    }
    .lock {
      margin-right: 10px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .lock--inline {
      margin: 0 0 0 4px;
      vertical-align: -2px;
      font-size: 15px;
      width: 15px;
      height: 15px;
    }
    .segments,
    .slots {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .segment,
    .slot {
      height: 30px;
      padding: 0 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: var(--app-card-bg, var(--mat-sys-surface));
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .segment:hover:not(:disabled):not(.segment--on),
    .slot:hover:not(:disabled):not(.slot--on) {
      background: color-mix(in srgb, var(--app-color-primary) 5%, transparent);
    }
    .segment:focus-visible,
    .slot:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .segment--on,
    .slot--on {
      border-color: var(--app-color-primary);
      color: var(--app-color-primary);
      background: color-mix(in srgb, var(--app-color-primary) 8%, var(--mat-sys-surface));
      box-shadow: inset 0 0 0 1px var(--app-color-primary);
    }
    .segment:disabled {
      cursor: default;
      opacity: 0.6;
    }
    .segment--on:disabled {
      opacity: 1;
    }
    .slot {
      min-width: 38px;
      padding: 0 8px;
    }
    .slot:disabled {
      cursor: not-allowed;
      color: var(--mat-sys-on-surface-variant);
      text-decoration: line-through;
      opacity: 0.55;
    }
    .quick {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .year {
      display: flex;
      align-items: center;
    }
    .year__value {
      min-width: 40px;
      font-size: 13px;
      font-weight: 700;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .switch-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .switch-row__text {
      display: flex;
      flex: 1;
      flex-direction: column;
    }
    .switch-row__title {
      font-size: 12.5px;
      font-weight: 700;
    }
    .switch-row__hint {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .check {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .check__title {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .check__card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .check__head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    .check__head strong {
      overflow: hidden;
      font-size: 14px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .check__head span,
    .check__dates {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .check__dates {
      margin: 0 0 6px;
    }
    .check__lane-title {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--mat-sys-on-surface-variant);
    }
    .lane {
      position: relative;
      height: 26px;
      border-radius: 6px;
      background: var(--mat-sys-surface-container-low);
    }
    .lane__bar {
      position: absolute;
      top: 3px;
      bottom: 3px;
      overflow: hidden;
      padding: 0 5px;
      border-radius: 4px;
      font-size: 10.5px;
      font-weight: 700;
      line-height: 20px;
      white-space: nowrap;
      text-overflow: ellipsis;
      box-sizing: border-box;
      color: var(--mat-sys-on-surface);
      background: var(--mat-sys-surface-container-highest);
      box-shadow: inset 0 0 0 1px var(--app-card-bg, var(--mat-sys-surface));
    }
    .lane__bar--self {
      z-index: 1;
      color: var(--mat-sys-on-primary);
      background: var(--app-color-primary);
    }
    .lane__bar--clash {
      color: var(--mat-sys-error);
      background: var(--mat-sys-error-container);
      box-shadow: inset 0 0 0 1.5px var(--mat-sys-error);
    }
    .lane__ends {
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .checks {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .checks__item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 12px;
      line-height: 1.45;
    }
    .checks__item mat-icon {
      flex: none;
      font-size: 17px;
      width: 17px;
      height: 17px;
    }
    .checks__item--ok mat-icon {
      color: light-dark(#0f9d76, #34d399);
    }
    .checks__item--error {
      color: var(--mat-sys-error);
    }
    .checks__item--warning mat-icon {
      color: light-dark(#b45309, #fbbf24);
    }
    .checks__item--info mat-icon {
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
    @media (max-width: 899.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 599.98px) {
      .row--2,
      .row--3 {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class EvaluationPeriodFormDialogComponent {
  protected readonly data = inject<EvaluationPeriodFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<EvaluationPeriodFormDialogComponent, EvaluationPeriodFormResult>>(
      MatDialogRef,
    );
  private readonly periods = inject(EvaluationPeriodDataService);
  private readonly confirm = inject(ConfirmDialogService);

  protected readonly original = this.data.period;
  protected readonly locked = fieldsLocked(this.original?.status ?? null);
  protected readonly notice = periodFormNotice(this.original?.status ?? null);
  protected readonly nameMax = PERIOD_NAME_MAX;
  protected readonly types = KPI_FREQUENCIES;
  protected readonly icons = {
    ok: 'check_circle',
    error: 'error',
    warning: 'warning',
    info: 'info',
  };
  protected readonly companyOptions = this.data.companies.filter(
    (c) => c.status === 'Active' || c.id === this.original?.companyId,
  );

  /** A new period starts as the first free standard quarter of the page's company. */
  private readonly prefill: PeriodSlot | null = this.original
    ? null
    : firstFreeSlot(
        'Quarterly',
        this.data.today,
        this.data.periods.filter((p) => p.companyId === this.data.defaultCompanyId),
      );

  protected readonly companyId = signal<number | null>(
    this.original?.companyId ??
      (this.companyOptions.some((c) => c.id === this.data.defaultCompanyId)
        ? this.data.defaultCompanyId
        : (this.companyOptions[0]?.id ?? null)),
  );
  protected readonly name = signal(this.original?.name ?? this.prefill?.name ?? '');
  protected readonly periodType = signal<KpiFrequency>(this.original?.periodType ?? 'Quarterly');
  protected readonly startDate = signal<string | null>(
    this.original?.startDate ?? this.prefill?.start ?? null,
  );
  protected readonly endDate = signal<string | null>(
    this.original?.endDate ?? this.prefill?.end ?? null,
  );
  protected readonly due = signal<string | null>(
    this.original
      ? this.original.submissionDueDate
      : this.prefill
        ? defaultDueDate(this.prefill.end)
        : null,
  );
  protected readonly hrReview = signal(this.original?.requiresHrReview ?? false);
  protected readonly year = signal(Number((this.startDate() ?? this.data.today).slice(0, 4)));

  /** Material shows errors only on inputs bound to a control; the signals above hold the values. */
  protected readonly controls = {
    companyId: new FormControl({ value: this.companyId(), disabled: this.locked }),
    name: new FormControl(this.name(), { nonNullable: true }),
    startDate: new FormControl({ value: this.startDate(), disabled: this.locked }),
    endDate: new FormControl({ value: this.endDate(), disabled: this.locked }),
    submissionDueDate: new FormControl(this.due()),
  };

  protected readonly submitted = signal(false);
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  private readonly serverErrors = signal<Partial<Record<PeriodField, string>>>({});

  protected readonly companyName = computed(
    () => this.data.companies.find((c) => c.id === this.companyId())?.name ?? '',
  );
  /** The company's other periods (the edited one left out). */
  private readonly others = computed(() =>
    this.data.periods.filter((p) => p.companyId === this.companyId() && p.id !== this.original?.id),
  );

  protected readonly check = computed(() =>
    checkPeriodForm(
      {
        companyId: this.companyId(),
        name: this.name(),
        periodType: this.periodType(),
        startDate: this.startDate(),
        endDate: this.endDate(),
        submissionDueDate: this.due(),
      },
      { others: this.others(), companyName: this.companyName(), original: this.original },
    ),
  );

  protected readonly errorCount = computed(
    () => FIELD_ORDER.filter((key) => this.shownFor(key, this.submitted())).length,
  );

  protected readonly slots = computed(() => periodSlots(this.periodType(), this.year()));

  protected readonly days = computed(() => {
    const s = this.startDate();
    const e = this.endDate();
    return s && e && e > s ? periodDays(s, e) : null;
  });

  protected readonly summaryLine = computed(() => {
    const s = this.startDate();
    const e = this.endDate();
    if (!s || !e) return 'Choose the start and end dates';
    const due = this.due();
    return `${dateRange(s, e)}${due ? ` · due ${longDate(due)}` : ''}`;
  });

  protected readonly dueHint = computed(() => {
    const e = this.endDate();
    const due = this.due();
    if (e && due && due >= e) return `${dueOffsetText(e, due)} · late is still accepted`;
    return 'A late submission is still accepted';
  });

  /**
   * The other periods of the same type within a year of this one, with this one on top, on a
   * small lane between the earliest start and the latest end.
   */
  protected readonly lane = computed(() => {
    const s = this.startDate();
    const e = this.endDate();
    if (!s || !e || e <= s) return null;
    const near = this.others().filter(
      (p) =>
        p.periodType === this.periodType() &&
        p.endDate >= addMonths(s, -12) &&
        p.startDate <= addMonths(e, 12),
    );
    const from = [s, ...near.map((p) => p.startDate)].sort()[0];
    const to = [e, ...near.map((p) => p.endDate)].sort().at(-1)!;
    const w = { start: from, end: to };
    const clashId = this.check().clash?.id;
    const bars = [
      ...near.map((p) => ({
        id: p.id,
        name: p.name,
        self: false,
        clash: false,
        ...barGeometry(p.startDate, p.endDate, w)!,
      })),
      {
        id: -1,
        name: this.name().trim() || 'New',
        self: true,
        clash: clashId !== undefined,
        ...barGeometry(s, e, w)!,
      },
    ];
    return { bars, from: longDate(from), to: longDate(to) };
  });

  protected readonly statusLine =
    this.original?.status === 'Active'
      ? 'Active: only the name and the submission due date can change'
      : this.original
        ? "Still Draft: everything can change until it's activated"
        : "Saved as Draft: everything can change until it's activated";

  private readonly matchers = new Map<PeriodField, ErrorStateMatcher>();

  protected matcher(key: PeriodField): ErrorStateMatcher {
    let matcher = this.matchers.get(key);
    if (!matcher) {
      matcher = { isErrorState: () => !!this.shown(key) };
      this.matchers.set(key, matcher);
    }
    return matcher;
  }

  /** A field's message: the server's, a conflict as soon as it shows, a missing value after Save. */
  protected shown(key: PeriodField): string {
    return this.shownFor(key, this.submitted());
  }

  private shownFor(key: PeriodField, submitted: boolean): string {
    const server = this.serverErrors()[key];
    if (server) return server;
    const error = this.check().errors[key];
    if (!error || (error.required && !submitted)) return '';
    // A locked field keeps its saved value: a clash there is not the user's to fix.
    if (this.locked && key !== 'name' && key !== 'submissionDueDate') return '';
    return error.text;
  }

  protected taken(slot: PeriodSlot): boolean {
    return slotTaken(slot, this.periodType(), this.others());
  }

  protected isCurrent(slot: PeriodSlot): boolean {
    return this.startDate() === slot.start && this.endDate() === slot.end;
  }

  protected applySlot(slot: PeriodSlot): void {
    this.name.set(slot.name);
    this.controls.name.setValue(slot.name);
    this.setDate('startDate', slot.start);
    this.setDate('endDate', slot.end);
    this.setDate('submissionDueDate', defaultDueDate(slot.end));
    this.clearServer('name', 'startDate', 'endDate', 'submissionDueDate');
  }

  protected onCompany(id: number): void {
    this.companyId.set(id);
    this.clearServer('companyId', 'name');
  }

  protected onName(value: string): void {
    this.name.set(value);
    this.clearServer('name');
  }

  protected onType(type: KpiFrequency): void {
    if (this.locked) return;
    this.periodType.set(type);
    this.clearServer('periodType');
  }

  protected onDate(key: 'startDate' | 'endDate' | 'submissionDueDate', value: string | null): void {
    this.signalFor(key).set(value || null);
    if (key === 'startDate' && value) this.year.set(Number(value.slice(0, 4)));
    this.clearServer(key);
  }

  /** Typing: the datepicker sets the control's value (null while the text is not a date). */
  protected onDateText(key: 'startDate' | 'endDate' | 'submissionDueDate'): void {
    this.onDate(key, this.controls[key].value);
  }

  private setDate(key: 'startDate' | 'endDate' | 'submissionDueDate', value: string): void {
    this.signalFor(key).set(value);
    this.controls[key].setValue(value);
  }

  private signalFor(key: 'startDate' | 'endDate' | 'submissionDueDate') {
    return key === 'startDate' ? this.startDate : key === 'endDate' ? this.endDate : this.due;
  }

  private clearServer(...keys: PeriodField[]): void {
    const current = this.serverErrors();
    if (keys.some((k) => current[k])) {
      this.serverErrors.set(
        Object.fromEntries(
          Object.entries(current).filter(([k]) => !keys.includes(k as PeriodField)),
        ),
      );
    }
    if (!this.saving()) this.formError.set('');
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.formError.set('');
    const first = FIELD_ORDER.find((key) => this.shownFor(key, true));
    if (first) {
      const id = {
        companyId: 'period-company',
        name: 'period-name',
        periodType: 'period-type-label',
        startDate: 'period-start',
        endDate: 'period-end',
        submissionDueDate: 'period-due',
      }[first];
      queueMicrotask(() => document.getElementById(id)?.focus());
      return;
    }
    this.saving.set(true);
    const values = {
      companyId: this.companyId()!,
      name: this.name().trim(),
      periodType: this.periodType(),
      startDate: this.startDate()!,
      endDate: this.endDate()!,
      submissionDueDate: this.due(),
      requiresHrReview: this.hrReview(),
    };
    const request = this.original
      ? this.periods.update(this.original.id, { ...values, rowVersion: this.original.rowVersion })
      : this.periods.create({ ...values, status: 'Draft' });
    request.subscribe({
      next: (period) => this.dialogRef.close({ action: 'saved', period }),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          const known = Object.fromEntries(
            Object.entries(error.fieldErrors ?? {}).filter(([k]) =>
              (FIELD_ORDER as string[]).includes(k),
            ),
          ) as Partial<Record<PeriodField, string>>;
          this.serverErrors.set(known);
          this.formError.set(Object.keys(known).length ? '' : error.message);
        } else {
          this.formError.set('The period could not be saved. Please try again.');
        }
      },
    });
  }

  protected remove(): void {
    const period = this.original;
    if (!period || this.saving()) return;
    this.confirm
      .confirmDelete('Evaluation period', period.name)
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.saving.set(true);
        this.periods.delete(period.id).subscribe({
          next: () => this.dialogRef.close({ action: 'deleted', name: period.name }),
          error: (error: unknown) => {
            this.saving.set(false);
            this.formError.set(
              isAppError(error) ? error.message : 'The period could not be deleted.',
            );
          },
        });
      });
  }
}
