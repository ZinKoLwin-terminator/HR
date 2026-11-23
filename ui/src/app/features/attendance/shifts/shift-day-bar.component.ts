import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { daySegments } from './shift-utils';

/**
 * A shift drawn on a 0–24 h track (two pieces for an overnight shift). Decorative: the times are
 * always shown as text next to it.
 */
@Component({
  selector: 'app-shift-day-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="track" [style.height.px]="height()" aria-hidden="true">
      @if (grid()) {
        @for (line of gridLines; track line) {
          <span class="grid" [style.left.%]="line"></span>
        }
      }
      @for (seg of segments(); track $index) {
        <span
          class="seg"
          [class.seg--carried]="seg.carried"
          [style.left.%]="seg.left"
          [style.width.%]="seg.width"
          [style.background]="color()"
        ></span>
      }
    </div>
    @if (ticks()) {
      <div class="ticks" aria-hidden="true">
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .track {
      position: relative;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      overflow: hidden;
    }
    .grid {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 1px;
      background: color-mix(in srgb, var(--mat-sys-outline-variant) 70%, transparent);
    }
    .seg {
      position: absolute;
      top: 0;
      bottom: 0;
      border-radius: 999px;
    }
    .ticks {
      display: flex;
      justify-content: space-between;
      margin-top: 6px;
      font-size: 10.5px;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class ShiftDayBarComponent {
  readonly start = input.required<string>();
  readonly end = input.required<string>();
  readonly color = input('#0f3d64');
  /** Track height in px. */
  readonly height = input(6);
  /** Show 00:00 / 06:00 / 12:00 / 18:00 / 24:00 under the track. */
  readonly ticks = input(false);
  /** Faint lines every 6 hours. */
  readonly grid = input(false);

  protected readonly gridLines = [25, 50, 75];
  protected readonly segments = computed(() => daySegments(this.start(), this.end()));
}
