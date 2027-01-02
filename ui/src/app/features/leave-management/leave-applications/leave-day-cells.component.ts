import { Component, computed, input } from '@angular/core';
import { contrastText } from '../leave-types/leave-type-utils';
import { LeaveDays } from './leave-application-utils';

/**
 * The days of a leave request as small cells: days that count in the leave type's colour, weekends
 * and holidays dashed (not counted). Long ranges end with "+N more".
 */
@Component({
  selector: 'app-leave-day-cells',
  template: `
    <ul class="cells" [attr.aria-label]="label()">
      @for (c of days().cells; track c.date) {
        @let on = c.kind === 'leave';
        <li
          class="cell"
          [class.cell--off]="!on"
          [style.background]="on ? color() : null"
          [style.color]="on ? text() : null"
          [attr.title]="c.kind === 'holiday' ? c.note : null"
        >
          <span class="cell__wd">{{ c.weekday }}</span>
          <span class="cell__d">{{ c.day }}</span>
          <span class="cell__note">{{ c.kind === 'holiday' ? 'holiday' : c.note }}</span>
        </li>
      }
      @if (days().more) {
        <li class="cell cell--more">+{{ days().more }} more</li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
    }
    .cells {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .cell {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      width: 52px;
      height: 58px;
      border-radius: 8px;
      box-sizing: border-box;
      line-height: 1.1;
    }
    .cell--off {
      border: 1px dashed var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface);
      color: var(--mat-sys-outline);
    }
    .cell__wd {
      font-size: 9.5px;
      font-weight: 800;
    }
    .cell__d {
      font-size: 17px;
      font-weight: 800;
    }
    .cell__note {
      max-width: 48px;
      overflow: hidden;
      font-size: 8.5px;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cell--more {
      width: auto;
      padding: 0 10px;
      border: 1px dashed var(--mat-sys-outline-variant);
      color: var(--mat-sys-on-surface-variant);
      font-size: 11.5px;
      font-weight: 600;
    }
  `,
})
export class LeaveDayCellsComponent {
  readonly days = input.required<LeaveDays>();
  readonly color = input('#3f6fd8');

  protected readonly text = computed(() => contrastText(this.color()));

  protected readonly label = computed(() => {
    const d = this.days();
    const skipped = d.cells.filter((c) => c.kind !== 'leave').length;
    return `Days: ${d.count} counted${skipped ? `, ${skipped} weekend or holiday not counted` : ''}`;
  });
}
