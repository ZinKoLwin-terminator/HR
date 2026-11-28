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
import { RatingBand } from '../../../core/models/kpi.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { RatingBandDataService } from '../../../core/services/data/kpi-data.services';
import { RatingBandScaleComponent } from './rating-band-scale.component';
import {
  BAND_DESCRIPTION_MAX,
  BAND_LABEL_MAX,
  BAND_MIN_SCORE_MAX,
  BandFormValues,
  PeriodScores,
  bandFormErrors,
  bandTones,
  bandsAfter,
  changeNotes,
  formatScore,
  parseScore,
  scaleBands,
  toneColor,
  toneInk,
} from './rating-band-view';

export interface RatingBandFormData {
  /** The band to edit, or null to add one. */
  band: RatingBand | null;
  /** Every loaded band, the edited one included. */
  bands: RatingBand[];
  /** The last period's scores, to count the labels a change would move. */
  results: PeriodScores | null;
  /** Whether Delete is offered (edit only, `kpi-setup:Delete`). */
  canDelete: boolean;
}

export type RatingBandFormResult =
  { action: 'saved'; band: RatingBand } | { action: 'deleted'; label: string };

type FieldKey = keyof BandFormValues;
const FIELD_ORDER: FieldKey[] = ['label', 'minScore', 'description'];

/**
 * Add or edit a rating band, with the scale as it would be after saving and what the change does
 * to the neighbouring bands and to last period's labels. Errors show only after Save.
 */
@Component({
  selector: 'app-rating-band-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    RatingBandScaleComponent,
  ],
  template: `
    <header class="head">
      <span
        class="badge"
        aria-hidden="true"
        [style.background-color]="color(tone())"
        [style.color]="ink(tone())"
        >{{ badge() }}</span
      >
      <div class="head__text">
        <h2 mat-dialog-title>{{ original ? 'Edit ' + original.label : 'Add rating band' }}</h2>
        <p>
          @if (original) {
            Starts at {{ score(original.minScore) }}
          } @else {
            A label for scores from a minimum up to the next band
          }
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <form (submit)="$event.preventDefault(); submit()" novalidate>
      <mat-dialog-content class="body">
        @if (formError()) {
          <div class="banner" role="alert">
            <mat-icon aria-hidden="true">error</mat-icon>
            <span>{{ formError() }}</span>
          </div>
        }

        <div class="row">
          <div class="field field--label">
            <label class="label" for="band-label">
              Label <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="band-label"
                autocomplete="off"
                placeholder="e.g. Exceeds Expectations"
                cdkFocusInitial
                [attr.maxlength]="labelMax"
                [formControl]="controls.label"
                [errorStateMatcher]="matcher('label')"
                (input)="set('label', $any($event.target).value)"
              />
              @if (shown('label'); as message) {
                <mat-error>{{ message }}</mat-error>
              } @else {
                <mat-hint>Shown on scorecards and reports</mat-hint>
              }
            </mat-form-field>
          </div>

          <div class="field field--min">
            <label class="label" for="band-minScore">
              Minimum score <span class="req" aria-hidden="true">*</span>
            </label>
            <mat-form-field subscriptSizing="dynamic">
              <input
                matInput
                id="band-minScore"
                class="num"
                autocomplete="off"
                inputmode="decimal"
                placeholder="e.g. 75"
                [formControl]="controls.minScore"
                [errorStateMatcher]="matcher('minScore')"
                (input)="set('minScore', $any($event.target).value)"
              />
              <span matTextSuffix class="suffix">and up</span>
              @if (shown('minScore'); as message) {
                <mat-error>{{ message }}</mat-error>
              } @else {
                <mat-hint>From 0 to {{ minMax }} · no two bands share a minimum</mat-hint>
              }
            </mat-form-field>
          </div>
        </div>

        <div class="field">
          <label class="label" for="band-description">
            Description <span class="optional">(optional)</span>
          </label>
          <mat-form-field subscriptSizing="dynamic">
            <textarea
              matInput
              id="band-description"
              rows="2"
              placeholder="What this rating means for the employee"
              [attr.maxlength]="descriptionMax"
              [formControl]="controls.description"
              [errorStateMatcher]="matcher('description')"
              (input)="set('description', $any($event.target).value)"
            ></textarea>
            @if (shown('description'); as message) {
              <mat-error>{{ message }}</mat-error>
            }
            <mat-hint align="end"
              >{{ values().description.length }} / {{ descriptionMax }}</mat-hint
            >
          </mat-form-field>
        </div>

        <div class="row row--center">
          <p class="tone-note">
            <mat-icon aria-hidden="true">palette</mat-icon>
            <span
              >The colour follows the band's place on the scale: the top band is teal, the lowest
              red.</span
            >
          </p>
          <div class="switch-row">
            <div class="switch-row__text">
              <span class="switch-row__title" id="band-active-label">Active</span>
              <span class="switch-row__hint">Used to label scores</span>
            </div>
            <mat-slide-toggle
              aria-labelledby="band-active-label"
              [checked]="active()"
              (change)="active.set($event.checked)"
            />
          </div>
        </div>

        <section class="preview" aria-labelledby="band-preview-title">
          <header class="preview__head">
            <h3 id="band-preview-title">The scale after saving</h3>
            <span>Bands start at their minimum score</span>
          </header>
          <app-rating-band-scale [scale]="previewScale()" [highlight]="previewHighlight()" />
          @if (notes().length > 0) {
            <ul class="notes" aria-live="polite">
              @for (n of notes(); track n.text) {
                <li [class]="'note note--' + n.kind">
                  <mat-icon aria-hidden="true">{{
                    n.kind === 'change' ? 'arrow_forward' : n.kind === 'warn' ? 'warning' : 'check'
                  }}</mat-icon>
                  <span>{{ n.text }}</span>
                </li>
              }
            </ul>
          }
        </section>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        @if (original && data.canDelete) {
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
          <span>{{ saving() ? 'Saving…' : original ? 'Save changes' : 'Create band' }}</span>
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
    .badge {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      min-width: 46px;
      height: 46px;
      padding: 0 6px;
      box-sizing: border-box;
      border-radius: 10px;
      font-size: 16px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      transition: background-color 120ms ease;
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
      overflow: hidden;
      font-size: 18px;
      font-weight: 700;
      line-height: 24px;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 18px 22px !important;
      max-height: 74vh;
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
      grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr);
      gap: 14px;
    }
    .row--center {
      align-items: center;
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
    .num {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .suffix {
      padding-left: 8px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      color: var(--mat-sys-on-surface-variant);
    }
    .tone-note {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font-size: 12px;
      line-height: 1.45;
      color: var(--mat-sys-on-surface-variant);
    }
    .tone-note mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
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
      font-size: 13px;
      font-weight: 700;
    }
    .switch-row__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview {
      padding: 14px 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      --app-card-bg: var(--mat-sys-surface-container-low);
    }
    .preview__head {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .preview__head h3 {
      margin: 0;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .preview__head span {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .notes {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 10px 0 0;
      padding: 0;
      list-style: none;
    }
    .note {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 13px;
      line-height: 1.45;
      color: var(--mat-sys-on-surface);
    }
    .note mat-icon {
      flex: none;
      margin-top: 1px;
      font-size: 16px;
      width: 16px;
      height: 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .note--warn,
    .note--warn mat-icon {
      color: light-dark(#b45309, #fcd34d);
    }
    .note--info mat-icon {
      color: light-dark(#0f766e, #2dd4bf);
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
      .row {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class RatingBandFormDialogComponent {
  protected readonly data = inject<RatingBandFormData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<RatingBandFormDialogComponent, RatingBandFormResult>>(MatDialogRef);
  private readonly bandsApi = inject(RatingBandDataService);
  private readonly confirm = inject(ConfirmDialogService);

  protected readonly original = this.data.band;
  protected readonly labelMax = BAND_LABEL_MAX;
  protected readonly minMax = BAND_MIN_SCORE_MAX;
  protected readonly descriptionMax = BAND_DESCRIPTION_MAX;

  protected readonly values = signal<BandFormValues>({
    label: this.original?.label ?? '',
    minScore: this.original ? formatScore(this.original.minScore) : '',
    description: this.original?.description ?? '',
  });
  protected readonly active = signal((this.original?.status ?? 'Active') === 'Active');
  /** The inputs' controls (Material shows errors only on inputs bound to a control); `values` holds the values. */
  protected readonly controls = {
    label: new FormControl(this.values().label, { nonNullable: true }),
    minScore: new FormControl(this.values().minScore, { nonNullable: true }),
    description: new FormControl(this.values().description, { nonNullable: true }),
  };

  protected readonly submitted = signal(false);
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** Errors the server reported on a field; cleared when that field changes. */
  private readonly serverErrors = signal<Partial<Record<FieldKey, string>>>({});

  private readonly status = computed<RecordStatus>(() => (this.active() ? 'Active' : 'Inactive'));
  private readonly others = this.data.bands.filter((b) => b.id !== this.original?.id);

  private readonly clientErrors = computed(() => bandFormErrors(this.values(), this.others));
  private readonly errors = computed(() => ({ ...this.clientErrors(), ...this.serverErrors() }));
  protected readonly errorCount = computed(() => Object.keys(this.errors()).length);

  /** The band as it would be saved, while its label and minimum are valid; else null. */
  private readonly draft = computed<RatingBand | null>(() => {
    const errors = this.clientErrors();
    const min = parseScore(this.values().minScore);
    if (errors.label || errors.minScore || min === null) return null;
    return {
      ...(this.original ?? { id: 0, rowVersion: undefined }),
      label: this.values().label.trim(),
      minScore: min,
      description: this.values().description.trim(),
      status: this.status(),
    } as RatingBand;
  });

  /** The bands after saving, or as they are while the form is not valid yet. */
  private readonly after = computed(() => {
    const d = this.draft();
    return d ? bandsAfter(this.data.bands, d) : this.data.bands;
  });
  protected readonly previewScale = computed(() => scaleBands(this.after()));
  protected readonly previewHighlight = computed(() =>
    this.draft()?.status === 'Active' ? this.draft()!.id : null,
  );
  protected readonly notes = computed(() => {
    const d = this.draft();
    return d ? changeNotes(this.data.bands, d, this.data.results) : [];
  });

  protected readonly tone = computed(() => {
    const d = this.draft();
    return d ? (bandTones(this.after()).get(d.id) ?? 'muted') : 'muted';
  });
  protected readonly badge = computed(() => {
    const min = parseScore(this.values().minScore);
    return min !== null && !this.clientErrors().minScore ? formatScore(min) : '–';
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

  protected set(key: FieldKey, value: string): void {
    this.values.update((v) => ({ ...v, [key]: value }));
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
    const first = FIELD_ORDER.find((k) => errors[k]);
    if (first) {
      queueMicrotask(() => document.getElementById(`band-${first}`)?.focus());
      return;
    }
    this.saving.set(true);
    const values = {
      label: this.values().label.trim(),
      minScore: parseScore(this.values().minScore)!,
      description: this.values().description.trim(),
      status: this.status(),
    };
    const request = this.original
      ? this.bandsApi.update(this.original.id, values)
      : this.bandsApi.create(values);
    request.subscribe({
      next: (band) => this.dialogRef.close({ action: 'saved', band }),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          const fields = error.fieldErrors ?? {};
          const known = Object.fromEntries(
            Object.entries(fields).filter(([k]) => (FIELD_ORDER as string[]).includes(k)),
          ) as Partial<Record<FieldKey, string>>;
          this.serverErrors.set(known);
          this.formError.set(Object.keys(known).length ? '' : error.message);
        } else {
          this.formError.set('The rating band could not be saved. Please try again.');
        }
      },
    });
  }

  protected remove(): void {
    const band = this.original;
    if (!band || this.saving()) return;
    this.confirm
      .confirmDelete('Rating band', band.label)
      .pipe(filter(Boolean))
      .subscribe(() => {
        this.saving.set(true);
        this.bandsApi.delete(band.id).subscribe({
          next: () => this.dialogRef.close({ action: 'deleted', label: band.label }),
          error: (error: unknown) => {
            this.saving.set(false);
            this.formError.set(
              isAppError(error) ? error.message : 'The rating band could not be deleted.',
            );
          },
        });
      });
  }

  protected readonly score = formatScore;
  protected readonly color = toneColor;
  protected readonly ink = toneInk;
}
