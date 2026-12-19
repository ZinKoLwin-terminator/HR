import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { Router } from '@angular/router';
import { Shift } from '../../../core/models/attendance.models';
import { ShiftDayBarComponent } from './shift-day-bar.component';
import {
  DAY_LETTERS,
  addMinutes,
  contrastText,
  formatDuration,
  isOvernight,
  scheduledMinutes,
  workDaysLabel,
  workMinutes,
} from './shift-utils';

export interface ShiftDetailsData {
  shift: Shift;
  /** Employees on the shift; null when the role may not see employees. */
  employees: number | null;
  canEdit: boolean;
  canDelete: boolean;
}

/** What the user chose: edit the shift, delete it, or nothing (closed). */
export type ShiftDetailsResult = 'edit' | 'delete' | undefined;

/** Read-only summary of a shift: hours on a 24 h bar, break, grace, working days and colour. */
@Component({
  selector: 'app-shift-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, ShiftDayBarComponent],
  template: `
    @let s = data.shift;
    <header class="head">
      <span
        class="tile"
        [style.background]="s.color"
        [style.color]="textColor()"
        aria-hidden="true"
      >
        {{ s.code }}
      </span>
      <div class="head__text">
        <h2 mat-dialog-title id="shift-details-title">{{ s.name }}</h2>
        <p class="head__meta">
          <span class="status" [class.status--on]="s.status === 'Active'">{{ s.status }}</span>
          <span>{{ s.code }} · {{ daysLabel() }}</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" (click)="close()">
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <section class="hours" aria-label="Hours">
        <div class="hours__top">
          <div class="hours__times">
            <div>
              <span class="hours__label">Starts</span>
              <span class="hours__time">{{ s.startTime }}</span>
            </div>
            <mat-icon class="hours__arrow" aria-hidden="true">arrow_forward</mat-icon>
            <div>
              <span class="hours__label">Ends</span>
              <span class="hours__time">
                {{ s.endTime }}
                @if (overnight()) {
                  <span class="next-day">+1 day</span>
                }
              </span>
            </div>
          </div>
          <span class="kind" [class.kind--night]="overnight()">
            {{ overnight() ? 'Overnight shift' : 'Same-day shift' }}
          </span>
        </div>
        <app-shift-day-bar
          [start]="s.startTime"
          [end]="s.endTime"
          [color]="s.color"
          [height]="10"
          [ticks]="true"
          [grid]="true"
        />
      </section>

      <dl class="stats">
        <div>
          <dt>Scheduled</dt>
          <dd>{{ scheduled() }}</dd>
          <span>Start to end</span>
        </div>
        <div>
          <dt>Unpaid break</dt>
          <dd>{{ s.breakMinutes }} min</dd>
          <span>Not counted as work</span>
        </div>
        <div>
          <dt>Work time</dt>
          <dd>{{ work() }}</dd>
          <span>Per day</span>
        </div>
        <div>
          <dt>Grace period</dt>
          <dd>{{ s.graceMinutes }} min</dd>
          <span>Late after {{ lateAfter() }}</span>
        </div>
      </dl>

      <p class="section-label" id="shift-days-label">Working days · {{ daysLabel() }}</p>
      <ul class="days" aria-labelledby="shift-days-label">
        @for (d of days; track d.value) {
          @let on = s.workDays.includes(d.value);
          <li
            class="day"
            [class.day--on]="on"
            [style.background]="on ? s.color : null"
            [style.border-color]="on ? s.color : null"
            [style.color]="on ? textColor() : null"
          >
            <span aria-hidden="true">{{ d.short }}</span>
            <span class="sr-only">{{ d.label }}: {{ on ? 'working day' : 'day off' }}</span>
          </li>
        }
      </ul>

      <p class="colour">
        <span class="colour__swatch" [style.background]="s.color" aria-hidden="true"></span>
        Calendar colour
        <span class="colour__hex">{{ s.color }}</span>
      </p>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      @if (data.employees !== null) {
        <button mat-button type="button" class="people" (click)="viewEmployees()">
          <mat-icon>group</mat-icon>
          View {{ data.employees }} employee{{ data.employees === 1 ? '' : 's' }}
        </button>
      }
      <span class="spacer"></span>
      @if (data.canDelete) {
        <button mat-button type="button" class="delete" (click)="close('delete')">Delete</button>
      }
      <button mat-stroked-button type="button" (click)="close()">Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" (click)="close('edit')">
          <mat-icon>edit</mat-icon>Edit shift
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
      font-size: 10.5px;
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
    .hours {
      padding: 14px 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-lowest);
    }
    .hours__top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .hours__times {
      display: flex;
      align-items: flex-end;
      gap: 16px;
    }
    .hours__times > div {
      display: flex;
      flex-direction: column;
    }
    .hours__label {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .hours__time {
      font-size: 24px;
      font-weight: 800;
      line-height: 30px;
      letter-spacing: -0.02em;
      color: var(--mat-sys-on-surface);
    }
    .hours__arrow {
      margin-bottom: 5px;
      font-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--mat-sys-on-surface-variant);
    }
    .next-day {
      margin-left: 4px;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0;
      color: light-dark(#7c3aed, #c4b5fd);
    }
    .kind {
      flex: none;
      padding: 3px 10px;
      border-radius: 999px;
      background: var(--app-success-container);
      color: var(--app-on-success-container);
      font-size: 11.5px;
      font-weight: 600;
    }
    .kind--night {
      background: light-dark(#ede9fe, #2e1065);
      color: light-dark(#6d28d9, #ddd6fe);
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin: 0;
    }
    .stats > div {
      display: flex;
      flex-direction: column;
      min-width: 0;
      padding: 10px 12px;
      background: #fff;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .stats dt {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stats dd {
      margin: 2px 0 0;
      font-size: 16px;
      font-weight: 800;
      color: var(--mat-sys-on-surface);
    }
    .stats span {
      font-size: 10.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .section-label {
      margin: 0 0 -6px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .days {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .day {
      display: grid;
      place-items: center;
      height: 34px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      color: var(--mat-sys-outline);
      font-size: 12px;
      font-weight: 600;
    }
    .day--on {
      font-weight: 700;
    }
    .colour {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .colour__swatch {
      width: 18px;
      height: 18px;
      border-radius: 5px;
    }
    .colour__hex {
      font-family: ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace;
      font-size: 11px;
      text-transform: uppercase;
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
    .people {
      margin-left: -8px;
    }
    .delete {
      color: var(--mat-sys-error);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    @media (max-width: 599.98px) {
      .stats {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class ShiftDetailsDialogComponent {
  protected readonly data = inject<ShiftDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<ShiftDetailsDialogComponent, ShiftDetailsResult>>(MatDialogRef);
  private readonly router = inject(Router);

  protected readonly days = DAY_LETTERS;

  private readonly shift = computed(() => this.data.shift);
  protected readonly textColor = computed(() => contrastText(this.shift().color));
  protected readonly daysLabel = computed(() => workDaysLabel(this.shift().workDays));
  protected readonly overnight = computed(() =>
    isOvernight(this.shift().startTime, this.shift().endTime),
  );
  protected readonly scheduled = computed(() =>
    formatDuration(scheduledMinutes(this.shift().startTime, this.shift().endTime)),
  );
  protected readonly work = computed(() => {
    const s = this.shift();
    return formatDuration(workMinutes(s.startTime, s.endTime, s.breakMinutes));
  });
  protected readonly lateAfter = computed(() =>
    addMinutes(this.shift().startTime, this.shift().graceMinutes),
  );

  protected close(result?: ShiftDetailsResult): void {
    this.dialogRef.close(result);
  }

  protected viewEmployees(): void {
    this.dialogRef.close();
    this.router.navigate(['/attendance/shift-assignment']);
  }
}
