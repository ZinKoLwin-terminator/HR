import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { OvertimePolicy } from '../../../core/models/overtime-policy.models';
import { AppDatePipe } from '../../../shared/pipes/app-date.pipe';
import { PolicyFact, canRevise } from './overtime-policy-utils';

export interface OvertimePolicyDetailsData {
  policy: OvertimePolicy;
  /** Names of the group, or "Everyone". */
  group: string[];
  /** Rate summary in plain words. */
  rates: string;
  facts: PolicyFact[];
  canEdit: boolean;
}

/** What the user chose, or nothing (closed). */
export type OvertimePolicyDetailsResult = 'edit' | 'revise' | 'end' | 'delete' | undefined;

/** Every rule of an overtime policy in plain words, with what can be done with it. */
@Component({
  selector: 'app-overtime-policy-details-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, AppDatePipe],
  template: `
    @let p = data.policy;
    <header class="head">
      <div class="head__text">
        <h2 mat-dialog-title>{{ p.name }}</h2>
        <p>
          {{ data.group.join(' · ') }} · {{ p.status }} · from {{ p.effectiveFrom | appDate }}
          @if (p.effectiveTo) {
            to {{ p.effectiveTo | appDate }}
          }
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <p class="rates">{{ data.rates }}</p>
      <dl class="facts">
        @for (f of data.facts; track f.label) {
          <div>
            <dt>{{ f.label }}</dt>
            <dd>{{ f.text }}</dd>
          </div>
        }
      </dl>
      @if (p.isUsed) {
        <p class="note">
          <mat-icon aria-hidden="true">lock</mat-icon>
          <span>
            This policy can’t be edited because payslips use it.
            @if (p.lastUsedOn) {
              Last overtime on a payslip: {{ p.lastUsedOn | appDate }}.
            }
            @if (revisable) {
              Revise it from a later date instead.
            }
          </span>
        </p>
      }
      <p class="sample">Sample rules only, not statutory calculations.</p>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (data.canEdit) {
        @if (!p.isUsed) {
          <button mat-button type="button" class="delete" (click)="close('delete')">Delete</button>
        }
        @if (!p.isDefault && p.status !== 'Ended') {
          <button mat-button type="button" (click)="close('end')">End</button>
        }
      }
      <span class="spacer"></span>
      <button mat-stroked-button type="button" (click)="close()">Close</button>
      @if (data.canEdit) {
        @if (!p.isUsed) {
          <button mat-stroked-button type="button" (click)="close('edit')">
            <mat-icon>edit</mat-icon>Edit
          </button>
        }
        @if (revisable) {
          <button mat-flat-button type="button" (click)="close('revise')">
            <mat-icon>update</mat-icon>Revise
          </button>
        }
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host {
      display: block;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 18px 16px 14px 22px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 17px;
      font-weight: 700;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      padding: 18px 22px !important;
      max-height: 70vh;
    }
    .rates {
      margin: 0 0 14px;
      padding: 12px 16px;
      border-radius: var(--app-radius-md);
      background: light-dark(#f0fdfa, #042f2e);
      color: light-dark(#115e59, var(--app-color-accent-light));
      font-size: 15px;
      font-weight: 700;
    }
    .facts {
      margin: 0;
    }
    .facts div {
      display: grid;
      grid-template-columns: 140px minmax(0, 1fr);
      gap: 12px;
      padding: 8px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-size: 13px;
    }
    dt {
      color: var(--mat-sys-on-surface-variant);
    }
    dd {
      margin: 0;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .note {
      display: flex;
      gap: 8px;
      margin: 14px 0 0;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      font-size: 12.5px;
      color: var(--mat-sys-on-surface);
    }
    .note mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .sample {
      margin: 12px 0 0;
      font-size: 11.5px;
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
      color: var(--mat-sys-error);
    }
    @media (max-width: 599.98px) {
      .facts div {
        grid-template-columns: minmax(0, 1fr);
        gap: 2px;
      }
    }
  `,
})
export class OvertimePolicyDetailsDialogComponent {
  protected readonly data = inject<OvertimePolicyDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<OvertimePolicyDetailsDialogComponent, OvertimePolicyDetailsResult>>(
      MatDialogRef,
    );

  protected readonly revisable = canRevise(this.data.policy);

  protected close(result?: OvertimePolicyDetailsResult): void {
    this.dialogRef.close(result);
  }
}
