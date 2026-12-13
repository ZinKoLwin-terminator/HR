import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { SalaryComponent } from '../../../core/models/payroll.models';
import { describeComponent } from '../../../core/utilities/payroll-calc';
import { basisText, moneyText, signedText } from './salary-component-utils';

export interface ComponentSample {
  basic: number;
  gross: number;
  amount: number;
}

export interface SalaryComponentDetailsData {
  component: SalaryComponent;
  /** Names of the salary structures that use it; null when structures cannot be read. */
  structures: string[] | null;
  /** The component worked out on a few sample basic salaries. */
  samples: ComponentSample[];
  currency: string;
  canEdit: boolean;
  canDelete: boolean;
}

/** What the user chose: edit the component, delete it, or nothing (closed). */
export type SalaryComponentDetailsResult = 'edit' | 'delete' | undefined;

/** Read-only summary of a salary component: how it is calculated, examples and where it is used. */
@Component({
  selector: 'app-salary-component-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    @let c = data.component;
    @let earning = c.type === 'Earning';
    <header class="head">
      <span class="tile" [class.tile--deduction]="!earning" aria-hidden="true">
        <mat-icon>{{ earning ? 'add' : 'remove' }}</mat-icon>
      </span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ c.name }}</h2>
        <p class="head__meta">
          <span class="status" [class.status--on]="c.status === 'Active'">{{ c.status }}</span>
          <span>{{ c.code }} · {{ c.type }}</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      @if (inactiveButUsed()) {
        <div class="warning" role="note">
          <mat-icon aria-hidden="true">warning</mat-icon>
          <span>
            Inactive, but still in {{ data.structures?.length }} salary structure{{
              data.structures?.length === 1 ? '' : 's'
            }}. Payroll runs skip it until it is turned on again.
          </span>
        </div>
      }

      <section class="calc" aria-labelledby="sc-calc">
        <p class="section-label" id="sc-calc">Calculation</p>
        <p class="calc__value">{{ headline() }}</p>
        @if (data.structures && !data.structures.length) {
          <p class="calc__note">
            In no salary structure: paid only as pay items, with the amount of each item. The value
            above is not paid by itself.
          </p>
        } @else {
          <ul class="calc__rows" aria-label="Examples">
            @for (s of data.samples; track s.basic) {
              <li>
                <span>{{ basis(s) }}</span>
                <strong [class.minus]="!earning">{{ signed(s.amount) }}</strong>
              </li>
            }
          </ul>
        }
      </section>

      @if (c.description) {
        <p class="description">{{ c.description }}</p>
      }

      @if (data.structures; as names) {
        <section aria-labelledby="sc-used">
          <p class="section-label" id="sc-used">Used in salary structures</p>
          @if (names.length) {
            <ul class="chips">
              @for (name of names; track name) {
                <li class="chip">{{ name }}</li>
              }
            </ul>
          } @else {
            <p class="none">Not used by any salary structure yet.</p>
          }
        </section>
      }
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (canDelete()) {
        <button mat-button type="button" class="delete" (click)="close('delete')">Delete</button>
      }
      <span class="spacer"></span>
      <button mat-stroked-button type="button" (click)="close()">Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" (click)="close('edit')">
          <mat-icon>edit</mat-icon>Edit component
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
      width: 46px;
      height: 46px;
      border-radius: 12px;
      background: var(--plus);
      color: light-dark(#fff, #042f2e);
    }
    .tile--deduction {
      background: var(--minus);
      color: light-dark(#fff, #450a0a);
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 17px;
      font-weight: 700;
      line-height: 24px;
      letter-spacing: -0.01em;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .head__meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 3px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .status {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 1px 8px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 11px;
      font-weight: 600;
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
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 18px 22px !important;
      max-height: 70vh;
    }
    .warning {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: light-dark(#fef3c7, #3f2d0a);
      color: light-dark(#92400e, #fcd34d);
      font-size: 12.5px;
    }
    .warning mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .section-label {
      margin: 0 0 8px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .calc {
      padding: 14px 18px 6px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-lowest);
    }
    .calc .section-label {
      margin-bottom: 2px;
    }
    .calc__value {
      margin: 0 0 8px;
      font-size: 24px;
      font-weight: 800;
      line-height: 32px;
      letter-spacing: -0.01em;
      color: var(--mat-sys-on-surface);
    }
    .calc__note {
      margin: 8px 0 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .calc__rows {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .calc__rows li {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 9px 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .calc__rows strong {
      font-weight: 700;
      white-space: nowrap;
      color: var(--plus);
    }
    .calc__rows strong.minus {
      color: var(--minus);
    }
    .description {
      margin: 0;
      font-size: 13.5px;
      color: var(--mat-sys-on-surface);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .chip {
      padding: 4px 10px;
      border-radius: 999px;
      background: light-dark(#e0ecf7, #1e3a5f);
      color: light-dark(#0b3a66, #cfe3f7);
      font-size: 12.5px;
      font-weight: 600;
    }
    .none {
      margin: 0;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .spacer {
      flex: 1;
    }
    .delete {
      margin-left: -12px;
      color: var(--mat-sys-error);
    }
  `,
})
export class SalaryComponentDetailsDialogComponent {
  protected readonly data = inject<SalaryComponentDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<SalaryComponentDetailsDialogComponent, SalaryComponentDetailsResult>>(
      MatDialogRef,
    );

  /** "MMK 50,000" for a fixed amount, otherwise "5% of gross". */
  protected readonly headline = computed(() => {
    const c = this.data.component;
    return c.calculation === 'Fixed'
      ? moneyText(c.value, this.data.currency)
      : describeComponent(c);
  });

  /** Inactive yet still part of a structure: worth a warning, because payroll will skip it. */
  protected readonly inactiveButUsed = computed(
    () => this.data.component.status !== 'Active' && !!this.data.structures?.length,
  );

  /** Only a component no structure uses can be deleted (the server checks this too). */
  protected readonly canDelete = computed(
    () => this.data.canDelete && this.data.structures !== null && !this.data.structures.length,
  );

  protected basis(sample: ComponentSample): string {
    return basisText(this.data.component, sample.basic, sample.gross);
  }

  protected signed(amount: number): string {
    return signedText(this.data.component.type, moneyText(amount, this.data.currency));
  }

  protected close(result?: SalaryComponentDetailsResult): void {
    this.dialogRef.close(result);
  }
}
