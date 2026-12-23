import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { isAppError } from '../../../core/models/common.models';
import { OvertimePolicy } from '../../../core/models/overtime-policy.models';
import { OvertimePolicyDataService } from '../../../core/services/data/overtime-policy-data.service';
import { FieldErrorComponent } from '../../../shared/components/field-error/field-error.component';
import { endOfMonth, todayIso } from '../../../shared/utilities/date.util';

export interface OvertimePolicyEndData {
  policy: OvertimePolicy;
}

/** Asks for the last day of a policy and ends it. */
@Component({
  selector: 'app-overtime-policy-end-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatDatepickerModule,
    MatInputModule,
    FieldErrorComponent,
  ],
  template: `
    <h2 mat-dialog-title>End overtime policy?</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <p>
          From the day after, the employees of “{{ data.policy.name }}” follow the next policy that
          fits them.
        </p>
        <mat-form-field class="field">
          <mat-label>End date (last day)</mat-label>
          <input
            matInput
            required
            formControlName="lastDay"
            placeholder="dd/mm/yyyy"
            autocomplete="off"
            [matDatepicker]="lastDayPicker"
            [min]="data.policy.lastUsedOn ?? data.policy.effectiveFrom"
          />
          <mat-datepicker-toggle matIconSuffix [for]="lastDayPicker" />
          <mat-datepicker #lastDayPicker />
          @if (data.policy.lastUsedOn; as used) {
            <mat-hint>Not before {{ used }}, the last overtime on a payslip.</mat-hint>
          }
          <mat-error><app-field-error [control]="lastDay" label="End date" /></mat-error>
        </mat-form-field>
        @if (formError()) {
          <p class="error" role="alert">{{ formError() }}</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close [disabled]="saving()">Cancel</button>
        <button mat-flat-button type="submit" [disabled]="saving()">End policy</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .field {
      width: 100%;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class OvertimePolicyEndDialogComponent {
  protected readonly data = inject<OvertimePolicyEndData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<OvertimePolicyEndDialogComponent, OvertimePolicy>>(MatDialogRef);
  private readonly api = inject(OvertimePolicyDataService);

  protected readonly saving = signal(false);
  protected readonly formError = signal('');
  protected readonly lastDay = new FormControl(this.suggestedDay(), {
    nonNullable: true,
    validators: [Validators.required],
  });
  protected readonly form = new FormGroup({ lastDay: this.lastDay });

  /** The end of this month, inside the days the policy may end on. */
  private suggestedDay(): string {
    const { effectiveFrom, effectiveTo, lastUsedOn } = this.data.policy;
    const day = [endOfMonth(todayIso()), effectiveFrom, lastUsedOn ?? ''].sort().at(-1)!;
    return effectiveTo !== null && day > effectiveTo ? effectiveTo : day;
  }

  protected submit(): void {
    this.lastDay.markAsTouched();
    this.lastDay.updateValueAndValidity();
    if (this.saving() || this.lastDay.invalid) return;
    this.saving.set(true);
    this.formError.set('');
    const { id, rowVersion } = this.data.policy;
    this.api.end(id, this.lastDay.value, rowVersion).subscribe({
      next: (saved) => this.dialogRef.close(saved),
      error: (error: unknown) => {
        this.saving.set(false);
        const field = isAppError(error) ? error.fieldErrors?.['effectiveTo'] : undefined;
        if (field) this.lastDay.setErrors({ server: field });
        else {
          this.formError.set(
            isAppError(error) ? error.message : 'The policy could not be ended. Please try again.',
          );
        }
      },
    });
  }
}
