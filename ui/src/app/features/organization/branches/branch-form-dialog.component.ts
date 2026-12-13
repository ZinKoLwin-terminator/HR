import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { startWith } from 'rxjs';
import { isAppError } from '../../../core/models/common.models';
import { Branch, BranchType } from '../../../core/models/organization.models';
import { BranchDataService } from '../../../core/services/data/organization-data.services';
import { FieldConfig, FieldOption, FormValues } from '../../../shared/components/crud/crud.models';
import { FormFieldComponent } from '../../../shared/components/form-field/form-field.component';
import { LocationPickerComponent } from '../../../shared/components/location-picker/location-picker.component';
import {
  FieldFormGroup,
  buildFormGroup,
  normalizeValues,
  wireAdaptiveFields,
} from '../../../shared/forms/form-builder';
import { EmployeeRef } from '../organization-lookups';
import {
  BRANCH_FORM_SECTIONS,
  BRANCH_TYPES,
  branchDetailFields,
  geofenceValues,
} from './branch-fields';

export interface BranchFormDialogData {
  /** The company the branch belongs to (fixed: the dialog is opened from that company). */
  company: { id: number; code: string; name: string; initials: string };
  /** The branch being edited; absent when adding. */
  branch?: Branch;
  employees: readonly EmployeeRef[];
  canPickPeople: boolean;
  /** Codes of every existing branch (upper case), to flag a duplicate before saving. */
  usedCodes: ReadonlySet<string>;
}

/** Add / edit a branch of one company: grouped sections, type chips and an Active switch. */
@Component({
  selector: 'app-branch-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSlideToggleModule,
    FormFieldComponent,
    LocationPickerComponent,
  ],
  templateUrl: './branch-form-dialog.component.html',
  styleUrl: './branch-form-dialog.component.scss',
})
export class BranchFormDialogComponent {
  protected readonly data = inject<BranchFormDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<BranchFormDialogComponent, Branch>>(MatDialogRef);
  private readonly service = inject(BranchDataService);

  protected readonly isEdit = !!this.data.branch;
  protected readonly types = BRANCH_TYPES;
  protected readonly fields: FieldConfig[];
  protected readonly sections;
  protected readonly form: FieldFormGroup;
  protected readonly type = new FormControl<BranchType>(this.data.branch?.type ?? 'Branch', {
    nonNullable: true,
  });
  protected readonly active = new FormControl<boolean>(
    (this.data.branch?.status ?? 'Active') === 'Active',
    { nonNullable: true },
  );

  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  /** Errors are shown only after the first Create / Save attempt. */
  protected readonly submitted = signal(false);
  private readonly values;

  constructor() {
    const usedCodes = this.isEdit
      ? new Set([...this.data.usedCodes].filter((c) => c !== this.data.branch?.code.toUpperCase()))
      : this.data.usedCodes;
    this.fields = branchDetailFields(this.data.employees, this.data.canPickPeople, usedCodes).map(
      (f) =>
        this.isEdit && f.lockedOnEdit ? { ...f, hint: "Can't be changed after creation." } : f,
    );
    const byKey = new Map(this.fields.map((f) => [f.key, f]));
    this.sections = BRANCH_FORM_SECTIONS.map((s) => ({
      title: s.title,
      fields: s.keys.map((k) => byKey.get(k)!),
      withMap: s.keys.includes('latitude'),
    }));
    const initial: FormValues = this.data.branch
      ? { ...(this.data.branch as unknown as FormValues), ...geofenceValues(this.data.branch) }
      : { country: 'Myanmar', managerEmployeeId: null, ...geofenceValues() };
    const locked = new Set(this.isEdit ? ['code'] : []);
    this.form = buildFormGroup(this.fields, initial, { disabledKeys: locked });
    wireAdaptiveFields(this.fields, this.form, locked);
    this.values = toSignal(this.form.valueChanges.pipe(startWith(null)), { initialValue: null });
    this.form.valueChanges.subscribe(() => {
      if (this.formError() && !this.saving()) this.formError.set('');
    });
  }

  /** Number of fields with an error (after the first submit). */
  protected readonly invalidCount = computed(() => {
    this.values();
    if (!this.submitted()) return 0;
    return Object.values(this.form.controls).filter((c) => c.invalid).length;
  });

  protected optionsFor(field: FieldConfig): FieldOption[] {
    this.values();
    return (
      field.options?.(this.form.getRawValue() as FormValues, {
        id: this.data.branch?.id ?? null,
      }) ?? []
    );
  }

  protected control(field: FieldConfig): AbstractControl {
    return this.form.controls[field.key];
  }

  protected submit(): void {
    if (this.saving()) return;
    this.submitted.set(true);
    this.formError.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      queueMicrotask(() =>
        document
          .querySelector<HTMLElement>(
            '.branch-form .mat-form-field-invalid input, .branch-form .mat-form-field-invalid .mat-mdc-select',
          )
          ?.focus(),
      );
      return;
    }
    this.saving.set(true);
    const values = {
      ...normalizeValues(this.fields, this.form.getRawValue() as FormValues),
      companyId: this.data.company.id,
      type: this.type.value,
      status: this.active.value ? 'Active' : 'Inactive',
    };
    const request = this.data.branch
      ? this.service.update(this.data.branch.id, values as Partial<Branch>)
      : this.service.create(values as unknown as Omit<Branch, 'id'>);
    request.subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        if (isAppError(error)) {
          this.formError.set(error.message);
          for (const [key, message] of Object.entries(error.fieldErrors ?? {})) {
            const control = this.form.controls[key];
            control?.setErrors({ server: message });
            control?.markAsTouched();
          }
        } else {
          this.formError.set('The branch could not be saved. Please try again.');
        }
      },
    });
  }
}
