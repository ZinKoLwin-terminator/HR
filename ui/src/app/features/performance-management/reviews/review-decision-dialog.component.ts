import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Observable } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { ScorecardDetail } from '../../../core/models/kpi.models';
import { DecisionKind, DecisionPoint, DecisionTone, appendReason } from './review-view';

export const REASON_MAX = 1000;
/** The server's wording for a blank return or reject reason. */
export const REASON_REQUIRED = 'A reason is required.';

export interface ReviewDecisionData {
  kind: DecisionKind;
  title: string;
  /** Green for approve and finalize, amber for return, red for reject. */
  tone: DecisionTone;
  /** What choosing it does, shown in the tinted box. */
  points: DecisionPoint[];
  /** Label of the text box. */
  label: string;
  placeholder: string;
  required: boolean;
  /** Shown after a send with a blank required reason (defaults to the server's wording). */
  requiredMessage?: string;
  /** Quick reasons: a click adds one to the text. */
  suggestions?: string[];
  confirmText: string;
  destructive?: boolean;
  /** Sends the decision; the answer is the scorecard with its new row version. */
  send: (comment: string | null) => Observable<ScorecardDetail>;
}

/** Closed with the scorecard on success, or with the error the page should show (409, 403...). */
export type ReviewDecisionResult =
  { ok: true; card: ScorecardDetail } | { ok: false; error: unknown };

const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() === '' ? { blank: true } : null;

const ICONS: Record<DecisionTone, string> = {
  success: 'check',
  warning: 'undo',
  danger: 'close',
};

const POINT_ICONS: Record<DecisionPoint['icon'], string> = {
  check: 'check',
  alert: 'priority_high',
  undo: 'undo',
  close: 'close',
  dot: 'fiber_manual_record',
};

/**
 * Confirms a review decision (approve, return, reject, finalize) with its comment and sends it.
 * A tinted box says what the decision does. Return and reject need a reason of at most 1000
 * characters: the error shows only once the reviewer tries to send without one, never on opening.
 * The server's "A reason is required." (400 on `comment`) is shown on the field. Any other failure
 * closes the dialog and is shown by the page (a conflict with Reload, a 403 as a message).
 */
@Component({
  selector: 'app-review-decision-dialog',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatProgressSpinnerModule,
    ReactiveFormsModule,
  ],
  template: `
    <div class="head">
      <span class="head__icon" [attr.data-tone]="data.tone" aria-hidden="true"
        ><mat-icon>{{ icon }}</mat-icon></span
      >
      <h2 mat-dialog-title class="head__title">{{ data.title }}</h2>
    </div>
    <!-- No [formGroup] here, so Angular would not stop the browser's native submit: handle it ourselves. -->
    <form (submit)="submit($event)" novalidate>
      <mat-dialog-content>
        <ul class="points" [attr.data-tone]="data.tone" data-testid="decision-points">
          @for (p of data.points; track $index) {
            <li>
              <mat-icon class="points__icon" [attr.data-icon]="p.icon" aria-hidden="true">{{
                pointIcon(p.icon)
              }}</mat-icon>
              <span>{{ p.text }}</span>
            </li>
          }
        </ul>

        <div class="field__head">
          <label class="field__label" for="decision-text"
            >{{ data.label }}
            @if (data.required) {
              <span aria-hidden="true">*</span>
            }
          </label>
          <span class="field__count" aria-hidden="true">{{ length() }} / {{ max }}</span>
        </div>
        @if (data.suggestions?.length) {
          <div class="chips" role="group" aria-label="Quick reasons">
            @for (s of data.suggestions; track s) {
              <button type="button" class="chip" [disabled]="sending()" (click)="add(s)">
                {{ s }}
              </button>
            }
          </div>
        }
        <textarea
          id="decision-text"
          class="box"
          rows="3"
          [class.box--invalid]="showError()"
          [formControl]="text"
          [placeholder]="data.placeholder"
          [attr.maxlength]="max"
          [attr.aria-required]="data.required"
          [attr.aria-invalid]="showError()"
          [attr.aria-describedby]="showError() ? 'decision-error' : null"
          cdkFocusInitial
        ></textarea>
        @if (showError()) {
          <p class="error" id="decision-error" role="alert" data-testid="decision-error">
            {{ error() }}
          </p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-stroked-button type="button" [disabled]="sending()" (click)="cancel()">
          Cancel
        </button>
        <button
          mat-flat-button
          type="submit"
          [class.danger-button]="data.destructive"
          [disabled]="sending()"
        >
          @if (sending()) {
            <mat-progress-spinner mode="indeterminate" diameter="18" aria-label="Sending" />
          }
          {{ data.confirmText }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    :host {
      --ok: light-dark(#15803d, #86efac);
      --ok-bg: light-dark(#f0fdf4, color-mix(in srgb, #16a34a 14%, transparent));
      --ok-line: light-dark(#bbf7d0, color-mix(in srgb, #16a34a 40%, transparent));
      --warn: light-dark(#b45309, #fcd34d);
      --warn-bg: light-dark(#fffbeb, color-mix(in srgb, #d97706 14%, transparent));
      --warn-line: light-dark(#fde68a, color-mix(in srgb, #d97706 40%, transparent));
      --bad: light-dark(#c81e1e, #fca5a5);
      --bad-bg: light-dark(#fef2f2, color-mix(in srgb, #dc2626 14%, transparent));
      --bad-line: light-dark(#fecaca, color-mix(in srgb, #dc2626 40%, transparent));
      display: block;
    }
    [data-tone='success'] {
      --c: var(--ok);
      --bg: var(--ok-bg);
      --line: var(--ok-line);
    }
    [data-tone='warning'] {
      --c: var(--warn);
      --bg: var(--warn-bg);
      --line: var(--warn-line);
    }
    [data-tone='danger'] {
      --c: var(--bad);
      --bg: var(--bad-bg);
      --line: var(--bad-line);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 22px 24px 0;
    }
    .head__icon {
      display: grid;
      flex: none;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: 10px;
      background: var(--bg);
      color: var(--c);
    }
    .head__title {
      margin: 0;
      padding: 0;
      font-size: 20px;
      font-weight: 800;
      line-height: 1.3;
    }
    .head__title::before {
      display: none;
    }
    mat-dialog-content {
      padding-top: 16px;
    }
    .points {
      margin: 0 0 18px;
      padding: 4px 14px;
      list-style: none;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--bg);
      color: var(--mat-sys-on-surface);
    }
    .points li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 9px 0;
      font-size: 14px;
      line-height: 1.45;
    }
    .points li + li {
      border-top: 1px solid var(--line);
    }
    .points__icon {
      flex: none;
      width: 16px;
      height: 16px;
      margin-top: 2px;
      font-size: 16px;
      color: var(--c);
    }
    .points__icon[data-icon='dot'] {
      transform: scale(0.45);
    }
    .field__head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 8px;
    }
    .field__label {
      font-size: 14px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .field__count {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 10px;
    }
    .chip {
      padding: 5px 10px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--app-card-bg, var(--mat-sys-surface));
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .chip:hover:not(:disabled) {
      border-color: var(--mat-sys-outline);
    }
    .chip:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    .box {
      display: block;
      box-sizing: border-box;
      width: 100%;
      min-height: 90px;
      padding: 12px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--app-card-bg, var(--mat-sys-surface));
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 14px;
      resize: vertical;
    }
    .box:focus {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -1px;
      border-color: transparent;
    }
    .box--invalid,
    .box--invalid:focus {
      border-color: var(--bad);
      outline-color: var(--bad);
    }
    .error {
      margin: 8px 0 0;
      font-size: 13px;
      font-weight: 600;
      color: var(--bad);
    }
    mat-dialog-actions {
      gap: 8px;
      padding: 16px 24px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    mat-progress-spinner {
      display: inline-block;
      margin-inline-end: 6px;
      vertical-align: middle;
    }
  `,
})
export class ReviewDecisionDialogComponent {
  protected readonly data = inject<ReviewDecisionData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<ReviewDecisionDialogComponent, ReviewDecisionResult>>(MatDialogRef);

  protected readonly max = REASON_MAX;
  protected readonly icon = ICONS[this.data.tone] ?? 'check';
  protected readonly sending = signal(false);
  /** Set by the first send: before it, a blank reason is not an error yet. */
  protected readonly tried = signal(false);
  protected readonly text = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(REASON_MAX), ...(this.data.required ? [notBlank] : [])],
  });
  private readonly value = toSignal(this.text.valueChanges, { initialValue: '' });
  private readonly status = toSignal(this.text.statusChanges, { initialValue: this.text.status });

  protected readonly length = computed(() => this.value().length);
  protected readonly showError = computed(() => {
    this.value();
    this.status();
    return this.tried() && this.text.invalid;
  });

  protected pointIcon(icon: DecisionPoint['icon']): string {
    return POINT_ICONS[icon];
  }

  protected error(): string {
    const errors = this.text.errors ?? {};
    if (errors['server']) return String(errors['server']);
    if (errors['blank']) return this.data.requiredMessage ?? REASON_REQUIRED;
    if (errors['maxlength']) return `At most ${REASON_MAX} characters.`;
    return '';
  }

  /** A quick reason chip: adds its text on a line of its own. */
  protected add(reason: string): void {
    this.text.setValue(appendReason(this.text.value, reason).slice(0, REASON_MAX));
  }

  protected cancel(): void {
    this.dialogRef.close();
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (this.sending()) return;
    this.tried.set(true);
    this.text.markAsTouched();
    if (this.text.invalid) return;
    const comment = this.text.value.trim();
    this.sending.set(true);
    this.dialogRef.disableClose = true;
    this.data.send(comment === '' ? null : comment).subscribe({
      next: (card) => this.dialogRef.close({ ok: true, card }),
      error: (error: unknown) => {
        this.sending.set(false);
        this.dialogRef.disableClose = false;
        const onComment = isAppError(error) ? error.fieldErrors?.['comment'] : undefined;
        if (onComment) {
          this.tried.set(true);
          this.text.setErrors({ server: onComment });
          this.text.markAsTouched();
        } else {
          this.dialogRef.close({ ok: false, error });
        }
      },
    });
  }
}
