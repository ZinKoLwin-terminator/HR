import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { LeavePolicy, LeaveType } from '../../../core/models/leave.models';
import { contrastText } from '../leave-types/leave-type-utils';
import { daysText, isBasePolicy, monthlyDays, serviceText } from './leave-policy-utils';

export interface LeavePolicyDetailsData {
  policy: LeavePolicy;
  type: LeaveType;
  /** "G7 · Senior Manager", or null for all grades. */
  grade: string | null;
  /** Employees this policy decides leave for today; null when unknown or inactive. */
  employees: number | null;
  /** Active, more specific policies that win over this one for some employees. */
  overriddenBy: LeavePolicy[];
  /** Active, less specific policies this one wins over. */
  overrides: LeavePolicy[];
  canEdit: boolean;
  canDelete: boolean;
}

/** What the user chose: edit the policy, delete it, or nothing (closed). */
export type LeavePolicyDetailsResult = 'edit' | 'delete' | undefined;

/** Read-only summary of a leave policy: days against the default, who it covers, accrual. */
@Component({
  selector: 'app-leave-policy-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    @let p = data.policy;
    @let t = data.type;
    <header class="head">
      <span
        class="tile"
        [style.background]="t.color"
        [style.color]="textColor()"
        aria-hidden="true"
      >
        {{ t.code }}
      </span>
      <div class="head__text">
        <h2 mat-dialog-title>{{ p.name }}</h2>
        <p class="head__meta">
          <span class="status" [class.status--on]="p.status === 'Active'">{{ p.status }}</span>
          <span>{{ t.name }} · {{ days(p.daysPerYear) }} a year</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <div class="compare">
        <div class="compare__num">
          <span class="compare__label">Days per year</span>
          <strong>{{ p.daysPerYear }}</strong>
        </div>
        <div class="compare__bar">
          <span class="compare__title">{{ comparison().title }}</span>
          <span class="track" aria-hidden="true">
            <span
              class="track__fill"
              [style.width.%]="comparison().fill"
              [style.background]="t.color"
            ></span>
            <span class="track__mark" [style.left.%]="comparison().mark"></span>
          </span>
          <span class="compare__hint"
            >Marker = leave type default ({{ days(t.defaultDaysPerYear) }})</span
          >
        </div>
      </div>

      <div>
        <p class="section-label">Applies to</p>
        <p class="chips">
          <span class="chip" [class.chip--grade]="data.grade">{{
            data.grade ?? 'All grades'
          }}</span>
          <span class="chip" [class.chip--type]="p.employmentType">{{
            p.employmentType ?? 'All types'
          }}</span>
        </p>
        <p class="explain">
          @if (base) {
            Base policy — used when no more specific policy matches.
          } @else {
            Specific policy — wins over less specific policies for these employees.
          }
        </p>
      </div>

      <dl class="facts">
        <div>
          <dt>Accrual</dt>
          <dd>
            {{
              p.accrual === 'Monthly'
                ? days(monthly()) + ' earned each month'
                : 'Full amount on 1 January'
            }}
          </dd>
        </div>
        <div>
          <dt>Minimum service</dt>
          <dd>
            {{
              p.minServiceMonths
                ? service(p.minServiceMonths) + ' before any days'
                : 'Entitled from the first day'
            }}
          </dd>
        </div>
      </dl>

      @if (p.status !== 'Active') {
        <p class="note note--plain">
          <mat-icon aria-hidden="true">pause_circle</mat-icon>
          <span>Inactive — skipped when working out entitlement.</span>
        </p>
      } @else {
        @if (data.overriddenBy.length) {
          <p class="note note--warn">
            <mat-icon aria-hidden="true">error_outline</mat-icon>
            <span
              >{{ data.overriddenBy.length }} more specific
              {{ data.overriddenBy.length === 1 ? 'policy overrides' : 'policies override' }}
              this one for some employees: {{ names(data.overriddenBy) }}.</span
            >
          </p>
        }
        @if (data.overrides.length) {
          <p class="note note--info">
            <mat-icon aria-hidden="true">info</mat-icon>
            <span>Wins over {{ names(data.overrides) }} for these employees.</span>
          </p>
        }
      }
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      <span class="foot__note">
        @if (data.employees !== null) {
          Currently decides leave for {{ data.employees }} employee{{
            data.employees === 1 ? '' : 's'
          }}
        }
      </span>
      <span class="spacer"></span>
      @if (data.canDelete) {
        <button mat-button type="button" class="delete" (click)="close('delete')">Delete</button>
      }
      <button mat-stroked-button type="button" (click)="close()">Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" (click)="close('edit')">
          <mat-icon>edit</mat-icon>Edit policy
        </button>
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
    .tile {
      display: grid;
      place-items: center;
      flex: none;
      width: 46px;
      height: 46px;
      padding: 2px;
      border-radius: 12px;
      box-sizing: border-box;
      font-size: 11px;
      font-weight: 800;
      overflow-wrap: anywhere;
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
    .compare {
      display: flex;
      align-items: center;
      gap: 18px;
      padding: 14px 18px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-lowest);
    }
    .compare__num {
      display: flex;
      flex-direction: column;
      flex: none;
    }
    .compare__label,
    .compare__hint {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .compare__num strong {
      font-size: 30px;
      font-weight: 800;
      line-height: 1.1;
      color: var(--mat-sys-on-surface);
    }
    .compare__bar {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .compare__title {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .track {
      position: relative;
      display: block;
      height: 8px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
    }
    .track__fill {
      display: block;
      height: 100%;
      min-width: 4px;
      border-radius: inherit;
    }
    .track__mark {
      position: absolute;
      top: -4px;
      bottom: -4px;
      width: 2px;
      margin-left: -1px;
      border-radius: 1px;
      background: var(--mat-sys-on-surface);
    }
    .section-label {
      margin: 0 0 8px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0;
    }
    .chip {
      padding: 4px 9px;
      border-radius: 6px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font-size: 12.5px;
      font-weight: 600;
    }
    .chip--grade {
      background: light-dark(#dbeafe, #172554);
      color: light-dark(#1e3a8a, #bfdbfe);
    }
    .chip--type {
      background: light-dark(#ccfbf1, #0d3b36);
      color: light-dark(#115e59, var(--app-color-accent-light));
    }
    .explain {
      margin: 8px 0 0;
      font-size: 13px;
      color: var(--mat-sys-on-surface);
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 18px;
      margin: 0;
    }
    .facts > div {
      padding-bottom: 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .facts dt {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .facts dd {
      margin: 2px 0 0;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .note {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 12px 14px;
      border: 1px solid transparent;
      border-radius: var(--app-radius-md);
      font-size: 13px;
      line-height: 1.5;
    }
    .note mat-icon {
      flex: none;
      margin-top: 1px;
      font-size: 16px;
      width: 16px;
      height: 16px;
    }
    .note--warn {
      border-color: light-dark(#fcd9a8, #5c3d0a);
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
    }
    .note--info {
      border-color: light-dark(#bfdbfe, #1e3a8a);
      background: light-dark(#eff6ff, #172554);
      color: light-dark(#1e3a8a, #bfdbfe);
    }
    .note--plain {
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .spacer {
      flex: 1;
    }
    .delete {
      color: var(--mat-sys-error);
    }
    @media (max-width: 599.98px) {
      .compare {
        flex-direction: column;
        align-items: stretch;
      }
      .facts {
        grid-template-columns: minmax(0, 1fr);
        gap: 10px;
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class LeavePolicyDetailsDialogComponent {
  protected readonly data = inject<LeavePolicyDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LeavePolicyDetailsDialogComponent, LeavePolicyDetailsResult>>(MatDialogRef);

  protected readonly base = isBasePolicy(this.data.policy);
  protected readonly textColor = computed(() => contrastText(this.data.type.color));
  protected readonly monthly = computed(() => monthlyDays(this.data.policy.daysPerYear));

  /** Days against the leave type default: the headline, the bar and the default marker (in %). */
  protected readonly comparison = computed(() => {
    const days = this.data.policy.daysPerYear;
    const def = this.data.type.defaultDaysPerYear;
    const scale = Math.max(days, def, 1) * 1.06;
    const diff = Math.round((days - def) * 10) / 10;
    const title =
      diff === 0
        ? 'Same as the leave type default'
        : `${daysText(Math.abs(diff))} ${diff > 0 ? 'more' : 'fewer'} than the default`;
    return { title, fill: (days / scale) * 100, mark: (def / scale) * 100 };
  });

  protected days(n: number): string {
    return daysText(n);
  }

  protected service(months: number): string {
    return serviceText(months);
  }

  protected names(policies: LeavePolicy[]): string {
    return policies.map((p) => p.name).join(', ');
  }

  protected close(result?: LeavePolicyDetailsResult): void {
    this.dialogRef.close(result);
  }
}
