import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Holiday } from '../../../core/models/attendance.models';
import { monthShort, weekdayShort } from './holiday-utils';

/** Calendar-page style date: a coloured band (month or weekday) over the day number. */
@Component({
  selector: 'app-holiday-date-tile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="band" [attr.data-type]="type()">{{ band() }}</span>
    <span class="day">{{ day() }}</span>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex-direction: column;
      flex: none;
      width: var(--tile-size, 40px);
      overflow: hidden;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 8px;
      background: var(--app-card-bg, var(--mat-sys-surface));
      text-align: center;
    }
    .band {
      padding: 1px 0;
      background: var(--app-color-primary);
      color: #fff;
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      line-height: 12px;
    }
    .band[data-type='Company'] {
      background: var(--app-color-primary-lighter);
    }
    .day {
      padding: 2px 0 3px;
      font-size: calc(var(--tile-size, 40px) * 0.4);
      font-weight: 800;
      line-height: 1.15;
      color: var(--mat-sys-on-surface);
    }
  `,
})
export class HolidayDateTileComponent {
  /** yyyy-MM-dd */
  readonly date = input.required<string>();
  readonly type = input<Holiday['type']>('Public');
  /** What the band shows: the weekday ("THU") or the month ("DEC"). */
  readonly show = input<'weekday' | 'month'>('weekday');
  protected readonly band = computed(() =>
    this.show() === 'month' ? monthShort(this.date()) : weekdayShort(this.date()).toUpperCase(),
  );
  protected readonly day = computed(() => Number(this.date().slice(8, 10)));
}
