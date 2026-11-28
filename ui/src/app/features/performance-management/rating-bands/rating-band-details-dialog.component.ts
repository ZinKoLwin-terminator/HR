import { Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { RatingBand } from '../../../core/models/kpi.models';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { RatingBandScaleComponent } from './rating-band-scale.component';
import {
  BandTone,
  PeriodScores,
  bandFor,
  formatScore,
  landing,
  percentOf,
  scaleBands,
  shortRange,
  toneColor,
  toneInk,
} from './rating-band-view';

export interface RatingBandDetailsData {
  band: RatingBand;
  /** Every band, for the scale and the band below. */
  bands: RatingBand[];
  tone: BandTone;
  /** The last period with scored scorecards; null when none, or when they could not be read. */
  results: PeriodScores | null;
  canEdit: boolean;
}

export type RatingBandDetailsResult = 'edit';

/** One band: its range, how many landed in it last period, and where it sits on the scale. */
@Component({
  selector: 'app-rating-band-details-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    StatusBadgeComponent,
    RatingBandScaleComponent,
  ],
  template: `
    @let b = data.band;
    <header class="head">
      <span
        class="badge"
        aria-hidden="true"
        [style.background-color]="color(data.tone)"
        [style.color]="ink(data.tone)"
        >{{ score(b.minScore) }}</span
      >
      <div class="head__text">
        <h2 mat-dialog-title>{{ b.label }}</h2>
        <p>
          <app-status-badge [status]="b.status" />
          <span>{{ range() }}{{ b.description ? ' · ' + b.description : '' }}</span>
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <dl class="stats">
        <div class="stat">
          <dt>Score range</dt>
          <dd>{{ range() }}</dd>
        </div>
        <div class="stat">
          <dt>Last period{{ data.results ? ' (' + data.results.periodName + ')' : '' }}</dt>
          <dd>{{ landed() ? landed()!.count + ' of ' + landed()!.total : '–' }}</dd>
        </div>
        <div class="stat">
          <dt>Share</dt>
          <dd>{{ landed() ? landed()!.pct + '%' : '–' }}</dd>
        </div>
      </dl>

      <p class="description" [class.description--empty]="!b.description">
        {{ b.description || 'No description.' }}
      </p>

      <section aria-labelledby="band-scale-title">
        <h3 id="band-scale-title" class="eyebrow">On the scale</h3>
        <app-rating-band-scale [scale]="scale()" [highlight]="b.id" />
        <p class="note">{{ note() }}</p>
      </section>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" [mat-dialog-close]="'edit'">
          <mat-icon>edit</mat-icon>Edit band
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
    .badge {
      display: inline-flex;
      flex: none;
      align-items: center;
      justify-content: center;
      min-width: 46px;
      height: 46px;
      padding: 0 6px;
      box-sizing: border-box;
      border-radius: 10px;
      font-size: 16px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .head__text {
      flex: 1;
      min-width: 0;
    }
    .head__text p {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin: 4px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    h2[mat-dialog-title] {
      margin: 0;
      padding: 0;
      font-size: 19px;
      font-weight: 700;
      line-height: 24px;
      color: var(--mat-sys-on-surface);
    }
    h2[mat-dialog-title]::before {
      display: none;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 18px;
      padding: 20px 22px !important;
      max-height: 72vh;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin: 0;
    }
    .stat {
      padding: 10px 14px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .stat dt {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stat dd {
      margin: 2px 0 0;
      font-size: 20px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .description {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
      color: var(--mat-sys-on-surface);
    }
    .description--empty {
      color: var(--mat-sys-on-surface-variant);
      font-style: italic;
    }
    .eyebrow {
      margin: 0 0 8px;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .note {
      margin: 10px 0 0;
      font-size: 12.5px;
      line-height: 1.45;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    @media (max-width: 599.98px) {
      .stats {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class RatingBandDetailsDialogComponent {
  protected readonly data = inject<RatingBandDetailsData>(MAT_DIALOG_DATA);

  protected readonly scale = computed(() => scaleBands(this.data.bands));
  private readonly entry = computed(
    () => this.scale().find((s) => s.band.id === this.data.band.id) ?? null,
  );

  protected readonly range = computed(() => {
    const e = this.entry();
    return e ? shortRange(e) : `${formatScore(this.data.band.minScore)}+ (not used)`;
  });

  protected readonly landed = computed(() => {
    const r = this.data.results;
    if (!r) return null;
    const l = landing(r.scores, this.data.bands);
    const count = l.counts.get(this.data.band.id) ?? 0;
    return { count, total: l.total, pct: percentOf(count, l.total) };
  });

  /** Where the edges fall once a score is rounded, or what happens while the band is inactive. */
  protected readonly note = computed(() => {
    const b = this.data.band;
    const e = this.entry();
    if (!e) {
      const instead = bandFor(b.minScore, this.data.bands);
      return `This band is inactive, so it labels no score: a score of ${formatScore(b.minScore)} gets ${
        instead ? instead.label : 'no label'
      }. Activate it to use it again.`;
    }
    const upTo = e.to === null ? 'up' : `to ${formatScore(e.to - 0.01)}`;
    return `Scores are rounded to 2 decimals, so anything from ${formatScore(e.from)} ${upTo} is ${b.label}.`;
  });

  protected readonly score = formatScore;
  protected readonly color = toneColor;
  protected readonly ink = toneInk;
}
