import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { EmploymentType } from '../../../core/models/employee.models';
import { EmployeeLeaveBalances, LeaveBalance, LeaveType } from '../../../core/models/leave.models';
import { JobGradeRef } from '../../../core/models/organization.models';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { days, firstWord, isLowBalance, orderBalances, usageBar } from './leave-balance-utils';

export interface LeaveBalanceDetailsData {
  row: EmployeeLeaveBalances;
  year: number;
  /** Leave types, for the order, carry forward and defaults. */
  types: readonly LeaveType[];
  /** Null when the employee record is not readable. */
  grade: JobGradeRef | null;
  employmentType: EmploymentType | null;
  /** Where each entitlement comes from, by leave type id (missing when not known). */
  sources: ReadonlyMap<number, string>;
  /** Show "Apply for leave". */
  canApply: boolean;
}

/** What the user chose; the page opens it. */
export type LeaveBalanceDetailsResult = 'applications' | 'apply' | undefined;

interface Card {
  balance: LeaveBalance;
  low: boolean;
  bar: { taken: number; pending: number };
  carryForward: number | null;
  source: string | null;
}

/** One employee's balances for a year: a card per leave type with where its days come from. */
@Component({
  selector: 'app-leave-balance-details-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, AvatarComponent],
  templateUrl: './leave-balance-details-dialog.component.html',
  styleUrl: './leave-balance-details-dialog.component.scss',
})
export class LeaveBalanceDetailsDialogComponent {
  protected readonly data = inject<LeaveBalanceDetailsData>(MAT_DIALOG_DATA);
  private readonly ref =
    inject<MatDialogRef<LeaveBalanceDetailsDialogComponent, LeaveBalanceDetailsResult>>(
      MatDialogRef,
    );

  protected readonly days = days;
  protected readonly row = this.data.row;
  protected readonly firstName = firstWord(this.row.employeeName);

  /** "EMP004 · Finance & Accounts · G6 · Manager · Full-time · 2026". */
  protected readonly meta = [
    this.row.employeeCode,
    this.row.departmentName,
    this.data.grade ? `${this.data.grade.code} · ${this.data.grade.name}` : null,
    this.data.employmentType,
    String(this.data.year),
  ]
    .filter(Boolean)
    .join(' · ');

  protected readonly cards: Card[] = (() => {
    const types = new Map(this.data.types.map((t) => [t.id, t]));
    return orderBalances(this.row.balances, this.data.types).map((b) => {
      const type = types.get(b.leaveTypeId);
      return {
        balance: b,
        low: isLowBalance(b),
        bar: usageBar(b),
        carryForward:
          type?.carryForward && type.maxCarryForwardDays > 0 ? type.maxCarryForwardDays : null,
        source: this.data.sources.get(b.leaveTypeId) ?? null,
      };
    });
  })();

  protected close(result?: LeaveBalanceDetailsResult): void {
    this.ref.close(result);
  }
}
