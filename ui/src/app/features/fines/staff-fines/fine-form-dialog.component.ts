import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isAppError } from '../../../core/models/common.models';
import { EmployeeLookupItem } from '../../../core/models/employee.models';
import { Fine, FineInput, FineType } from '../../../core/models/fine.models';
import { FineDataService } from '../../../core/services/data/fine-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { todayIso } from '../../../shared/utilities/date.util';
import { EmployeePickerComponent } from '../../performance-management/shared/employee-picker.component';
import { pickerMessage } from '../../../shared/validators/validation-messages';

export interface FineFormData {
  /** The pending fine to change, or null to add one. */
  fine: Fine | null;
  /** Active manual types (and the fine's own). */
  types: readonly FineType[];
  currency: string;
}

/** Adds or changes a fine HR enters. */
@Component({
  selector: 'app-fine-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatDatepickerModule,
    MatInputModule,
    MatSelectModule,
    EmployeePickerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.fine ? 'Edit fine' : 'Add fine' }}</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="body">
        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }
        @if (data.fine; as f) {
          <p class="who">{{ f.employeeName }} ({{ f.employeeCode }})</p>
        } @else {
          <app-employee-picker
            [(selected)]="employee"
            [error]="employeeError()"
            (picked)="employeeError.set('')"
          />
        }
        <mat-form-field>
          <mat-label>Fine type</mat-label>
          <mat-select formControlName="fineTypeId" (selectionChange)="useDefault($event.value)">
            @for (t of data.types; track t.id) {
              <mat-option [value]="t.id">{{ t.name }}</mat-option>
            }
          </mat-select>
          @if (!data.types.length) {
            <mat-hint>Add a fine type first</mat-hint>
          }
          <mat-error>{{ error('fineTypeId') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Date</mat-label>
          <input
            matInput
            formControlName="date"
            placeholder="dd/mm/yyyy"
            autocomplete="off"
            [matDatepicker]="fineDatePicker"
            [max]="today"
          />
          <mat-datepicker-toggle matIconSuffix [for]="fineDatePicker" />
          <mat-datepicker #fineDatePicker />
          <mat-error>{{ error('date') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Amount ({{ data.currency }})</mat-label>
          <input matInput type="number" min="0" formControlName="amount" />
          <mat-error>{{ error('amount') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Reason</mat-label>
          <textarea matInput rows="2" maxlength="200" formControlName="reason"></textarea>
          <mat-error>{{ error('reason') }}</mat-error>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-stroked-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          {{ data.fine ? 'Save fine' : 'Add fine' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .body {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 8px !important;
    }
    .who {
      margin: 0 0 8px;
      font-weight: 700;
    }
    .form-error {
      margin: 0;
      color: var(--mat-sys-error);
    }
  `,
})
export class FineFormDialogComponent {
  protected readonly data = inject<FineFormData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<FineFormDialogComponent, Fine>>(MatDialogRef);
  private readonly api = inject(FineDataService);
  private readonly fb = inject(FormBuilder);

  protected readonly today = todayIso();
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  protected readonly employeeError = signal('');
  protected readonly employee = signal<EmployeeLookupItem | null>(null);
  protected readonly form = this.fb.group({
    fineTypeId: this.fb.control<number | null>(this.data.fine?.fineTypeId ?? null),
    date: this.fb.nonNullable.control(this.data.fine?.date ?? this.today),
    amount: this.fb.control<number | null>(this.data.fine?.amount ?? null),
    reason: this.fb.nonNullable.control(this.data.fine?.reason ?? ''),
  });

  protected useDefault(typeId: number): void {
    const amount = this.data.types.find((t) => t.id === typeId)?.defaultAmount;
    if (amount && !this.form.controls.amount.dirty) this.form.controls.amount.setValue(amount);
  }

  protected error(name: keyof typeof this.form.controls): string {
    return (
      (this.form.controls[name].getError('server') as string | null) ??
      pickerMessage(this.form.controls[name].errors, 'Date', 'date')
    );
  }

  protected submit(): void {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const input: FineInput = {
      employeeId: this.data.fine?.employeeId ?? this.employee()?.id ?? 0,
      fineTypeId: v.fineTypeId ?? 0,
      date: v.date,
      amount: v.amount ?? 0,
      reason: v.reason,
    };
    this.formError.set('');
    for (const control of Object.values(this.form.controls)) control.setErrors(null);
    if (!this.check(input)) return;
    this.saving.set(true);
    const { fine } = this.data;
    (fine ? this.api.update(fine.id, input) : this.api.create(input)).subscribe({
      next: (saved) => this.ref.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        this.formError.set(errorMessage(error));
        if (isAppError(error)) this.show(error.fieldErrors ?? {});
      },
    });
  }

  /** The same checks as the service, shown together. */
  private check(input: FineInput): boolean {
    const errors: Record<string, string> = {};
    if (!input.employeeId) errors['employeeId'] = 'Choose an employee from the list.';
    if (!input.fineTypeId) errors['fineTypeId'] = 'Choose a fine type.';
    if (!input.date) errors['date'] = 'Choose a date.';
    else if (input.date > this.today) errors['date'] = 'The date cannot be in the future.';
    if (!(input.amount > 0)) errors['amount'] = 'Must be greater than 0.';
    if (!input.reason.trim()) errors['reason'] = 'Give a reason of at most 200 characters.';
    this.show(errors);
    return Object.keys(errors).length === 0;
  }

  private show(errors: Record<string, string>): void {
    this.employeeError.set(errors['employeeId'] ?? '');
    for (const [key, message] of Object.entries(errors)) {
      const control = this.form.get(key);
      control?.setErrors({ server: message });
      control?.markAsTouched();
    }
  }
}
