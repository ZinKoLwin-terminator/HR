import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

export interface PayrollActionData {
  icon: string;
  title: string;
  message: string;
  /** Summary lines: label, value and an optional colour. */
  rows: { label: string; value: string; tone?: 'warn' | 'good' }[];
  confirmText: string;
}

/** Confirms a workflow step (process, approve, mark as paid) with a short summary of the run. */
@Component({
  selector: 'app-payroll-action-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <div class="body">
      <span class="icon" aria-hidden="true"
        ><mat-icon>{{ data.icon }}</mat-icon></span
      >
      <h2 mat-dialog-title>{{ data.title }}</h2>
      <p class="message">{{ data.message }}</p>
      @if (data.rows.length) {
        <dl class="summary">
          @for (r of data.rows; track r.label) {
            <div class="summary__row">
              <dt>{{ r.label }}</dt>
              <dd [class.is-warn]="r.tone === 'warn'" [class.is-good]="r.tone === 'good'">
                {{ r.value }}
              </dd>
            </div>
          }
        </dl>
      }
    </div>
    <footer class="foot">
      <button mat-stroked-button type="button" [mat-dialog-close]="false">Cancel</button>
      <button mat-flat-button type="button" cdkFocusInitial [mat-dialog-close]="true">
        {{ data.confirmText }}
      </button>
    </footer>
  `,
  styles: `
    :host {
      display: block;
      --navy: var(--app-sidebar-bg-solid, var(--app-color-primary));
    }
    .body {
      padding: 22px 24px 18px;
    }
    .icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      margin-bottom: 14px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--navy) 10%, transparent);
      color: var(--navy);
    }
    h2 {
      margin: 0;
      padding: 0;
      font-size: 20px;
      font-weight: 800;
      &::before {
        display: none;
      }
    }
    .message {
      margin: 10px 0 0;
      font-size: 14px;
      line-height: 1.55;
      color: var(--mat-sys-on-surface-variant);
    }
    .summary {
      margin: 14px 0 0;
      padding: 4px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 10px;
      background: var(--mat-sys-surface-container-low);
    }
    .summary__row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 0;
      font-size: 14px;
      & + & {
        border-top: 1px solid var(--mat-sys-outline-variant);
      }
      dt {
        color: var(--mat-sys-on-surface-variant);
      }
      dd {
        margin: 0;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
      .is-warn {
        color: light-dark(#c2410c, #fdba74);
      }
      .is-good {
        color: light-dark(#0f766e, #5eead4);
      }
    }
    .foot {
      display: flex;
      justify-content: flex-end;
      gap: 10px;
      padding: 14px 24px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
  `,
})
export class PayrollActionDialogComponent {
  protected readonly data = inject<PayrollActionData>(MAT_DIALOG_DATA);
}
