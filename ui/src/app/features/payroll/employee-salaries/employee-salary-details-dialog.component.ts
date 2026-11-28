import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { SalaryAssignment } from '../../../core/models/payroll.models';
import { SalaryAssignmentDataService } from '../../../core/services/data/payroll-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { SalaryPerson } from './employee-salary-form-dialog.component';
import {
  SalaryRow,
  amount,
  bandPosition,
  dayMonth,
  inBand,
  percentText,
} from './employee-salary-utils';

export interface SalaryDetailsData {
  person: SalaryPerson;
  /** Every row of the employee, newest first. */
  rows: SalaryRow[];
  /** The row to open on. */
  selectedId: number;
  structureNames: ReadonlyMap<number, string>;
  currency: string;
  canEdit: boolean;
  canCreate: boolean;
}

export interface SalaryDetailsResult {
  action: 'edit' | 'revise' | 'delete';
  assignment: SalaryAssignment;
}

/** One employee's salary: the chosen row with its band and pay, and the whole history. */
@Component({
  selector: 'app-employee-salary-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatProgressBarModule, AvatarComponent],
  template: `
    @let person = data.person;
    @let row = selected();
    @let a = row.assignment;
    <header class="head">
      <app-avatar [name]="person.name" [photoUrl]="person.photoUrl" [size]="48" />
      <div class="head__text">
        <h2 mat-dialog-title>{{ person.name }}</h2>
        <p>
          {{ person.code }}{{ person.position ? ' · ' + person.position : ''
          }}{{ person.gradeCode ? ' · ' + person.gradeCode : '' }}
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <div class="left">
        <section class="now" [attr.aria-label]="row.state + ' salary'">
          <div class="now__top">
            <h3 class="caps">{{ row.state }} salary</h3>
            <span [class]="'state state--' + row.state">{{ row.state }}</span>
          </div>
          <p class="now__amount">
            {{ data.currency }} {{ amount(a.basicSalary) }} <span>a month</span>
          </p>
          <p class="now__meta">
            {{ structureName(a.structureId) }} <span aria-hidden="true">·</span> from
            {{ day(a.effectiveFrom) }}
          </p>
          @if (band(); as b) {
            <div class="band" aria-hidden="true">
              <span class="band__track">
                <span
                  class="band__dot"
                  [class.is-out]="!b.inside"
                  [style.left.%]="b.position"
                ></span>
              </span>
            </div>
            <p class="band__legend">
              <span>{{ amount(b.min) }}</span>
              <strong
                >{{ b.code }} band ·
                {{ b.inside ? b.position + '% through' : 'outside the band' }}</strong
              >
              <span>{{ amount(b.max) }}</span>
            </p>
          }
        </section>

        <section class="pay" aria-label="Monthly pay with this structure">
          <h3 class="caps">Monthly pay with this structure</h3>
          @if (preview.isLoading()) {
            <mat-progress-bar mode="indeterminate" aria-label="Loading pay" />
          } @else if (preview.error()) {
            <p class="pay__empty">{{ previewError() }}</p>
          } @else if (preview.value(); as p) {
            <dl class="pay__lines">
              <div>
                <dt>Basic salary</dt>
                <dd>{{ amount(p.basic) }}</dd>
              </div>
              <div>
                <dt>+ Earnings</dt>
                <dd class="plus">+ {{ amount(p.gross - p.basic) }}</dd>
              </div>
              <div>
                <dt>Gross pay</dt>
                <dd>{{ amount(p.gross) }}</dd>
              </div>
              <div>
                <dt>– Deductions</dt>
                <dd class="minus">– {{ amount(p.totalDeductions) }}</dd>
              </div>
            </dl>
            <div class="pay__net">
              <span>Net pay</span>
              <strong>{{ data.currency }} {{ amount(p.net) }}</strong>
            </div>
          }
        </section>
        @if (row.note || row.reason) {
          <p class="remarks">
            <strong>{{ row.reason ?? 'Remarks' }}</strong>
            @if (row.note) {
              — {{ row.note }}
            }
          </p>
        }
      </div>

      <section class="history" aria-labelledby="es-history">
        <div class="history__head">
          <h3 class="caps" id="es-history">Salary history</h3>
          <span>{{ data.rows.length }} {{ data.rows.length === 1 ? 'entry' : 'entries' }}</span>
        </div>
        <ol class="timeline">
          @for (r of data.rows; track r.assignment.id) {
            <li class="tl" [class]="'tl tl--' + r.state">
              <span class="tl__dot" aria-hidden="true"></span>
              <button
                type="button"
                class="tl__card"
                [class.is-on]="r.assignment.id === selectedId()"
                [attr.aria-pressed]="r.assignment.id === selectedId()"
                (click)="selectedId.set(r.assignment.id)"
              >
                <span class="tl__line">
                  <strong>{{ day(r.assignment.effectiveFrom) }}</strong>
                  <span [class]="'state state--' + r.state">{{ r.state }}</span>
                  <span class="spacer"></span>
                  <strong>{{ data.currency }} {{ amount(r.assignment.basicSalary) }}</strong>
                </span>
                <span class="tl__line tl__sub">
                  <span
                    >{{ structureName(r.assignment.structureId)
                    }}{{ r.reason ? ' · ' + r.reason : '' }}</span
                  >
                  <span class="spacer"></span>
                  <span
                    [class.up]="(r.changePercent ?? 0) > 0"
                    [class.down]="(r.changePercent ?? 0) < 0"
                    >{{ r.changePercent === null ? 'New' : percent(r.changePercent) }}</span
                  >
                </span>
              </button>
            </li>
          }
        </ol>
      </section>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (data.canEdit && data.rows.length > 1) {
        <button
          mat-button
          type="button"
          class="danger"
          [mat-dialog-close]="{ action: 'delete', assignment: a }"
        >
          Delete this row
        </button>
      }
      <span class="spacer"></span>
      <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      @if (data.canEdit) {
        <button
          mat-stroked-button
          type="button"
          [mat-dialog-close]="{ action: 'edit', assignment: a }"
        >
          <mat-icon>edit</mat-icon>Edit this row
        </button>
      }
      @if (data.canCreate) {
        <button
          mat-flat-button
          type="button"
          [mat-dialog-close]="{ action: 'revise', assignment: latest() }"
        >
          <mat-icon>add</mat-icon>Revise salary
        </button>
      }
    </mat-dialog-actions>
  `,
  styles: `
    :host {
      display: block;
      --plus: light-dark(#0f766e, #5eead4);
      --minus: light-dark(#c62828, #fca5a5);
      --sched: light-dark(#1d4ed8, #93c5fd);
      --navy: var(--app-sidebar-bg-solid, var(--app-color-primary));
    }
    .spacer {
      flex: 1;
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
    .body {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 20px;
      align-items: start;
      padding: 18px 22px !important;
      max-height: 74vh;
    }
    .left {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .caps {
      margin: 0;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .now,
    .pay {
      overflow: hidden;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-md);
    }
    .now {
      padding: 16px 18px;
      background: var(--mat-sys-surface-container-low);
    }
    .now__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .now__amount {
      margin: 10px 0 4px;
      font-size: 28px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .now__amount span {
      font-size: 13px;
      font-weight: 500;
      color: var(--mat-sys-on-surface-variant);
    }
    .now__meta {
      margin: 0 0 12px;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .band__track {
      position: relative;
      display: block;
      height: 6px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
    }
    .band__dot {
      position: absolute;
      top: 50%;
      width: 12px;
      height: 12px;
      border: 2px solid var(--app-card-bg);
      border-radius: 50%;
      background: var(--plus);
      box-shadow: 0 0 0 1px var(--plus);
      transform: translate(-50%, -50%);
    }
    .band__dot.is-out {
      background: var(--minus);
      box-shadow: 0 0 0 1px var(--minus);
    }
    .band__legend {
      display: flex;
      justify-content: space-between;
      margin: 6px 0 0;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface-variant);
    }
    .band__legend strong {
      color: var(--mat-sys-on-surface);
    }
    .pay {
      background: var(--app-card-bg);
    }
    .pay .caps {
      padding: 14px 16px 6px;
    }
    .pay__empty {
      margin: 0;
      padding: 8px 16px 16px;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pay__lines {
      margin: 0;
      padding: 0 16px 8px;
    }
    .pay__lines div {
      display: flex;
      justify-content: space-between;
      padding: 6px 0;
      font-size: 13px;
    }
    .pay__lines dt {
      color: var(--mat-sys-on-surface-variant);
    }
    .pay__lines dd {
      margin: 0;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .plus {
      color: var(--plus);
    }
    .minus {
      color: var(--minus);
    }
    .pay__net {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 16px;
      background: color-mix(in srgb, var(--plus) 8%, var(--app-card-bg));
      font-size: 13.5px;
      font-weight: 700;
    }
    .pay__net strong {
      font-size: 20px;
      font-variant-numeric: tabular-nums;
      color: var(--plus);
    }
    .remarks {
      margin: 0;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .history {
      min-width: 0;
    }
    .history__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .timeline {
      position: relative;
      margin: 0;
      padding: 0 0 0 24px;
      list-style: none;
    }
    .timeline::before {
      content: '';
      position: absolute;
      top: 12px;
      bottom: 12px;
      left: 6px;
      width: 2px;
      background: var(--mat-sys-outline-variant);
    }
    .tl {
      position: relative;
      margin-bottom: 10px;
    }
    .tl__dot {
      position: absolute;
      top: 20px;
      left: -24px;
      width: 10px;
      height: 10px;
      border: 2px solid var(--mat-sys-on-surface-variant);
      border-radius: 50%;
      background: var(--app-card-bg);
    }
    .tl--Current .tl__dot {
      border-color: var(--plus);
      background: var(--plus);
    }
    .tl--Scheduled .tl__dot {
      border-color: var(--sched);
    }
    .tl__card {
      display: flex;
      flex-direction: column;
      gap: 4px;
      width: 100%;
      padding: 11px 13px;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-md);
      background: var(--app-card-bg);
      color: var(--mat-sys-on-surface);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .tl__card:hover:not(.is-on) {
      background: var(--mat-sys-surface-container-low);
    }
    .tl__card.is-on {
      border-color: var(--navy);
      box-shadow: 0 0 0 1px var(--navy);
    }
    .tl__card:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .tl--Past .tl__card:not(.is-on) {
      opacity: 0.75;
    }
    .tl__line {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-variant-numeric: tabular-nums;
    }
    .tl__sub {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .tl__sub .up {
      font-weight: 700;
      color: var(--plus);
    }
    .tl__sub .down {
      font-weight: 700;
      color: var(--minus);
    }
    .state {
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
    .state::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .state--Current {
      background: var(--app-success-container);
      color: var(--app-on-success-container);
    }
    .state--Scheduled {
      background: color-mix(in srgb, var(--sched) 14%, transparent);
      color: var(--sched);
    }
    .foot {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .danger {
      color: var(--mat-sys-error);
    }
    @media (max-width: 760px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class EmployeeSalaryDetailsDialogComponent {
  protected readonly data = inject<SalaryDetailsData>(MAT_DIALOG_DATA);
  private readonly api = inject(SalaryAssignmentDataService);

  protected readonly selectedId = signal(this.data.selectedId);

  protected readonly selected = computed(
    () => this.data.rows.find((r) => r.assignment.id === this.selectedId()) ?? this.data.rows[0],
  );

  /** The newest row: a revision starts from its structure. */
  protected readonly latest = computed(() => this.data.rows[0].assignment);

  /** Pay of the selected row, from the server's preview of that row as it is. */
  protected readonly preview = rxResource({
    params: () => this.selected().assignment,
    stream: ({ params: a }) =>
      this.api.preview({
        employeeId: a.employeeId,
        structureId: a.structureId,
        basicSalary: a.basicSalary,
        effectiveFrom: a.effectiveFrom,
        assignmentId: a.id,
      }),
  });

  protected readonly previewError = computed(() =>
    this.preview.error() ? errorMessage(this.preview.error()) : '',
  );

  protected readonly band = computed(() => {
    const basic = this.selected().assignment.basicSalary;
    const p = this.preview.value();
    const person = this.data.person;
    const code = p?.gradeCode ?? person.gradeCode;
    const min = p?.bandMin ?? person.bandMin;
    const max = p?.bandMax ?? person.bandMax;
    if (min === null || max === null || !code || code === '—') return null;
    return {
      code,
      min,
      max,
      position: bandPosition(basic, min, max),
      inside: inBand(basic, min, max),
    };
  });

  protected amount(value: number): string {
    return amount(value);
  }

  protected percent(value: number): string {
    return percentText(value);
  }

  protected day(iso: string): string {
    return dayMonth(iso);
  }

  protected structureName(id: number): string {
    return this.data.structureNames.get(id) ?? 'Unknown';
  }
}
