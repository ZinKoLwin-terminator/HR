import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { LeaveType } from '../../../core/models/leave.models';
import { applyCutoffText } from '../../../core/utilities/leave-cutoff';
import { contrastText } from './leave-type-utils';

export interface LeaveTypeDetailsData {
  type: LeaveType;
  /** Applications of this type this year; null when they cannot be read. */
  applications: number | null;
  canEdit: boolean;
  canDelete: boolean;
}

/** What the user chose: edit the leave type, delete it, or nothing (closed). */
export type LeaveTypeDetailsResult = 'edit' | 'delete' | undefined;

interface Rule {
  icon: string;
  title: string;
  hint: string;
  tone: 'good' | 'warn' | 'info' | 'plain';
}

/** Read-only summary of a leave type: entitlement, carry forward, rules and colour. */
@Component({
  selector: 'app-leave-type-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule],
  template: `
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
        <h2 mat-dialog-title>{{ t.name }}</h2>
        <p class="head__meta">
          <span class="status" [class.status--on]="t.status === 'Active'">{{ t.status }}</span>
          <span>{{ t.code }} · {{ t.defaultDaysPerYear }} days a year</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <dl class="stats">
        <div>
          <dt>Days per year</dt>
          <dd>{{ t.defaultDaysPerYear }}</dd>
          <span>Default; policies may differ</span>
        </div>
        <div>
          <dt>Longest request</dt>
          <dd>{{ t.maxConsecutiveDays }} day{{ t.maxConsecutiveDays === 1 ? '' : 's' }}</dd>
          <span>In one application</span>
        </div>
        <div>
          <dt>Carry forward</dt>
          @if (t.carryForward) {
            <dd>{{ t.maxCarryForwardDays }} day{{ t.maxCarryForwardDays === 1 ? '' : 's' }}</dd>
            <span>Into next year at most</span>
          } @else {
            <dd>None</dd>
            <span>Unused days lapse</span>
          }
        </div>
      </dl>

      @if (t.description) {
        <p class="description">{{ t.description }}</p>
      }

      <p class="section-label" id="leave-type-rules">Rules</p>
      <ul class="rules" aria-labelledby="leave-type-rules">
        @for (rule of rules(); track rule.title) {
          <li class="rule">
            <span [class]="'rule__icon rule__icon--' + rule.tone">
              <mat-icon aria-hidden="true">{{ rule.icon }}</mat-icon>
            </span>
            <span class="rule__text">
              <span class="rule__title">{{ rule.title }}</span>
              <span class="rule__hint">{{ rule.hint }}</span>
            </span>
          </li>
        }
      </ul>

      <p class="colour">
        <span class="colour__swatch" [style.background]="t.color" aria-hidden="true"></span>
        Shown in this colour on the leave calendar
      </p>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (data.applications !== null) {
        <button mat-button type="button" class="link" (click)="viewApplications()">
          View {{ data.applications }} application{{ data.applications === 1 ? '' : 's' }}
        </button>
      }
      <span class="spacer"></span>
      @if (data.canDelete && !data.applications) {
        <button mat-button type="button" class="delete" (click)="close('delete')">Delete</button>
      }
      <button mat-stroked-button type="button" (click)="close()">Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" (click)="close('edit')">
          <mat-icon>edit</mat-icon>Edit leave type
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
      line-height: 1.1;
      text-align: center;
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
      gap: 14px;
      padding: 18px 22px !important;
      max-height: 70vh;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin: 0;
    }
    .stats > div {
      display: flex;
      flex-direction: column;
      min-width: 0;
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-lowest);
    }
    .stats dt {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stats dd {
      margin: 2px 0 0;
      font-size: 20px;
      font-weight: 800;
      line-height: 28px;
      color: var(--mat-sys-on-surface);
    }
    .stats span {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .description {
      margin: 0;
      font-size: 13px;
      color: var(--mat-sys-on-surface);
    }
    .section-label {
      margin: 0 0 -6px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .rules {
      margin: 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .rule {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
    }
    .rule + .rule {
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
    .rule__icon {
      display: grid;
      place-items: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .rule__icon mat-icon {
      font-size: 17px;
      width: 17px;
      height: 17px;
    }
    .rule__icon--good {
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .rule__icon--warn {
      background: light-dark(#fef3c7, #3f2d0a);
      color: light-dark(#92400e, #fcd34d);
    }
    .rule__icon--info {
      background: light-dark(#dbeafe, #172554);
      color: light-dark(#1d4ed8, #bfdbfe);
    }
    .rule__text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .rule__title {
      font-size: 13px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .rule__hint {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .colour {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .colour__swatch {
      width: 22px;
      height: 22px;
      border-radius: 6px;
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
    .link {
      margin-left: -12px;
      font-weight: 700;
    }
    .delete {
      color: var(--mat-sys-error);
    }
    @media (max-width: 599.98px) {
      .stats {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class LeaveTypeDetailsDialogComponent {
  protected readonly data = inject<LeaveTypeDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<LeaveTypeDetailsDialogComponent, LeaveTypeDetailsResult>>(MatDialogRef);
  private readonly router = inject(Router);

  protected readonly textColor = computed(() => contrastText(this.data.type.color));

  protected readonly rules = computed<Rule[]>(() => {
    const t = this.data.type;
    return [
      t.isPaid
        ? {
            icon: 'payments',
            title: 'Paid leave',
            hint: 'Salary continues as normal',
            tone: 'good',
          }
        : {
            icon: 'money_off',
            title: 'Unpaid leave',
            hint: 'No salary for these days',
            tone: 'plain',
          },
      ...(t.isPaid && t.sandwichRule
        ? [
            {
              icon: 'event_busy',
              title: 'Follows the sandwich rule',
              hint: 'Days around a holiday or weekend can become unpaid',
              tone: 'warn' as const,
            },
          ]
        : []),
      ...(t.applyCutoffMinutes === null || t.applyCutoffMinutes === undefined
        ? []
        : [
            {
              icon: 'schedule',
              title: `Apply by: ${applyCutoffText(t.applyCutoffMinutes).toLowerCase()}`,
              hint: 'Later requests, and past days, go through HR',
              tone: 'warn' as const,
            },
          ]),
      t.requiresDocument
        ? {
            icon: 'attach_file',
            title: 'Supporting document needed',
            hint: 'e.g. a medical certificate, attached when applying',
            tone: 'warn',
          }
        : {
            icon: 'draft',
            title: 'No document needed',
            hint: 'Employees can apply without attachments',
            tone: 'plain',
          },
      t.carryForward
        ? {
            icon: 'redo',
            title: `Up to ${t.maxCarryForwardDays} unused day${t.maxCarryForwardDays === 1 ? '' : 's'} carry forward`,
            hint: "Added to next year's balance",
            tone: 'info',
          }
        : {
            icon: 'last_page',
            title: 'Unused days don’t carry forward',
            hint: 'The balance resets every January',
            tone: 'plain',
          },
      t.eligibleGender === 'Female'
        ? {
            icon: 'woman',
            title: 'Women only',
            hint: 'Only female employees can apply',
            tone: 'info',
          }
        : t.eligibleGender === 'Male'
          ? {
              icon: 'man',
              title: 'Men only',
              hint: 'Only male employees can apply',
              tone: 'info',
            }
          : {
              icon: 'group',
              title: 'All employees can take it',
              hint: 'No eligibility limits',
              tone: 'plain',
            },
    ];
  });

  protected close(result?: LeaveTypeDetailsResult): void {
    this.dialogRef.close(result);
  }

  protected viewApplications(): void {
    this.dialogRef.close();
    this.router.navigate(['/leave/applications']);
  }
}
