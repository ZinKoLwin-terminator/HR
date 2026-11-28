import { Component, computed, input } from '@angular/core';
import { RatingBand } from '../../../core/models/kpi.models';
import { scaleBands, toneColor } from '../rating-bands/rating-band-view';

export interface ScalePart {
  key: string;
  /** Percent of the bar. */
  width: number;
  /** Null for the part below the lowest band (and a plain track without bands). */
  color: string | null;
}

/**
 * The rating scale as a bar: one segment per active band, as wide as the scores it labels, and
 * where `score` falls on it. Without bands (a role that cannot read them) a plain track.
 */
export function scoreScale(
  bands: readonly RatingBand[],
  score: number | null,
): { parts: ScalePart[]; marker: number | null } {
  const scale = scaleBands(bands);
  const value = score ?? 0;
  const last = scale.length ? scale[scale.length - 1].from : 0;
  const top = Math.max(100, last + 20, value);
  const parts: ScalePart[] = [];
  if (scale.length && scale[0].from > 0) {
    parts.push({ key: 'below', width: (scale[0].from / top) * 100, color: null });
  }
  for (const b of scale) {
    parts.push({
      key: String(b.band.id),
      width: (((b.to ?? top) - b.from) / top) * 100,
      color: toneColor(b.tone),
    });
  }
  if (!parts.length) parts.push({ key: 'all', width: 100, color: null });
  return { parts, marker: score === null ? null : Math.min(100, (value / top) * 100) };
}

/** A small rating-scale bar with a marker at the score. Decorative: the score is shown as text. */
@Component({
  selector: 'app-score-scale',
  template: `
    @let s = scale();
    <span class="scale" aria-hidden="true">
      @for (part of s.parts; track part.key) {
        <span
          class="scale__part"
          [style.width.%]="part.width"
          [style.background]="part.color"
        ></span>
      }
      @if (s.marker !== null) {
        <span class="scale__marker" [style.left.%]="s.marker"></span>
      }
    </span>
  `,
  styles: `
    :host {
      display: block;
    }
    .scale {
      position: relative;
      display: flex;
      gap: 3px;
      height: var(--scale-height, 4px);
      align-items: stretch;
    }
    .scale__part {
      display: block;
      border-radius: 2px;
      background: var(--scale-track, var(--mat-sys-surface-container-highest));
      opacity: var(--scale-opacity, 0.75);
    }
    .scale__marker {
      position: absolute;
      top: 50%;
      width: 3px;
      height: calc(var(--scale-height, 4px) + 8px);
      border-radius: 2px;
      transform: translate(-50%, -50%);
      background: var(--scale-marker, var(--mat-sys-on-surface));
      box-shadow: 0 0 0 1.5px var(--scale-ring, var(--app-card-bg, #fff));
    }
  `,
})
export class ScoreScaleComponent {
  readonly bands = input<readonly RatingBand[]>([]);
  readonly score = input<number | null>(null);

  protected readonly scale = computed(() => scoreScale(this.bands(), this.score()));
}
