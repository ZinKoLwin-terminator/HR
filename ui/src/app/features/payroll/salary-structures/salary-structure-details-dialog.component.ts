import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import {
  SalaryComponent,
  SalaryStructure,
  SalaryStructureSummary,
} from '../../../core/models/payroll.models';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { changedOnText, employeesText } from './salary-structure-utils';
import { StructurePayPreviewComponent } from './structure-pay-preview.component';

export interface SalaryStructureDetailsData {
  structure: SalaryStructure;
  /** The structure's components, in display order. */
  components: SalaryComponent[];
  summary: SalaryStructureSummary;
  /** Names of the employees in `summary.employeeIds` the user may see. */
  names: ReadonlyMap<number, string>;
  basic: number;
  currency: string;
  canEdit: boolean;
  /** Offered only while nobody is on the structure (the server also refuses one with any assignment). */
  canDelete: boolean;
}

/** `edit` and `delete` ask the page to open the form or confirm the delete. */
export type SalaryStructureDetailsResult = 'edit' | 'delete' | undefined;

/** A structure at a glance: counts, who gets it, who is on it, last change and a pay preview. */
@Component({
  selector: 'app-salary-structure-details-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    RouterLink,
    AvatarComponent,
    StructurePayPreviewComponent,
  ],
  template: `
    @let s = data.structure;
    @let sum = data.summary;
    <header class="head">
      <span class="tile" aria-hidden="true">{{ s.code }}</span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ s.name }}</h2>
        <p>
          <span class="status" [class.status--on]="s.status === 'Active'">{{ s.status }}</span>
          {{ employees(sum.employeeCount) }}
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <div class="info">
        <dl class="stats">
          <div class="stat">
            <dt>Employees</dt>
            <dd>{{ sum.employeeCount }}</dd>
          </div>
          <div class="stat">
            <dt>Earnings</dt>
            <dd class="plus">{{ earnings() }}</dd>
          </div>
          <div class="stat">
            <dt>Deductions</dt>
            <dd class="minus">{{ deductions() }}</dd>
          </div>
        </dl>

        <h3 class="label">Who gets it</h3>
        <p class="text">{{ s.description || 'Not described yet.' }}</p>

        @if (sum.employeeCount) {
          <div class="people">
            <span class="stack" aria-hidden="true">
              @for (id of sum.employeeIds; track id) {
                <app-avatar [name]="nameOf(id)" [size]="28" />
              }
              @if (sum.employeeCount > sum.employeeIds.length) {
                <span class="more">+{{ sum.employeeCount - sum.employeeIds.length }}</span>
              }
            </span>
            <span>{{ employees(sum.employeeCount) }} on this structure</span>
          </div>
          <a class="link" routerLink="/payroll/employee-salaries" mat-dialog-close>
            See employee salaries <mat-icon aria-hidden="true">chevron_right</mat-icon>
          </a>
        }

        @if (changed()) {
          <h3 class="label">Last changed</h3>
          <p class="text">{{ changed() }}</p>
        }
      </div>

      <app-structure-pay-preview
        class="preview"
        [components]="data.components"
        [currency]="data.currency"
        [(basic)]="basic"
      />
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (data.canDelete) {
        <button mat-button type="button" class="danger" [mat-dialog-close]="'delete'">
          Delete
        </button>
      }
      <span class="spacer"></span>
      <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" [mat-dialog-close]="'edit'">
          <mat-icon>edit</mat-icon>Edit structure
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host {
      display: block;
      --plus: light-dark(#0f766e, #5eead4);
      --minus: light-dark(#c62828, #fca5a5);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 18px 16px 14px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .tile {
      display: grid;
      place-items: center;
      flex: none;
      min-width: 52px;
      height: 52px;
      padding: 0 6px;
      box-sizing: border-box;
      border-radius: 12px;
      background: var(--app-sidebar-bg-solid, var(--app-color-primary));
      color: #fff;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.02em;
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 4px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 18px;
      font-weight: 800;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .status {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 9px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 12px;
      font-weight: 700;
    }
    .status::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .status--on {
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      gap: 20px;
      padding: 20px 22px !important;
      max-height: 72vh;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 0 0 18px;
    }
    .stat {
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface-container-low);
    }
    .stat dt {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stat dd {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .plus {
      color: var(--plus) !important;
    }
    .minus {
      color: var(--minus) !important;
    }
    .label {
      margin: 0 0 4px;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .text {
      margin: 0 0 14px;
      font-size: 14px;
      color: var(--mat-sys-on-surface);
    }
    .people {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 6px;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stack {
      display: inline-flex;
    }
    .stack > * + * {
      margin-left: -7px;
    }
    .stack app-avatar,
    .more {
      border-radius: 50%;
      box-shadow: 0 0 0 2px var(--mat-sys-surface);
    }
    .more {
      display: inline-grid;
      place-items: center;
      min-width: 28px;
      height: 28px;
      padding: 0 4px;
      box-sizing: border-box;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 10.5px;
      font-weight: 800;
    }
    .link {
      display: inline-flex;
      align-items: center;
      margin-bottom: 16px;
      font-size: 13px;
      font-weight: 700;
      color: var(--app-color-primary);
      text-decoration: none;
    }
    .link:hover {
      text-decoration: underline;
    }
    .link mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .danger {
      color: var(--mat-sys-error);
    }
    .spacer {
      flex: 1;
    }
    @media (max-width: 759.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class SalaryStructureDetailsDialogComponent {
  protected readonly data = inject<SalaryStructureDetailsData>(MAT_DIALOG_DATA);

  protected readonly basic = signal(this.data.basic);

  protected readonly earnings = computed(
    () => this.data.components.filter((c) => c.type === 'Earning').length,
  );
  protected readonly deductions = computed(
    () => this.data.components.filter((c) => c.type === 'Deduction').length,
  );

  /** "12 Sep 2026 by Administrator", the date alone, or empty when unknown. */
  protected readonly changed = computed(() => {
    const on = changedOnText(this.data.structure.modifiedAt);
    const by = this.data.summary.modifiedBy;
    return on && by ? `${on} by ${by}` : on;
  });

  protected employees(count: number): string {
    return employeesText(count);
  }

  /** The employee's name, or a neutral placeholder when the user may not see it. */
  protected nameOf(id: number): string {
    return this.data.names.get(id) ?? 'Employee';
  }
}
