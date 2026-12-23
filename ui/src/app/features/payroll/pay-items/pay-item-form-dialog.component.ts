import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MonthPickerDirective } from '../../../shared/forms/month-picker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { isAppError } from '../../../core/models/common.models';
import { EmployeeLookupItem } from '../../../core/models/employee.models';
import {
  PAY_ITEM_MAX_AMOUNT,
  PAY_ITEM_NOTE_MAX_LENGTH,
  PayItem,
  PayItemInput,
  SalaryComponent,
} from '../../../core/models/payroll.models';
import { PayItemDataService } from '../../../core/services/data/payroll-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { round2 } from '../../../core/utilities/payroll-calc';
import { EmployeePickerComponent } from '../../performance-management/shared/employee-picker.component';
import { pickerMessage } from '../../../shared/validators/validation-messages';

export interface PayItemFormData {
  /** The item to change, or null to add one. */
  item: PayItem | null;
  /** Name and code of the item's employee (edit only). */
  employeeLabel: string;
  /** yyyy-MM the form starts with. */
  month: string;
  /** Active components (and the item's own). */
  components: readonly SalaryComponent[];
  currency: string;
}

/** Adds or changes a monthly pay item. The employee of an item cannot change. */
@Component({
  selector: 'app-pay-item-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatDatepickerModule,
    MonthPickerDirective,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    EmployeePickerComponent,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.item ? 'Edit pay item' : 'Add pay item' }}</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content class="body">
        @if (formError()) {
          <p class="form-error" role="alert">{{ formError() }}</p>
        }
        @if (data.item) {
          <p class="who">{{ data.employeeLabel }}</p>
          @if (data.item.source === 'AttendanceBonus') {
            <p class="generated" role="note">
              Made by the attendance bonus ({{ data.item.countedDays }} day(s) counted). Saving
              makes it an item entered by HR: generating again will leave it as it is.
            </p>
          }
        } @else {
          <app-employee-picker
            [(selected)]="employee"
            [error]="employeeError()"
            (picked)="employeeError.set('')"
          />
        }
        <mat-form-field>
          <mat-label>Month</mat-label>
          <input
            matInput
            formControlName="month"
            placeholder="mm/yyyy"
            autocomplete="off"
            appMonthPicker
            [matDatepicker]="itemMonthPicker"
          />
          <mat-datepicker-toggle matIconSuffix [for]="itemMonthPicker" />
          <mat-datepicker #itemMonthPicker appMonthPicker />
          <mat-error>{{ error('month') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Component</mat-label>
          <mat-select formControlName="componentId">
            @for (c of data.components; track c.id) {
              <mat-option [value]="c.id">{{ c.name }} ({{ c.code }}) · {{ c.type }}</mat-option>
            }
          </mat-select>
          @if (type(); as t) {
            <mat-hint>{{
              t === 'Earning' ? 'Earning: added to gross pay.' : 'Deduction: taken off net pay.'
            }}</mat-hint>
          } @else if (!data.components.length) {
            <mat-hint>Add an active salary component first</mat-hint>
          }
          <mat-error>{{ error('componentId') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Amount ({{ data.currency }})</mat-label>
          <input matInput type="number" min="0" step="0.01" formControlName="amount" />
          <mat-hint>As entered: not prorated or capped. One item per component and month.</mat-hint>
          <mat-error>{{ error('amount') }}</mat-error>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Note (internal)</mat-label>
          <textarea matInput rows="2" [maxlength]="noteMax" formControlName="note"></textarea>
          <mat-hint>Never printed on the payslip.</mat-hint>
          <mat-error>{{ error('note') }}</mat-error>
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-stroked-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">
          {{ data.item ? 'Save item' : 'Add item' }}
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
    .generated {
      margin: 0 0 8px;
      color: var(--mat-sys-on-surface-variant);
    }
    .form-error {
      margin: 0;
      color: var(--mat-sys-error);
    }
  `,
})
export class PayItemFormDialogComponent {
  protected readonly data = inject<PayItemFormData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<PayItemFormDialogComponent, PayItem>>(MatDialogRef);
  private readonly api = inject(PayItemDataService);
  private readonly fb = inject(FormBuilder);

  protected readonly noteMax = PAY_ITEM_NOTE_MAX_LENGTH;
  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  protected readonly employeeError = signal('');
  protected readonly employee = signal<EmployeeLookupItem | null>(null);
  protected readonly form = this.fb.group({
    month: this.fb.nonNullable.control(
      this.data.item
        ? `${this.data.item.year}-${String(this.data.item.month).padStart(2, '0')}`
        : this.data.month,
    ),
    componentId: this.fb.control<number | null>(this.data.item?.componentId ?? null),
    amount: this.fb.control<number | null>(this.data.item?.amount ?? null),
    note: this.fb.nonNullable.control(this.data.item?.note ?? ''),
  });

  private readonly componentId = toSignal(this.form.controls.componentId.valueChanges, {
    initialValue: this.form.controls.componentId.value,
  });
  protected readonly type = computed(
    () => this.data.components.find((c) => c.id === this.componentId())?.type ?? null,
  );

  protected error(name: keyof typeof this.form.controls): string {
    return (
      (this.form.controls[name].getError('server') as string | null) ??
      pickerMessage(this.form.controls[name].errors, 'Month', 'month')
    );
  }

  protected submit(): void {
    if (this.saving()) return;
    const v = this.form.getRawValue();
    const [year, month] = v.month.split('-').map(Number);
    const input: PayItemInput = {
      employeeId: this.data.item?.employeeId ?? this.employee()?.id ?? 0,
      year: year || 0,
      month: month || 0,
      componentId: v.componentId ?? 0,
      amount: v.amount ?? 0,
      note: v.note.trim(),
    };
    this.formError.set('');
    for (const control of Object.values(this.form.controls)) control.setErrors(null);
    if (!this.check(input)) return;
    this.saving.set(true);
    const { item } = this.data;
    (item ? this.api.update(item.id, input) : this.api.create(input)).subscribe({
      next: (saved) => this.ref.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        this.formError.set(errorMessage(error));
        if (isAppError(error)) this.show(error.fieldErrors ?? {});
      },
    });
  }

  /** The same field checks as the service, shown together. */
  private check(input: PayItemInput): boolean {
    const errors: Record<string, string> = {};
    if (!input.employeeId) errors['employeeId'] = 'Choose an employee from the list.';
    if (!input.year || !input.month) errors['month'] = 'Choose a month.';
    if (!input.componentId) errors['componentId'] = 'Choose a component.';
    if (!(input.amount > 0) || input.amount > PAY_ITEM_MAX_AMOUNT) {
      errors['amount'] = 'Enter an amount greater than 0 and at most 1,000,000,000.';
    } else if (round2(input.amount) !== input.amount) {
      errors['amount'] = 'Use at most 2 decimals.';
    }
    this.show(errors);
    return Object.keys(errors).length === 0;
  }

  private show(errors: Record<string, string>): void {
    this.employeeError.set(errors['employeeId'] ?? '');
    for (const [key, message] of Object.entries(errors)) {
      const control = this.form.get(key === 'year' ? 'month' : key);
      control?.setErrors({ server: message });
      control?.markAsTouched();
    }
  }
}
