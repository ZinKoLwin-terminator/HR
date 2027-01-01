import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  input,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { map, of, startWith, switchMap } from 'rxjs';
import { FieldConfig, FieldOption, FormValues } from '../crud/crud.models';
import { FieldErrorComponent } from '../field-error/field-error.component';
import { UpperCaseInputDirective } from '../../forms/upper-case-input.directive';
import { isFieldRequired } from '../../forms/form-builder';
import { addMonths, todayIso } from '../../utilities/date.util';

export const ALLOWED_FILE_EXTENSIONS = ['pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg'] as const;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/**
 * Renders one {@link FieldConfig} as a Material form field bound to a control.
 * Shared by dialogs and multi-section forms so every form looks and validates the same.
 */
@Component({
  selector: 'app-form-field',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatRadioModule,
    MatDatepickerModule,
    MatButtonModule,
    MatIconModule,
    FieldErrorComponent,
    UpperCaseInputDirective,
  ],
  // Intentional: cross-field validators update control errors without emitting events.
  // eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (field().type === 'toggle') {
      <div class="toggle">
        <mat-slide-toggle [formControl]="ctl()">{{ field().label }}</mat-slide-toggle>
        @if (hint()) {
          <p class="toggle__hint">{{ hint() }}</p>
        }
      </div>
    } @else if (
      field().type === 'select' && (field().display === 'segmented' || field().display === 'radio')
    ) {
      <div class="segmented-field">
        <span class="above" [id]="inputId + '-label'">
          {{ field().label }}
          @if (required()) {
            <span class="above__req" aria-hidden="true">*</span>
          } @else {
            <span class="above__opt">(optional)</span>
          }
        </span>
        @if (field().display === 'radio') {
          <mat-radio-group
            class="radio-row"
            [formControl]="ctl()"
            [attr.aria-labelledby]="inputId + '-label'"
            [attr.aria-required]="required() ? 'true' : null"
            [attr.aria-invalid]="showError() ? 'true' : null"
            [attr.aria-describedby]="showError() ? inputId + '-error' : null"
            [class.segmented--invalid]="showError()"
          >
            @for (option of options(); track option.value) {
              <mat-radio-button [value]="option.value">{{ option.label }}</mat-radio-button>
            }
          </mat-radio-group>
        } @else {
          <div
            class="segmented"
            role="radiogroup"
            [attr.aria-labelledby]="inputId + '-label'"
            [attr.aria-required]="required() ? 'true' : null"
            [attr.aria-invalid]="showError() ? 'true' : null"
            [attr.aria-describedby]="showError() ? inputId + '-error' : null"
            [class.segmented--invalid]="showError()"
          >
            @for (option of options(); track option.value) {
              <button
                type="button"
                role="radio"
                class="segmented__option"
                [class.is-selected]="ctl().value === option.value"
                [attr.aria-checked]="ctl().value === option.value"
                [disabled]="ctl().disabled"
                (click)="choose(option.value)"
              >
                {{ option.label }}
              </button>
            }
          </div>
        }
        @if (showError()) {
          <p class="segmented__error" [id]="inputId + '-error'">
            <app-field-error [control]="ctl()" [label]="field().label" />
          </p>
        } @else if (hint()) {
          <p class="segmented__hint">{{ hint() }}</p>
        }
      </div>
    } @else {
      @if (labelAbove()) {
        <label class="above" [for]="inputId">
          {{ field().label }}
          @if (required()) {
            <span class="above__req" aria-hidden="true">*</span>
          } @else {
            <span class="above__opt">(optional)</span>
          }
        </label>
      }
      <mat-form-field [class.no-label]="labelAbove()">
        @if (!labelAbove()) {
          <mat-label>{{ field().label }}</mat-label>
        }

        @switch (field().type) {
          @case ('multiselect') {
            <mat-select
              multiple
              [id]="inputId"
              [formControl]="ctl()"
              [aria-label]="labelAbove() ? field().label : ''"
            >
              @for (option of options(); track option.value) {
                <mat-option [value]="option.value">{{ option.label }}</mat-option>
              }
            </mat-select>
          }
          @case ('select') {
            <mat-select
              [id]="inputId"
              [formControl]="ctl()"
              [aria-label]="labelAbove() ? field().label : ''"
              [placeholder]="selectPlaceholder()"
            >
              @if (field().nullable || !required()) {
                <mat-option [value]="null">{{ field().nullLabel ?? '— None —' }}</mat-option>
              }
              @for (option of options(); track option.value) {
                <mat-option [value]="option.value">{{ option.label }}</mat-option>
              }
            </mat-select>
          }
          @case ('textarea') {
            <textarea
              matInput
              [id]="inputId"
              rows="3"
              [formControl]="ctl()"
              [placeholder]="field().placeholder ?? ''"
            ></textarea>
          }
          @case ('number') {
            <!-- Static type="number" so Angular's NumberValueAccessor returns real numbers. -->
            <input
              matInput
              [id]="inputId"
              type="number"
              [formControl]="ctl()"
              [placeholder]="field().placeholder ?? ''"
              [attr.min]="field().min ?? null"
              [attr.max]="field().max ?? null"
              autocomplete="off"
            />
          }
          @case ('date') {
            <!-- Type the date, or pick it: the calendar opens on click or via the icon. -->
            <input
              matInput
              [id]="inputId"
              [formControl]="ctl()"
              [matDatepicker]="datePicker"
              [placeholder]="field().placeholder ?? 'dd/mm/yyyy'"
              autocomplete="off"
              (click)="datePicker.open()"
            />
          }
          @case ('file') {
            <input
              matInput
              readonly
              [id]="inputId"
              [formControl]="ctl()"
              placeholder="No file chosen"
              (click)="openPicker()"
            />
            <input
              #picker
              type="file"
              hidden
              [accept]="accept"
              (change)="onFile($event)"
              tabindex="-1"
              aria-hidden="true"
            />
          }
          @default {
            <input
              matInput
              [id]="inputId"
              [type]="field().type"
              [formControl]="ctl()"
              [placeholder]="field().placeholder ?? ''"
              [attr.maxlength]="field().maxLength ?? null"
              [attr.autocomplete]="field().type === 'password' ? 'new-password' : 'off'"
              [appUpperCase]="field().pattern === 'code'"
            />
          }
        }

        @if (field().type === 'date') {
          <mat-datepicker-toggle matIconSuffix [for]="datePicker" />
        }
        <mat-datepicker
          #datePicker
          [startAt]="ctl().value || startAt()"
          [startView]="field().minAge ? 'multi-year' : 'month'"
        />
        @if (field().type === 'file' && labelAbove()) {
          <mat-icon matIconPrefix class="file-prefix" aria-hidden="true">attach_file</mat-icon>
        }
        @if (field().type === 'file' && labelAbove()) {
          <button
            matSuffix
            type="button"
            class="file-browse"
            aria-label="Choose file"
            (click)="openPicker()"
          >
            Browse
          </button>
        }
        @if (field().type === 'file' && !labelAbove()) {
          <button
            matSuffix
            mat-icon-button
            type="button"
            aria-label="Choose file"
            (click)="openPicker()"
          >
            <mat-icon>attach_file</mat-icon>
          </button>
        }
        @if (hint()) {
          <mat-hint>{{ hint() }}</mat-hint>
        }
        <mat-error><app-field-error [control]="ctl()" [label]="field().label" /></mat-error>
      </mat-form-field>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    mat-form-field {
      width: 100%;
    }
    /* Label above the box (opt-in): easier to read than the small floating label. */
    .above {
      display: block;
      margin: 0 0 5px;
      font: var(--mat-sys-label-large);
      font-size: 12.5px;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .above__req {
      color: var(--mat-sys-error);
    }
    .above__opt {
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    /* File chooser (label-above look): paperclip, file name, "Browse". */
    .file-prefix {
      margin: 0 4px 0 10px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .file-browse {
      height: 28px;
      margin-right: 6px;
      padding: 0 12px;
      border: 0;
      border-radius: 7px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-medium);
      font-weight: 600;
      cursor: pointer;
    }
    .file-browse:hover {
      background: var(--mat-sys-surface-container-highest);
    }
    .file-browse:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 1px;
    }
    /* Segmented choice (a select with a few options shown as buttons). */
    .segmented-field {
      padding-bottom: 22px;
    }
    .radio-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 20px;
    }
    .radio-row.segmented--invalid {
      --mat-radio-unselected-icon-color: var(--mat-sys-error);
    }
    .segmented {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .segmented__option {
      min-width: 72px;
      height: 40px;
      padding: 0 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-label-large);
      font-size: 13px;
      cursor: pointer;
      transition:
        background-color 0.15s,
        border-color 0.15s,
        color 0.15s;
    }
    .segmented__option:hover:not(:disabled):not(.is-selected) {
      border-color: var(--mat-sys-outline);
      background: var(--mat-sys-surface-container-low);
    }
    .segmented__option:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .segmented__option.is-selected {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: #fff;
      font-weight: 600;
    }
    .segmented__option:disabled {
      cursor: default;
      opacity: 0.6;
    }
    .segmented--invalid .segmented__option:not(.is-selected) {
      border-color: var(--mat-sys-error);
    }
    .segmented__error,
    .segmented__hint {
      margin: 4px 0 0;
      padding: 0 2px;
      font-size: 11px;
      line-height: 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .segmented__error {
      color: var(--mat-sys-error);
    }
    .toggle {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 0 18px;
    }
    .toggle__hint {
      margin: 0 0 0 52px;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class FormFieldComponent {
  readonly field = input.required<FieldConfig>();
  readonly control = input.required<AbstractControl>();
  readonly options = input<FieldOption[]>([]);
  /**
   * Shows the label above the box (with a red * when required, "(optional)" otherwise) instead of
   * as a floating label inside it.
   */
  readonly labelAbove = input(false);

  private static nextId = 0;
  /** Id of the control, so the label above can point at it. */
  protected readonly inputId = `app-form-field-${FormFieldComponent.nextId++}`;

  protected readonly ctl = computed(() => this.control() as FormControl);

  /** The values of the whole form, for a hint that depends on them (`hintFor`). */
  private readonly formValues = toSignal(
    toObservable(this.control).pipe(
      switchMap((control) => {
        const parent = control.parent;
        if (!parent) return of(null);
        return parent.valueChanges.pipe(
          startWith(null),
          map(() => parent.getRawValue() as FormValues),
        );
      }),
    ),
    { initialValue: null },
  );

  /** `required`, or `requiredWhen` for the current values: decides between `*` and "(optional)". */
  protected readonly required = computed(() => isFieldRequired(this.field(), this.formValues()));

  /** `hintFor` while it returns text for the current values, else the fixed `hint`. */
  protected readonly hint = computed(() => {
    const field = this.field();
    const values = this.formValues();
    return (field.hintFor && values ? field.hintFor(values) : undefined) ?? field.hint ?? '';
  });

  /** Dropdown placeholder (label-above mode only; a floating label stands in otherwise). */
  protected readonly selectPlaceholder = computed(() => {
    const field = this.field();
    if (!this.labelAbove()) {
      return '';
    }
    if (field.emptyPlaceholder && this.options().length === 0) {
      return field.emptyPlaceholder;
    }
    return field.placeholder ?? 'Select…';
  });
  private readonly picker = viewChild<ElementRef<HTMLInputElement>>('picker');

  /** Where the calendar opens when empty: the youngest allowed birth date, else today. */
  protected readonly startAt = computed(() => {
    const { minAge } = this.field();
    return minAge ? addMonths(todayIso(), -12 * minAge) : todayIso();
  });

  /** Segmented field: show the error once the control was touched (or the form submitted). */
  protected showError(): boolean {
    const control = this.ctl();
    return control.invalid && control.touched;
  }

  protected choose(value: FieldOption['value']): void {
    const control = this.ctl();
    control.setValue(value);
    control.markAsDirty();
    control.markAsTouched();
  }

  protected openPicker(): void {
    this.picker()?.nativeElement.click();
  }
  protected readonly accept = ALLOWED_FILE_EXTENSIONS.map((e) => `.${e}`).join(',');

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow choosing the same file again
    if (!file) {
      return;
    }
    const control = this.ctl();
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    control.markAsTouched();
    control.markAsDirty();
    if (!(ALLOWED_FILE_EXTENSIONS as readonly string[]).includes(extension)) {
      control.setValue('');
      control.setErrors({ fileType: true });
    } else if (file.size > MAX_FILE_BYTES) {
      control.setValue('');
      control.setErrors({ fileSize: true });
    } else {
      control.setValue(file.name);
    }
  }
}
