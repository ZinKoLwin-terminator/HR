import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { AttendanceBonusAction } from '../../../core/models/payroll.models';
import { PayItemDataService } from '../../../core/services/data/payroll-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

export interface GenerateAttendanceBonusData {
  /** yyyy-MM */
  month: string;
  currency: string;
}

const HINTS: Record<AttendanceBonusAction, string> = {
  New: 'New',
  Updated: 'Updated',
  Removed: 'Removed: no bonus now',
  Unchanged: 'Unchanged',
  KeptManual: 'Kept: entered by HR',
  Excluded: 'Excluded job grade',
  Own: 'Your own: not changed',
};

/** What saving changes: the generated items that are added, changed or removed. */
const CHANGES: readonly AttendanceBonusAction[] = ['New', 'Updated', 'Removed'];

/**
 * Shows the attendance bonus of a month first (the days counted per employee); nothing is kept
 * until it is saved. Closes with the number of changes saved.
 */
@Component({
  selector: 'app-generate-attendance-bonus-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatProgressBarModule,
    RouterLink,
    StatusBadgeComponent,
  ],
  template: `
    <h2 mat-dialog-title>Generate attendance bonus · {{ data.month }}</h2>
    <mat-dialog-content>
      @if (preview.error()) {
        <p class="error" role="alert">{{ loadError() }}</p>
      } @else if (preview.hasValue()) {
        @if (rows().length) {
          <p class="lead">
            {{ changes() }} change{{ changes() === 1 ? '' : 's' }} for
            {{ rows().length }} employee{{ rows().length === 1 ? '' : 's' }}. Days counted: approved
            leave, absence and days before joining or after leaving. Items HR entered or changed are
            kept as they are.
            @if (provisional()) {
              <app-status-badge status="Provisional" tone="warning" />
            }
          </p>
          <div class="table-wrap">
            <table aria-label="Attendance bonus to generate">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col" class="num">Leave</th>
                  <th scope="col" class="num">Absent</th>
                  <th scope="col" class="num">Not employed</th>
                  <th scope="col" class="num">Days</th>
                  <th scope="col" class="num">Bonus ({{ data.currency }})</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.employeeId) {
                  <tr>
                    <td>
                      {{ r.name }} <span class="sub">{{ r.code }}</span>
                    </td>
                    <td class="num">{{ r.leave }}</td>
                    <td class="num">{{ r.absent }}</td>
                    <td class="num">{{ r.notEmployed }}</td>
                    <td class="num">{{ r.count }}</td>
                    <td class="num">{{ money(r.amount) }}</td>
                    <td>
                      {{ hints[r.action] }}
                      @if (r.disputed) {
                        <app-status-badge status="Disputed" tone="danger" />
                        <span class="sub">A leave request or adjustment is undecided</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="lead">
            Nobody to pay. Check that an
            <a routerLink="/payroll/attendance-bonus" mat-dialog-close>attendance bonus rule</a> is
            active and effective in this month.
          </p>
        }
        @for (n of notes(); track n) {
          <p class="sub">{{ n }}</p>
        }
      } @else {
        <mat-progress-bar mode="indeterminate" aria-label="Working out the attendance bonus" />
      }
      @if (saveError()) {
        <p class="error" role="alert">{{ saveError() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-stroked-button type="button" mat-dialog-close>Cancel</button>
      <button mat-flat-button type="button" [disabled]="!canSave() || saving()" (click)="save()">
        Save bonus
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .lead {
      margin: 0 0 12px;
    }
    .error {
      color: var(--mat-sys-error);
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      padding: 6px 10px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .sub {
      display: block;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class GenerateAttendanceBonusDialogComponent {
  protected readonly data = inject<GenerateAttendanceBonusData>(MAT_DIALOG_DATA);
  private readonly ref =
    inject<MatDialogRef<GenerateAttendanceBonusDialogComponent, number>>(MatDialogRef);
  private readonly api = inject(PayItemDataService);
  private readonly period = this.data.month.split('-').map(Number) as [number, number];

  protected readonly hints = HINTS;
  protected readonly saving = signal(false);
  protected readonly saveError = signal('');
  protected readonly preview = rxResource({
    stream: () => this.api.generateAttendanceBonus(...this.period, false),
  });
  protected readonly rows = computed(() => safeValue(this.preview)?.rows ?? []);
  protected readonly notes = computed(() => safeValue(this.preview)?.notes ?? []);
  protected readonly provisional = computed(() => safeValue(this.preview)?.provisional ?? false);
  protected readonly changes = computed(
    () => this.rows().filter((r) => CHANGES.includes(r.action)).length,
  );
  /** Excluded rows may still remove a generated item, so they allow a save too. */
  protected readonly canSave = computed(
    () => this.changes() > 0 || this.rows().some((r) => r.action === 'Excluded'),
  );
  protected readonly loadError = computed(() =>
    this.preview.error() ? errorMessage(this.preview.error()) : '',
  );

  protected money(value: number): string {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  protected save(): void {
    this.saving.set(true);
    this.saveError.set('');
    this.api.generateAttendanceBonus(...this.period, true).subscribe({
      next: () => this.ref.close(this.changes()),
      error: (error: unknown) => {
        this.saving.set(false);
        this.saveError.set(errorMessage(error));
      },
    });
  }
}
