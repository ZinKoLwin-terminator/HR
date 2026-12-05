import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { FineGenerationAction } from '../../../core/models/fine.models';
import { FineDataService } from '../../../core/services/data/fine-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { safeValue } from '../../../shared/utilities/resource-value';

export interface GenerateFinesData {
  /** yyyy-MM */
  month: string;
  currency: string;
}

const HINTS: Record<FineGenerationAction, string> = {
  New: 'New',
  Updated: 'Updated',
  Unchanged: 'Unchanged',
  Removed: 'Removed: no longer late',
  Differs: 'Already decided: reopen it to update',
  Free: 'Free day',
  Preview: 'Preview only',
};

/** Shows the attendance fines of a month first; nothing is kept until it is confirmed. */
@Component({
  selector: 'app-generate-fines-dialog',
  imports: [MatDialogModule, MatButtonModule, MatProgressBarModule, RouterLink],
  template: `
    <h2 mat-dialog-title>Generate attendance fines · {{ data.month }}</h2>
    <mat-dialog-content>
      @if (preview.error()) {
        <p class="error" role="alert">{{ loadError() }}</p>
      } @else if (preview.hasValue()) {
        @if (rows().length) {
          <p class="lead">
            {{ changes() }} change{{ changes() === 1 ? '' : 's' }} of {{ rows().length }} late day{{
              rows().length === 1 ? '' : 's'
            }}. Fines start as Pending; payroll deducts them only after approval.
          </p>
          <div class="table-wrap">
            <table aria-label="Attendance fines to generate">
              <thead>
                <tr>
                  <th scope="col">Employee</th>
                  <th scope="col">Date</th>
                  <th scope="col" class="num">Late</th>
                  <th scope="col" class="num">Fine ({{ data.currency }})</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                @for (r of rows(); track r.employeeId + r.date) {
                  <tr>
                    <td>
                      {{ r.employeeName }} <span class="sub">{{ r.employeeCode }}</span>
                    </td>
                    <td>{{ r.date }}</td>
                    <td class="num">{{ r.lateMinutes ? r.lateMinutes + ' min' : '—' }}</td>
                    <td class="num">
                      {{ money(r.amount) }} <span class="sub">{{ r.ruleText }}</span>
                    </td>
                    <td>
                      {{ hints[r.action] }}
                      @if (r.disputed) {
                        <span class="sub">Adjustment undecided</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="lead">
            No late days to fine. Check that the
            <a routerLink="/fines/attendance-policy" mat-dialog-close>attendance policy</a> is On or
            Preview and effective in this month.
          </p>
        }
        @for (n of preview.value().notes; track n) {
          <p class="sub">{{ n }}</p>
        }
      } @else {
        <mat-progress-bar mode="indeterminate" aria-label="Working out fines" />
      }
      @if (saveError()) {
        <p class="error" role="alert">{{ saveError() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-stroked-button type="button" mat-dialog-close>Cancel</button>
      <button mat-flat-button type="button" [disabled]="!changes() || saving()" (click)="save()">
        Save fines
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
export class GenerateFinesDialogComponent {
  protected readonly data = inject<GenerateFinesData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<GenerateFinesDialogComponent, number>>(MatDialogRef);
  private readonly api = inject(FineDataService);
  private readonly period = this.data.month.split('-').map(Number) as [number, number];

  protected readonly hints = HINTS;
  protected readonly saving = signal(false);
  protected readonly saveError = signal('');
  protected readonly preview = rxResource({
    stream: () => this.api.generate(...this.period, false),
  });
  protected readonly rows = computed(() => safeValue(this.preview)?.rows ?? []);
  protected readonly changes = computed(
    () => this.rows().filter((r) => ['New', 'Updated', 'Removed'].includes(r.action)).length,
  );
  protected readonly loadError = computed(() =>
    this.preview.error() ? errorMessage(this.preview.error()) : '',
  );

  protected money(value: number): string {
    return value.toLocaleString('en-US');
  }

  protected save(): void {
    this.saving.set(true);
    this.api.generate(...this.period, true).subscribe({
      next: () => this.ref.close(this.changes()),
      error: (error: unknown) => {
        this.saving.set(false);
        this.saveError.set(errorMessage(error));
      },
    });
  }
}
