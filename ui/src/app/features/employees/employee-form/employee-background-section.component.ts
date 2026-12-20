import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { BACKGROUND_MAX_ROWS } from '../../../core/models/employee-background.models';
import { FieldConfig, FieldOption, FormValues } from '../../../shared/components/crud/crud.models';
import { FormFieldComponent } from '../../../shared/components/form-field/form-field.component';
import { FieldFormGroup } from '../../../shared/forms/form-builder';
import { BackgroundSectionConfig } from './employee-background.config';
import { BackgroundRows, buildBackgroundRow } from './employee-background.form';

const FOCUSABLE = 'input:not([type="file"]), textarea, .mat-mdc-select, button[role="radio"]';

/**
 * One repeatable background list of the employee form (family, work experience or
 * qualifications): a fieldset per row with its fields and a Remove button, then an Add button.
 * The rows live in the parent's FormArray; adding or removing marks it dirty.
 */
@Component({
  selector: 'app-employee-background-section',
  imports: [MatButtonModule, MatIconModule, FormFieldComponent],
  template: `
    @for (row of rows().controls; track rowKey(row); let i = $index) {
      <fieldset class="bg-row">
        <legend class="bg-row__legend">{{ section().rowLabel }} {{ i + 1 }}</legend>
        @if (!readonly()) {
          <button
            mat-icon-button
            type="button"
            class="bg-row__remove"
            [attr.aria-label]="removeLabel(row, i)"
            (click)="remove(i)"
          >
            <mat-icon>delete</mat-icon>
          </button>
        }
        <div class="form-grid bg-grid">
          @for (field of section().fields; track field.key) {
            <app-form-field
              [class.span-all]="field.fullWidth"
              [field]="field"
              [control]="row.controls[field.key]"
              [options]="optionsFor(field, row)"
              [labelAbove]="true"
            />
          }
        </div>
      </fieldset>
    } @empty {
      <p class="bg-empty">{{ section().emptyText }}</p>
    }

    @if (!readonly()) {
      <div class="bg-add">
        <button
          #addButton
          mat-stroked-button
          type="button"
          [disabled]="rows().length >= maxRows"
          [attr.aria-describedby]="hintId()"
          (click)="add()"
        >
          <mat-icon>add</mat-icon>{{ section().addLabel }}
        </button>
        <span class="bg-add__hint" [id]="hintId()">
          @if (rows().length >= maxRows) {
            Limit reached: up to {{ maxRows }} {{ section().plural }}.
          } @else {
            Up to {{ maxRows }} {{ section().plural }}.
          }
        </span>
      </div>
    }
    <p class="bg-live cdk-visually-hidden" aria-live="polite">{{ announcement() }}</p>
  `,
  styles: `
    :host {
      display: block;
    }
    .bg-row {
      position: relative;
      min-width: 0;
      margin: 0 0 10px;
      padding: 8px 14px 4px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .bg-row__legend {
      padding: 0 6px;
      font: var(--mat-sys-label-large);
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .bg-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 2px 14px;
    }
    @media (max-width: 1100px) {
      .bg-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 599.98px) {
      .bg-grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    .bg-row__remove {
      position: absolute;
      top: -6px;
      right: 6px;
    }
    .bg-empty {
      margin: 0 0 14px;
      font: var(--mat-sys-body-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .bg-add {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 14px;
      margin-bottom: 16px;
    }
    .bg-add__hint {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class EmployeeBackgroundSectionComponent {
  readonly section = input.required<BackgroundSectionConfig>();
  readonly rows = input.required<BackgroundRows>();
  /** Rows are shown but cannot be changed, added or removed (no EditSensitive). */
  readonly readonly = input(false);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly addButton = viewChild<string, ElementRef<HTMLButtonElement>>('addButton', {
    read: ElementRef,
  });

  protected readonly maxRows = BACKGROUND_MAX_ROWS;
  protected readonly hintId = computed(() => `bg-${this.section().id}-hint`);
  /** Read by screen readers after an add or a remove. */
  protected readonly announcement = signal('');

  /**
   * Tracks a saved row by its id, so rows rebuilt from the server's answer keep their elements; a
   * new row (no id yet) by its form group.
   */
  protected rowKey(row: FieldFormGroup): unknown {
    return row.controls['id']?.value ?? row;
  }

  protected optionsFor(field: FieldConfig, row: FieldFormGroup): FieldOption[] {
    return field.options?.(row.getRawValue() as FormValues, { id: null }) ?? [];
  }

  protected removeLabel(row: FieldFormGroup, index: number): string {
    const label = this.section().rowLabel;
    const name = String(row.controls[this.section().nameKey]?.value ?? '').trim();
    const base = `Remove ${label[0].toLowerCase()}${label.slice(1)} ${index + 1}`;
    return name ? `${base}: ${name}` : base;
  }

  protected add(): void {
    const rows = this.rows();
    if (rows.length >= BACKGROUND_MAX_ROWS) {
      return;
    }
    rows.push(buildBackgroundRow(this.section()));
    rows.markAsDirty();
    const index = rows.length - 1;
    this.announce(`${this.section().rowLabel} ${index + 1} added.`);
    this.focusAfterRender(() => this.firstField(index));
  }

  protected remove(index: number): void {
    const rows = this.rows();
    rows.removeAt(index);
    rows.markAsDirty();
    this.announce(`${this.section().rowLabel} ${index + 1} removed.`);
    // The row that moved into its place, otherwise the Add button.
    this.focusAfterRender(() =>
      index < rows.length ? this.firstField(index) : (this.addButton()?.nativeElement ?? null),
    );
  }

  private firstField(index: number): HTMLElement | null {
    const row = this.host.nativeElement.querySelectorAll('fieldset.bg-row')[index];
    return row?.querySelector<HTMLElement>(FOCUSABLE) ?? null;
  }

  private focusAfterRender(target: () => HTMLElement | null): void {
    afterNextRender(() => target()?.focus(), { injector: this.injector });
  }

  private announce(text: string): void {
    // Cleared first, so the same text twice in a row is read out again.
    this.announcement.set('');
    queueMicrotask(() => this.announcement.set(text));
  }
}
