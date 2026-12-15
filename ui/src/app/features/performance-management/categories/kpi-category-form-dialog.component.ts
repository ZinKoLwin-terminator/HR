import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ErrorStateMatcher } from '@angular/material/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { filter } from 'rxjs';
import { RecordStatus, isAppError } from '../../../core/models/common.models';
import { KpiCategory } from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { KpiCategoryDataService } from '../../../core/services/data/kpi-data.services';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { normalizeCode } from '../../../shared/utilities/code.util';
import { KpiCategoryIconComponent } from './kpi-category-icon.component';
import {
  CATEGORY_CODE_MAX,
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_MAX,
  CategoryFormValues,
  CategoryRow,
  categoryFormErrors,
  codeFromName,
} from './kpi-category-view';

export interface KpiCategoryFormData {
  /** The category to edit, or null to add one. */
  row: CategoryRow | null;
  /** Every loaded category except the one edited, for the duplicate checks. */
  others: KpiCategory[];
  /** Whether Delete is offered (edit only, `kpi-setup:Delete`). */
  canDelete: boolean;
}

export type KpiCategoryFormResult =
  { action: 'saved'; category: KpiCategory } | { action: 'deleted'; name: string };

type FieldKey = keyof CategoryFormValues;

/**
 * Add or edit a KPI category. The code follows the name until it is typed by hand, and is locked
 * once the category exists (KPIs and reports refer to it). Errors show only after Save.
 */
@Component({
  selector: 'app-kpi-category-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    StatusBadgeComponent,
    KpiCategoryIconComponent,
  ],
  template: `
    <header class="head">
      <app-kpi-category-icon
        class="head__icon"
        [name]="name() || 'New category'"
        [code]="code() || 'NEW'"
      />
      <div class="head__text">
        <h2 mat-dialog-title>{{ isEdit ? 'Edit category' : 'Add KPI category' }}</h2>
        <p>
          @if (data.row; as row) {
            {{ row.category.name }} · {{ row.kpis.length }} KPI{{
              row.kpis.length === 1 ? '' : 's'
            }}
          } @else {
            A group of KPIs, such as Quality or Teamwork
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

          <div class="field">
            <label class="label" for="category-name">
              Category name <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="category-name"
                autocomplete="off"
                placeholder="e.g. Quality"
                cdkFocusInitial
                [attr.maxlength]="nameMax"
                [formControl]="controls.name"
                [errorStateMatcher]="matcher('name')"
                (input)="onName($any($event.target).value)"
              />
              @if (shown('name'); as message) {
                <mat-error>{{ message }}</mat-error>
              } @else {
                <mat-hint>Shown in templates, scorecards and reports</mat-hint>
              }
            </mat-form-field>
          </div>

          <div class="field">
            <label class="label" for="category-code">
              Code <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic" [class.locked]="isEdit">
              <input
                matInput
                id="category-code"
                class="mono"
                autocomplete="off"
                placeholder="e.g. QUALITY"
                [attr.maxlength]="codeMax"
                [formControl]="controls.code"
                [errorStateMatcher]="matcher('code')"
                (input)="onCode($any($event.target).value)"
              />
              @if (isEdit) {
                <mat-icon matSuffix class="lock" aria-hidden="true">lock</mat-icon>
              } @else if (codeFollowsName() && code()) {
                <span matSuffix class="tag">From name</span>
              }
              @if (shown('code'); as message) {
                <mat-error>{{ message }}</mat-error>
              } @else if (isEdit) {
                <mat-hint>Can't be changed: KPIs and reports refer to it</mat-hint>
              } @else {
                <mat-hint>Letters, numbers and dashes</mat-hint>
              }
            </mat-form-field>
          </div>

          <div class="field">
            <label class="label" for="category-description">
              Description <span class="optional">(optional)</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <textarea
                matInput
                id="category-description"
                rows="3"
                placeholder="What this group of KPIs measures"
                [attr.maxlength]="descriptionMax"
                [formControl]="controls.description"
                [errorStateMatcher]="matcher('description')"
                (input)="description.set($any($event.target).value)"
              ></textarea>
              @if (shown('description'); as message) {
                <mat-error>{{ message }}</mat-error>
              }
              <mat-hint align="end">{{ description().length }} / {{ descriptionMax }}</mat-hint>
            </mat-form-field>
          </div>

          <div class="switch-row">
            <div class="switch-row__text">
              <span class="switch-row__title" id="category-active-label">Active</span>
              <span class="switch-row__hint">New KPIs can be added to it</span>
            </div>
            <mat-slide-toggle
              aria-labelledby="category-active-label"
              [checked]="active()"
              (change)="active.set($event.checked)"
            />
          </div>
          @if (deactivationWarning(); as warning) {
            <p class="warn" role="note">
              <mat-icon aria-hidden="true">warning</mat-icon>
              <span>{{ warning }}</span>
            </p>
          }
        </div>

        <aside class="preview" aria-label="Preview">
          <span class="preview__title">Preview</span>
          <div class="preview__card">
            <app-kpi-category-icon [name]="name() || 'New category'" [code]="code() || 'NEW'" />
            <div class="preview__text">
              <strong>{{ name().trim() || 'Category name' }}</strong>
              <span class="mono">{{ code().trim() || 'CODE' }}</span>
            </div>
            <app-status-badge [status]="status()" />
          </div>
          <p class="preview__note">
            This is how the category shows in the list and in the KPI templates.
          </p>
          @if (data.row; as row) {
            @if (row.kpis.length > 0) {
              <p class="info" role="note">
                <mat-icon aria-hidden="true">info</mat-icon>
                <span
                  >A new name shows on the {{ row.kpis.length }} KPI template{{
                    row.kpis.length === 1 ? '' : 's'
                  }}
                  of this category. Scorecards already assigned keep their copy.</span
                >
              </p>
            }
          }
        </aside>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        @if (isEdit && data.canDelete) {
          <button mat-button type="button" class="delete" [disabled]="saving()" (click)="remove()">
            <mat-icon>delete</mat-icon>Delete
          </button>
        } @else if (submitted() && errorCount() > 0) {
          <span class="foot__note foot__note--error" aria-live="polite"
            >{{ errorCount() }} field{{ errorCount() === 1 ? ' needs' : 's need' }} your
            attention</span
          >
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
          <span>{{ saving() ? 'Saving…' : isEdit ? 'Save changes' : 'Create category' }}</span>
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
      --icon-size: 44px;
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
      grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
      gap: 22px;
      padding: 18px 22px !important;
      max-height: 72vh;
    }
    .fields {
      display: flex;
      flex-direction: column;
      gap: 14px;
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
    /* Locked, not unavailable: the code stays readable. */
    .locked input:disabled {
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
    .tag {
      margin-right: 8px;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      color: light-dark(#0f766e, #5eead4);
      background: light-dark(#e6f4f1, color-mix(in srgb, #0f766e 30%, transparent));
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
    .warn,
    .info {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--app-radius-md);
      font-size: 12.5px;
      line-height: 1.45;
    }
    .warn mat-icon,
    .info mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .warn {
      background: light-dark(#fffbeb, color-mix(in srgb, #f59e0b 18%, transparent));
      color: light-dark(#92400e, #fcd34d);
    }
    .info {
      background: light-dark(#eff6ff, color-mix(in srgb, #3b82f6 18%, transparent));
      color: light-dark(#1e40af, #bfdbfe);
    }
    .preview {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .preview__title {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview__card {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--app-card-bg);
    }
    .preview__text {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    .preview__text strong {
      overflow: hidden;
      font-size: 14px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .preview__text span {
      overflow: hidden;
      font-size: 11px;
      text-overflow: ellipsis;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview__note {
      margin: 0;
      font-size: 12px;
      line-height: 1.45;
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
    @media (max-width: 719.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
      .preview__note,
      .foot__note {
        display: none;
      }
    }
  `,
})
export class KpiCategoryFormDialogComponent {
  protected readonly data = inject<KpiCategoryFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<KpiCategoryFormDialogComponent, KpiCategoryFormResult>>(MatDialogRef);
  private readonly categories = inject(KpiCategoryDataService);
  private readonly confirm = inject(ConfirmDialogService);

  protected readonly isEdit = this.data.row !== null;
  protected readonly nameMax = CATEGORY_NAME_MAX;
  protected readonly codeMax = CATEGORY_CODE_MAX;
  protected readonly descriptionMax = CATEGORY_DESCRIPTION_MAX;

  private readonly original = this.data.row?.category ?? null;
  protected readonly name = signal(this.original?.name ?? '');
  protected readonly code = signal(this.original?.code ?? '');
  protected readonly description = signal(this.original?.description ?? '');
  protected readonly active = signal((this.original?.status ?? 'Active') === 'Active');
  /** The inputs' controls (Material shows errors only on inputs bound to a control); the signals above hold the values. */
  protected readonly controls = {
    name: new FormControl(this.name(), { nonNullable: true }),
    code: new FormControl({ value: this.code(), disabled: this.isEdit }, { nonNullable: true }),
    description: new FormControl(this.description(), { nonNullable: true }),
  };
  /** Adding only: the code is made from the name until the user types one. */
  protected readonly codeFollowsName = signal(!this.isEdit);

  protected readonly submitted = signal(false);
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** Errors the server reported on a field; cleared when that field changes. */
  private readonly serverErrors = signal<Partial<Record<FieldKey, string>>>({});

  protected readonly status = computed<RecordStatus>(() => (this.active() ? 'Active' : 'Inactive'));

  private readonly clientErrors = computed(() =>
    categoryFormErrors(
      { name: this.name(), code: this.code(), description: this.description() },
      this.data.others,
    ),
  );
  private readonly errors = computed(() => ({ ...this.clientErrors(), ...this.serverErrors() }));
  protected readonly errorCount = computed(() => Object.keys(this.errors()).length);

  /** Turning off a category that has active KPIs: say what that means. */
  protected readonly deactivationWarning = computed(() => {
    const row = this.data.row;
    if (!row || this.active() || row.category.status !== 'Active' || row.activeKpis === 0) {
      return '';
    }
    const n = row.activeKpis;
    return `${n} active KPI${n === 1 ? '' : 's'} use${n === 1 ? 's' : ''} this category. ${
      n === 1 ? 'It keeps' : 'They keep'
    } working, but new KPIs can't be added to an inactive category.`;
  });

  private readonly matchers = new Map<FieldKey, ErrorStateMatcher>();

  /** Error state for a field: only after Save was pressed (or the server refused it). */
  protected matcher(key: FieldKey): ErrorStateMatcher {
    let matcher = this.matchers.get(key);
    if (!matcher) {
      matcher = { isErrorState: () => !!this.shown(key) };
      this.matchers.set(key, matcher);
    }
    return matcher;
  }

  protected shown(key: FieldKey): string {
    const server = this.serverErrors()[key];
    if (server) return server;
    return this.submitted() ? (this.clientErrors()[key] ?? '') : '';
  }

  protected onName(value: string): void {
    this.name.set(value);
    this.clearServer('name');
    if (this.codeFollowsName()) {
      this.code.set(codeFromName(value));
      this.controls.code.setValue(this.code(), { emitEvent: false });
      this.clearServer('code');
    }
  }

  protected onCode(value: string): void {
    const upper = value.toUpperCase();
    this.code.set(upper);
    if (upper !== value) this.controls.code.setValue(upper, { emitEvent: false });
    this.clearServer('code');
    // An emptied code follows the name again.
    this.codeFollowsName.set(upper.trim() === '');
  }

  private clearServer(key: FieldKey): void {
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
    const errors = this.errors();
    if (Object.keys(errors).length > 0) {
      const first = (['name', 'code', 'description'] as FieldKey[]).find((k) => errors[k]);
      queueMicrotask(() => document.getElementById(`category-${first}`)?.focus());
      return;
    }
    this.saving.set(true);
    const values = {
      code: normalizeCode(this.code()),
      name: this.name().trim(),
      description: this.description().trim(),
      status: this.status(),
    };
    const request = this.original
      ? this.categories.update(this.original.id, values)
      : this.categories.create(values);
    request.subscribe({
      next: (category) => this.dialogRef.close({ action: 'saved', category }),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          const fields = error.fieldErrors ?? {};
          const known = Object.fromEntries(
            Object.entries(fields).filter(([k]) => ['name', 'code', 'description'].includes(k)),
          ) as Partial<Record<FieldKey, string>>;
          this.serverErrors.set(known);
          this.formError.set(Object.keys(known).length ? '' : error.message);
        } else {
          this.formError.set('The category could not be saved. Please try again.');
        }
      },
    });
  }

  protected remove(): void {
    const category = this.original;
    if (!category || this.saving()) return;
    this.confirm
      .confirmDelete('Category', category.name)
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.saving.set(true);
        this.categories.delete(category.id).subscribe({
          next: () => this.dialogRef.close({ action: 'deleted', name: category.name }),
          error: (error: unknown) => {
            this.saving.set(false);
            this.formError.set(
              isAppError(error) ? error.message : 'The category could not be deleted.',
            );
          },
        });
      });
  }
}
