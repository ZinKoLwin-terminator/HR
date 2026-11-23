import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { HolidayDateTileComponent } from './holiday-date-tile.component';
import {
  HolidayGroup,
  companyLabel,
  datesBetween,
  daysLabel,
  isWorkingDay,
  longDate,
  rangeLabel,
  weekdayShort,
  whenLabel,
  workingDaysOff,
} from './holiday-utils';

export interface HolidayDetailsData {
  /** One holiday (from the list), or every holiday on a calendar date (one per company). */
  holidays: HolidayGroup[];
  /** Company names by id, for "All companies" / the company of each holiday. */
  companyNames: ReadonlyMap<number, string>;
  canEdit: boolean;
  canDelete: boolean;
  /** Set when another company holiday may be added on this date (no all-company holiday). */
  addDate?: string;
}

/** What the user chose: edit or delete one holiday, add one on the date, or nothing (closed). */
export type HolidayDetailsResult =
  | { action: 'edit' | 'delete'; holiday: HolidayGroup }
  | { action: 'add'; date: string }
  | undefined;

/**
 * Read-only summary of a holiday: company, dates, length, working days off and when it is. A
 * calendar date with several holidays (one per company) lists each with its own actions.
 */
@Component({
  selector: 'app-holiday-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, HolidayDateTileComponent],
  template: `
    @if (data.holidays.length > 1) {
      @let first = data.holidays[0];
      <header class="head">
        <app-holiday-date-tile class="tile" [date]="listDate()" [type]="first.type" show="month" />
        <div class="head__text">
          <h2 mat-dialog-title>{{ data.holidays.length }} holidays</h2>
          <p class="head__meta">
            <span>{{ longDate(listDate()) }} · one per company</span>
          </p>
        </div>
        <button mat-icon-button type="button" aria-label="Close" (click)="close()">
          <mat-icon>close</mat-icon>
        </button>
      </header>

      <mat-dialog-content class="body">
        <ul class="list" aria-label="Holidays on this date">
          @for (g of data.holidays; track g.id) {
            <li class="item">
              <app-holiday-date-tile class="item__tile" [date]="g.start" [type]="g.type" />
              <div class="item__text">
                <span class="item__name">{{ g.name }}</span>
                <span class="item__meta">
                  <span class="type" [attr.data-type]="g.type">{{ g.type }}</span>
                  <span>{{ companyOf(g) }}</span>
                </span>
                <span class="item__meta">
                  {{ rangeLabel(g.start, g.end) }} · {{ daysLabel(g.days.length) }}
                </span>
              </div>
              @if (data.canEdit) {
                <button
                  mat-icon-button
                  type="button"
                  [attr.aria-label]="'Edit ' + g.name + ' (' + companyOf(g) + ')'"
                  (click)="act('edit', g)"
                >
                  <mat-icon>edit</mat-icon>
                </button>
              }
              @if (data.canDelete) {
                <button
                  mat-icon-button
                  type="button"
                  class="delete"
                  [attr.aria-label]="'Delete ' + g.name + ' (' + companyOf(g) + ')'"
                  (click)="act('delete', g)"
                >
                  <mat-icon>delete</mat-icon>
                </button>
              }
            </li>
          }
        </ul>
        <p class="note">
          <mat-icon aria-hidden="true">check</mat-icon>
          <span>Each holiday applies only to the staff of its company.</span>
        </p>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        @if (data.addDate) {
          <button mat-button type="button" (click)="add()">
            <mat-icon>add</mat-icon>Add company holiday
          </button>
        }
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="close()">Close</button>
      </mat-dialog-actions>
    } @else {
      @let h = data.holidays[0];
      <header class="head">
        <app-holiday-date-tile class="tile" [date]="h.start" [type]="h.type" show="month" />
        <div class="head__text">
          <h2 mat-dialog-title>{{ h.name }}</h2>
          <p class="head__meta">
            <span class="type" [attr.data-type]="h.type">{{ h.type }}</span>
            @if (h.type === 'Company') {
              <span>{{ companyOf(h) }} ·</span>
            }
            <span>{{ dates() }}</span>
          </p>
        </div>
        <button mat-icon-button type="button" aria-label="Close" (click)="close()">
          <mat-icon>close</mat-icon>
        </button>
      </header>

      <mat-dialog-content class="body">
        <dl class="stats">
          <div>
            <dt>Length</dt>
            <dd>{{ length() }}</dd>
          </div>
          <div>
            <dt>Working days off</dt>
            <dd>{{ workingDays() }}</dd>
          </div>
          <div>
            <dt>When</dt>
            <dd>{{ when() }}</dd>
          </div>
        </dl>

        @if (days().length > 1) {
          <ul class="days" aria-label="Dates">
            @for (d of days(); track d.iso) {
              <li class="day" [class.day--weekend]="d.weekend" [attr.aria-label]="d.label">
                <span class="day__wd" aria-hidden="true">{{ d.weekday }}</span>
                <span class="day__num" aria-hidden="true">{{ d.day }}</span>
              </li>
            }
          </ul>
        }

        <p class="note">
          <mat-icon aria-hidden="true">check</mat-icon>
          <span>
            @if (h.companyId !== null) {
              For {{ companyOf(h) }} staff only:
            }
            Leave that includes {{ h.days.length > 1 ? 'these dates' : 'this date' }} won't use
            leave balance, and
            {{
              h.days.length > 1
                ? "they aren't counted as payable working days."
                : "it isn't counted as a payable working day."
            }}
          </span>
        </p>
      </mat-dialog-content>

      <mat-dialog-actions class="foot">
        @if (data.canDelete) {
          <button mat-button type="button" class="delete" (click)="act('delete', h)">
            <mat-icon>delete</mat-icon>Delete
          </button>
        }
        @if (data.addDate) {
          <button mat-button type="button" (click)="add()">
            <mat-icon>add</mat-icon>Add company holiday
          </button>
        }
        <span class="spacer"></span>
        <button mat-stroked-button type="button" (click)="close()">Close</button>
        @if (data.canEdit) {
          <button mat-flat-button type="button" (click)="act('edit', h)">
            <mat-icon>edit</mat-icon>Edit holiday
          </button>
        }
      </mat-dialog-actions>
    }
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
      --tile-size: 44px;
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
    .type {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 1px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--app-color-primary) 12%, transparent);
      color: var(--app-color-primary);
      font-size: 11px;
      font-weight: 600;
    }
    .type::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: currentColor;
    }
    .type[data-type='Company'] {
      background: light-dark(#ccfbf1, #0f3b36);
      color: light-dark(#0f766e, #99f6e4);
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
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .stats dt {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stats dd {
      margin: 2px 0 0;
      font-size: 15px;
      font-weight: 800;
      color: var(--mat-sys-on-surface);
    }
    .days {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .day {
      display: flex;
      flex-direction: column;
      align-items: center;
      min-width: 36px;
      padding: 4px 6px;
      border-radius: var(--app-radius-sm, 6px);
      background: color-mix(in srgb, var(--app-color-primary) 10%, transparent);
      color: var(--app-color-primary);
      line-height: 1.2;
    }
    .day--weekend {
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
    }
    .day__wd {
      font-size: 10px;
      font-weight: 600;
    }
    .day__num {
      font-size: 13px;
      font-weight: 800;
    }
    .note {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 10px 14px;
      border-radius: var(--app-radius-md);
      background: color-mix(in srgb, var(--app-success-container) 60%, transparent);
      color: var(--app-on-success-container);
      font-size: 12px;
      line-height: 18px;
    }
    .note mat-icon {
      flex: none;
      font-size: 16px;
      width: 16px;
      height: 16px;
      margin-top: 1px;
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
    .foot > .delete:first-child {
      margin-left: -8px;
    }
    .delete {
      color: var(--mat-sys-error);
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 8px 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .item__tile {
      --tile-size: 36px;
    }
    .item__text {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .item__name {
      font-size: 14px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .item__meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 499.98px) {
      .stats {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class HolidayDetailsDialogComponent {
  protected readonly data = inject<HolidayDetailsData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<HolidayDetailsDialogComponent, HolidayDetailsResult>>(MatDialogRef);

  private readonly holiday = computed(() => this.data.holidays[0]);
  /** The calendar date the list is for (the add date, else the latest start of the holidays). */
  protected readonly listDate = computed(
    () =>
      this.data.addDate ??
      this.data.holidays
        .map((h) => h.start)
        .sort()
        .at(-1)!,
  );

  protected readonly longDate = longDate;
  protected readonly rangeLabel = rangeLabel;
  protected readonly daysLabel = daysLabel;
  protected readonly dates = computed(() => rangeLabel(this.holiday().start, this.holiday().end));
  protected readonly length = computed(() => daysLabel(this.holiday().days.length));
  protected readonly workingDays = computed(() => workingDaysOff(this.holiday()));
  protected readonly when = computed(() => whenLabel(this.holiday()));
  /** One chip per date; weekends are dimmed because they aren't working days off. */
  protected readonly days = computed(() =>
    datesBetween(this.holiday().start, this.holiday().end).map((iso) => ({
      iso,
      weekday: weekdayShort(iso),
      day: Number(iso.slice(8, 10)),
      weekend: !isWorkingDay(iso),
      label: longDate(iso),
    })),
  );

  /** "All companies" or the company name. */
  protected companyOf(holiday: HolidayGroup): string {
    return companyLabel(holiday.companyId, this.data.companyNames);
  }

  protected act(action: 'edit' | 'delete', holiday: HolidayGroup): void {
    this.dialogRef.close({ action, holiday });
  }

  protected add(): void {
    if (this.data.addDate) this.dialogRef.close({ action: 'add', date: this.data.addDate });
  }

  protected close(): void {
    this.dialogRef.close(undefined);
  }
}
