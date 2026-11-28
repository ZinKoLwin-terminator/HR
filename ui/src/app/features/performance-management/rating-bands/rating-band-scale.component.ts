import { Component, computed, input } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  ScaleBand,
  markerAt,
  rangeText,
  scaleGeometry,
  toneColor,
  toneInk,
} from './rating-band-view';

/**
 * The active bands as one bar from 0 up, each segment as wide as the scores it labels, with the
 * band minimums underneath. Optionally outlines one band and marks a score.
 */
@Component({
  selector: 'app-rating-band-scale',
  imports: [MatTooltipModule],
  template: `
    @let g = geometry();
    <div class="bar" role="img" [attr.aria-label]="ariaLabel()">
      @for (s of g.segments; track s.key) {
        <span
          class="seg"
          [class.seg--none]="s.tone === null"
          [class.seg--on]="s.bandId !== null && s.bandId === highlight()"
          [style.left.%]="s.left"
          [style.width.%]="s.width"
          [style.background-color]="s.tone ? color(s.tone) : null"
          [style.color]="s.tone ? ink(s.tone) : null"
          [matTooltip]="s.label"
          aria-hidden="true"
        >
          @if (!compact()) {
            <span class="seg__text">{{ s.width > 14 ? s.label : s.short }}</span>
          }
        </span>
      }
      @if (marker() !== null) {
        <span class="marker" aria-hidden="true" [style.left.%]="markerLeft()"></span>
      }
    </div>
    <div class="ticks" aria-hidden="true">
      @for (t of ticks(); track t.label) {
        <span [class]="'tick tick--' + t.align" [style.left.%]="t.left">{{ t.label }}</span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .bar {
      position: relative;
      height: var(--scale-height, 44px);
      border-radius: 6px;
      overflow: hidden;
    }
    .seg {
      position: absolute;
      top: 0;
      bottom: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      border-radius: 4px;
      box-sizing: border-box;
      /* A hair of space between bands. */
      box-shadow: inset 0 0 0 1.5px var(--app-card-bg, var(--mat-sys-surface));
      font-size: 12px;
      font-weight: 700;
    }
    .seg__text {
      padding: 0 4px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .seg--none {
      color: var(--mat-sys-on-surface-variant);
      background: repeating-linear-gradient(
        -45deg,
        var(--mat-sys-surface-container-high),
        var(--mat-sys-surface-container-high) 6px,
        transparent 6px,
        transparent 12px
      );
      font-weight: 600;
    }
    .seg--on {
      box-shadow:
        inset 0 0 0 1.5px var(--app-card-bg, var(--mat-sys-surface)),
        inset 0 0 0 3.5px var(--mat-sys-on-surface);
    }
    .marker {
      position: absolute;
      top: -2px;
      bottom: -2px;
      width: 3px;
      margin-left: -1.5px;
      border-radius: 2px;
      background: var(--mat-sys-on-surface);
      box-shadow: 0 0 0 1.5px var(--app-card-bg, var(--mat-sys-surface));
      transition: left 160ms ease;
    }
    .ticks {
      /* A host can hide the numbers with --scale-ticks: none. */
      display: var(--scale-ticks, block);
      position: relative;
      height: 18px;
      margin-top: 6px;
    }
    .tick {
      position: absolute;
      top: 0;
      font-size: 11px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
      color: var(--mat-sys-on-surface-variant);
    }
    .tick--center {
      transform: translateX(-50%);
    }
    .tick--end {
      transform: translateX(-100%);
    }
  `,
})
export class RatingBandScaleComponent {
  /** The active bands, lowest first (`scaleBands`). */
  readonly scale = input.required<readonly ScaleBand[]>();
  /** The band to outline. */
  readonly highlight = input<number | null>(null);
  /** A score to mark on the bar. */
  readonly marker = input<number | null>(null);

  /** A thin bar without band names, and fewer ticks (for a narrow card). */
  readonly compact = input(false);

  protected readonly geometry = computed(() => scaleGeometry(this.scale()));
  /** In compact mode a tick too close to the right-hand end label is dropped. */
  protected readonly ticks = computed(() => {
    const ticks = this.geometry().ticks;
    if (!this.compact()) return ticks;
    return ticks.filter((t, i) => i === ticks.length - 1 || t.left < 88);
  });
  protected readonly markerLeft = computed(() => {
    const m = this.marker();
    return m === null ? 0 : markerAt(m, this.geometry().end);
  });
  protected readonly ariaLabel = computed(() => {
    const parts = this.scale().map((s) => `${s.band.label} ${rangeText(s)}`);
    return parts.length ? `Rating scale: ${parts.join(', ')}` : 'Rating scale: no active band';
  });

  protected readonly color = toneColor;
  protected readonly ink = toneInk;
}
