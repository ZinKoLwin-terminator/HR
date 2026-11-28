import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { KpiCategoryIconComponent } from './kpi-category-icon.component';
import { CategoryRow } from './kpi-category-view';

export interface KpiCategoryDetailsData {
  row: CategoryRow;
  /** False when the KPI templates could not be read: the KPI figures are then unknown. */
  kpisKnown: boolean;
  canEdit: boolean;
  /** Offers the link to add a KPI (`kpi-setup:Create` on an active category). */
  canAddKpi: boolean;
}

/** What the dialog closes with: open the edit form, or go to the KPI templates to add one. */
export type KpiCategoryDetailsResult = 'edit' | 'add-kpi';

/** One category: its description, KPI figures and the KPIs (KPI templates) in it. */
@Component({
  selector: 'app-kpi-category-details-dialog',
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    StatusBadgeComponent,
    KpiCategoryIconComponent,
  ],
  template: `
    @let row = data.row;
    @let c = row.category;
    <header class="head">
      <app-kpi-category-icon class="head__icon" [name]="c.name" [code]="c.code" />
      <div class="head__text">
        <h2 mat-dialog-title>{{ c.name }}</h2>
        <p>
          <app-status-badge [status]="c.status" />
          @if (data.kpisKnown) {
            <span
              >{{ row.kpis.length }} KPI{{ row.kpis.length === 1 ? '' : 's' }} ·
              {{ row.activeKpis }} active</span
            >
          }
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <section class="summary">
        <p class="description" [class.description--empty]="!c.description">
          {{ c.description || 'No description.' }}
        </p>
        @if (data.kpisKnown) {
          <dl class="stats">
            <div class="stat">
              <dt>KPIs</dt>
              <dd>{{ row.kpis.length }}</dd>
            </div>
            <div class="stat">
              <dt>Active KPIs</dt>
              <dd>{{ row.activeKpis }}</dd>
            </div>
            <div class="stat">
              <dt>Avg. default weight</dt>
              <dd>{{ row.averageWeight === null ? '–' : row.averageWeight + '%' }}</dd>
            </div>
          </dl>
        }
        <p class="meta">
          Code <span class="mono">{{ c.code }}</span>
        </p>
      </section>

      <section class="kpis" aria-labelledby="category-kpis-title">
        <header class="kpis__head">
          <h3 id="category-kpis-title">KPIs in this category</h3>
          @if (data.kpisKnown) {
            <span>{{ row.kpis.length }} KPI{{ row.kpis.length === 1 ? '' : 's' }}</span>
          }
        </header>
        @if (!data.kpisKnown) {
          <p class="kpis__empty">The KPI templates could not be loaded.</p>
        } @else if (row.kpis.length === 0) {
          <p class="kpis__empty">No KPI templates use this category yet.</p>
        } @else {
          <ul class="kpis__list">
            @for (kpi of row.kpis; track kpi.id) {
              <li class="kpi" [class.kpi--inactive]="kpi.status !== 'Active'">
                <div class="kpi__text">
                  <strong>{{ kpi.name }}</strong>
                  <span>
                    <span class="mono">{{ kpi.code }}</span> · weight {{ kpi.defaultWeight }}% ·
                    {{ kpi.frequency }}
                    @if (kpi.status !== 'Active') {
                      · Inactive
                    }
                  </span>
                </div>
                <span class="chip">{{ kpi.scoringMethod }}</span>
              </li>
            }
          </ul>
        }
        @if (data.canAddKpi) {
          <button mat-button type="button" class="kpis__add" [mat-dialog-close]="'add-kpi'">
            <mat-icon>add</mat-icon>Add a KPI template
          </button>
        }
      </section>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" [mat-dialog-close]="'edit'">
          <mat-icon>edit</mat-icon>Edit category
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
    .head__icon {
      --icon-size: 46px;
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
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
      gap: 22px;
      padding: 20px 22px !important;
      max-height: 72vh;
    }
    .summary {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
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
    .stats {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin: 0;
    }
    .stat {
      padding: 10px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
    }
    .stat dt {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .stat dd {
      margin: 2px 0 0;
      font-size: 20px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: var(--mat-sys-on-surface);
    }
    .meta {
      margin: 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .mono {
      font-family: var(--app-font-mono, ui-monospace, 'SFMono-Regular', Consolas, monospace);
      letter-spacing: 0.02em;
    }
    .kpis {
      display: flex;
      flex-direction: column;
      min-width: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      overflow: hidden;
    }
    .kpis__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 10px 14px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .kpis__head h3 {
      margin: 0;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .kpis__head span {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .kpis__empty {
      margin: 0;
      padding: 18px 14px;
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .kpis__list {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .kpi {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .kpi--inactive {
      opacity: 0.6;
    }
    .kpi__text {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    .kpi__text strong {
      font-size: 13.5px;
      font-weight: 600;
    }
    .kpi__text > span {
      font-size: 11.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .chip {
      flex: none;
      padding: 3px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      white-space: nowrap;
      color: var(--mat-sys-on-surface);
      background: color-mix(in srgb, var(--app-color-primary) 8%, var(--mat-sys-surface));
    }
    .kpis__add {
      align-self: flex-start;
      margin: 6px 6px;
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    @media (max-width: 719.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class KpiCategoryDetailsDialogComponent {
  protected readonly data = inject<KpiCategoryDetailsData>(MAT_DIALOG_DATA);
}
