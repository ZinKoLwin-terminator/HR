import { Location } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { PayslipOvertimeRow } from '../../../core/models/overtime-policy.models';
import { MyPayslipDataService } from '../../../core/services/data/payroll-data.services';
import { PrintService } from '../../../core/services/print.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PayslipOvertimeComponent } from '../../payroll/payslips/payslip-overtime.component';
import { PayslipSheetComponent } from '../../payroll/payslips/payslip-sheet.component';
import { safeValue } from '../../../shared/utilities/resource-value';

/**
 * One of the signed-in user's own payslips, with the same sheet and "Print payslip" button as the
 * payroll screen. An id that is not the user's own (or not released yet) shows "not found".
 */
@Component({
  selector: 'app-my-payslip-view',
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    EmptyStateComponent,
    PayslipOvertimeComponent,
    PayslipSheetComponent,
  ],
  template: `
    @if (resource.error()) {
      <app-empty-state
        icon="receipt_long"
        title="Payslip not found"
        message="It may not exist, or it is not available to you yet."
      >
        <a mat-flat-button routerLink="/my/payslips">Back to my payslips</a>
      </app-empty-state>
    } @else if (payslip(); as p) {
      <div class="actions no-print">
        <button mat-stroked-button type="button" (click)="back()">
          <mat-icon>arrow_back</mat-icon>Back
        </button>
        <button
          mat-flat-button
          type="button"
          [attr.aria-label]="'Print payslip for ' + p.periodName"
          (click)="print()"
        >
          <mat-icon>print</mat-icon>Print payslip
        </button>
      </div>

      <app-payslip-sheet [payslip]="p" />
      <app-payslip-overtime class="no-print" [rows]="overtime()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading payslip" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .actions {
      display: flex;
      gap: 8px;
      margin-bottom: 16px;
    }
  `,
})
export class MyPayslipViewComponent {
  /** `:id` route parameter. */
  readonly id = input.required<string>();
  private readonly api = inject(MyPayslipDataService);
  private readonly location = inject(Location);
  private readonly printer = inject(PrintService);

  protected readonly resource = rxResource({
    params: () => ({ id: Number(this.id()) }),
    stream: ({ params }) => this.api.getById(params.id),
  });
  protected readonly payslip = computed(() => safeValue(this.resource) ?? null);

  /** An extra: it falls back to nothing on its own. */
  private readonly overtimeRows = rxResource({
    params: () => this.payslip()?.id,
    stream: ({ params }) =>
      this.api.overtime(params).pipe(catchError(() => of([] as PayslipOvertimeRow[]))),
  });
  protected readonly overtime = computed(() => safeValue(this.overtimeRows) ?? []);

  protected back(): void {
    this.location.back();
  }

  protected print(): void {
    this.printer.print();
  }
}
