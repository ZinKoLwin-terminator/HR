import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { KpiTemplate } from '../../../core/models/kpi.models';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import {
  capAdvice,
  exampleResults,
  methodChoice,
  num,
  ruleOfTemplate,
  ruleSentence,
  scoringSummary,
  targetText,
  tryResult,
  two,
  withUnit,
} from './kpi-template-view';

export interface KpiTemplateDetailsData {
  template: KpiTemplate;
  categoryName: string;
  departmentName: string;
  canEdit: boolean;
}

/** What the dialog closes with: open the edit form. */
export type KpiTemplateDetailsResult = 'edit';

/** One KPI template: its rule in one sentence, its settings, and how results turn into points. */
@Component({
  selector: 'app-kpi-template-details-dialog',
  imports: [MatDialogModule, MatButtonModule, MatIconModule, StatusBadgeComponent],
  template: `
    @let t = data.template;
    <header class="head">
      <span class="head__icon" aria-hidden="true"
        ><mat-icon>{{ summary.icon }}</mat-icon></span
      >
      <div class="head__text">
        <h2 mat-dialog-title>{{ t.name }}</h2>
        <p>
          <app-status-badge [status]="t.status" />
          <span
            ><span class="mono">{{ t.code }}</span> · {{ data.categoryName }} ·
            {{ data.departmentName }}</span
          >
        </p>
      </div>
      <button mat-icon-button type="button" aria-label="Close" mat-dialog-close>
        <mat-icon>close</mat-icon>
      </button>
    </header>

    <mat-dialog-content class="body">
      <section class="about">
        <p class="description" [class.description--empty]="!t.description">
          {{ t.description || 'No description.' }}
        </p>
        <div class="rule">
          <span class="rule__icon" aria-hidden="true"
            ><mat-icon>{{ summary.icon }}</mat-icon></span
          >
          <div>
            <strong>{{ ruleTitle }}</strong>
            <p>{{ sentence }}</p>
          </div>
        </div>
        @if (advice) {
          <p class="warn" role="note">
            <mat-icon aria-hidden="true">warning</mat-icon><span>{{ advice }}</span>
          </p>
        }
        <dl class="facts">
          <div>
            <dt>Category</dt>
            <dd>{{ data.categoryName }}</dd>
          </div>
          <div>
            <dt>For</dt>
            <dd>{{ data.departmentName }}</dd>
          </div>
          <div>
            <dt>Scoring method</dt>
            <dd>{{ method.label }}</dd>
          </div>
          <div>
            <dt>Direction</dt>
            <dd>{{ directionText }}</dd>
          </div>
          <div>
            <dt>Result entered as</dt>
            <dd>{{ typeText }}</dd>
          </div>
          <div>
            <dt>{{ t.scoringMethod === 'Range Based' ? 'Range' : 'Default target' }}</dt>
            <dd>{{ target }}</dd>
          </div>
          @if (t.scoringMethod === 'Rating Based') {
            <div>
              <dt>Top of the scale</dt>
              <dd>{{ num(t.maxRating ?? 0) }}</dd>
            </div>
          }
          <div>
            <dt>Cap</dt>
            <dd>{{ t.maxAchievementPct === null ? 'No cap' : num(t.maxAchievementPct) + '%' }}</dd>
          </div>
          <div>
            <dt>Default weight · frequency</dt>
            <dd>{{ num(t.defaultWeight) }}% · {{ t.frequency }}</dd>
          </div>
        </dl>
      </section>

      <section class="points" aria-labelledby="points-title">
        <header class="points__head">
          <h3 id="points-title">How results turn into points</h3>
          <p>
            Weight {{ num(t.defaultWeight) }}%, so 100% achievement earns
            {{ num(t.defaultWeight) }} points
          </p>
        </header>
        <table class="table">
          <caption class="cdk-visually-hidden">
            Example results with their achievement and points
          </caption>
          <thead>
            <tr>
              <th scope="col">Result</th>
              <th scope="col">Achievement</th>
              <th scope="col" class="num">Points</th>
            </tr>
          </thead>
          <tbody>
            @for (row of examples; track row.actual) {
              <tr>
                <td class="result">{{ row.label }}</td>
                <td>
                  @if (row.result.ok) {
                    <span class="ach" [class.ach--full]="row.result.achievement >= 100"
                      >{{ two(row.result.achievement) }}%</span
                    >
                    <span class="formula"
                      >{{ row.result.formula
                      }}{{ row.result.note ? ' → ' + row.result.note.toLowerCase() : '' }}</span
                    >
                  } @else {
                    <span class="formula">{{ row.result.message }}</span>
                  }
                </td>
                <td class="num">{{ row.result.ok ? two(row.result.points) : '—' }}</td>
              </tr>
            }
          </tbody>
        </table>
        <p class="points__foot">
          Points = achievement × weight ÷ 100. A scorecard's points add up to the overall score.
        </p>
      </section>
    </mat-dialog-content>

    <mat-dialog-actions class="foot">
      <span class="foot__note">Assigning copies it, so scorecards keep their own settings</span>
      <span class="spacer"></span>
      <button mat-stroked-button type="button" mat-dialog-close>Close</button>
      @if (data.canEdit) {
        <button mat-flat-button type="button" [mat-dialog-close]="'edit'">
          <mat-icon>edit</mat-icon>Edit template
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
    .head__icon,
    .rule__icon {
      display: inline-grid;
      flex: none;
      place-items: center;
      border-radius: 10px;
      color: light-dark(#0f766e, #5eead4);
      background: light-dark(#e6f4f1, color-mix(in srgb, #0f766e 30%, transparent));
    }
    .head__icon {
      width: 46px;
      height: 46px;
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
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 22px;
      padding: 20px 22px !important;
      max-height: 74vh;
    }
    .about {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
    }
    .description {
      margin: 0;
      font-size: 14px;
      line-height: 1.5;
    }
    .description--empty {
      color: var(--mat-sys-on-surface-variant);
      font-style: italic;
    }
    .rule {
      display: flex;
      gap: 12px;
      padding: 12px 14px;
      border: 1px solid light-dark(#bfdbfe, color-mix(in srgb, #3b82f6 40%, transparent));
      border-radius: var(--app-radius-md);
      background: light-dark(#eff6ff, color-mix(in srgb, #3b82f6 14%, transparent));
      color: light-dark(#1e3a8a, #bfdbfe);
    }
    .rule__icon {
      width: 30px;
      height: 30px;
      color: light-dark(#1e3a8a, #bfdbfe);
      background: light-dark(#ffffff, color-mix(in srgb, #3b82f6 24%, transparent));
    }
    .rule__icon mat-icon {
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .rule strong {
      font-size: 14px;
    }
    .rule p {
      margin: 2px 0 0;
      font-size: 13px;
      line-height: 1.45;
    }
    .warn {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      margin: 0;
      padding: 10px 12px;
      border-radius: var(--app-radius-md);
      font-size: 12.5px;
      background: light-dark(#fffbeb, color-mix(in srgb, #f59e0b 18%, transparent));
      color: light-dark(#92400e, #fcd34d);
    }
    .warn mat-icon {
      flex: none;
      font-size: 18px;
      width: 18px;
      height: 18px;
    }
    .facts {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      overflow: hidden;
    }
    .facts > div {
      padding: 9px 14px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .facts > div:nth-child(odd) {
      border-right: 1px solid var(--mat-sys-outline-variant);
    }
    .facts dt {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .facts dd {
      margin: 2px 0 0;
      font-size: 13.5px;
      font-weight: 600;
    }
    .mono {
      font-family: var(--app-font-mono, ui-monospace, 'SFMono-Regular', Consolas, monospace);
      letter-spacing: 0.02em;
    }
    .points {
      align-self: start;
      min-width: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      overflow: hidden;
    }
    .points__head {
      padding: 12px 16px;
      background: var(--mat-sys-surface-container-low);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .points__head h3 {
      margin: 0;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .points__head p {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .table {
      width: 100%;
      border-collapse: collapse;
    }
    .table th {
      padding: 10px 16px;
      text-align: left;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    .table td {
      padding: 10px 16px;
      vertical-align: middle;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-variant-numeric: tabular-nums;
    }
    .num {
      text-align: right !important;
      font-weight: 700;
    }
    .result {
      font-weight: 700;
      white-space: nowrap;
    }
    .ach {
      display: block;
      font-weight: 700;
    }
    .ach--full {
      color: light-dark(#047857, #6ee7b7);
    }
    .formula {
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .points__foot {
      margin: 0;
      padding: 10px 16px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .foot {
      gap: 8px;
      padding: 12px 22px !important;
      border-top: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .foot__note {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .spacer {
      flex: 1;
    }
    @media (max-width: 759.98px) {
      .body {
        grid-template-columns: minmax(0, 1fr);
      }
      .foot__note {
        display: none;
      }
    }
  `,
})
export class KpiTemplateDetailsDialogComponent {
  protected readonly data = inject<KpiTemplateDetailsData>(MAT_DIALOG_DATA);
  protected readonly num = num;
  protected readonly two = two;

  private readonly t = this.data.template;
  private readonly rule = ruleOfTemplate(this.t);
  protected readonly summary = scoringSummary(this.t);
  protected readonly method = methodChoice(this.t.scoringMethod);
  protected readonly sentence = ruleSentence(this.rule, this.t.unit);
  protected readonly advice = capAdvice(this.rule);
  protected readonly target = targetText(this.t);
  protected readonly ruleTitle = `${this.summary.title} · ${this.method.label}`;
  protected readonly directionText =
    this.t.scoringMethod === 'Rating Based' || this.t.scoringMethod === 'Boolean'
      ? 'Not used'
      : this.t.scoringMethod === 'Range Based'
        ? 'Inside the range'
        : this.summary.title;
  protected readonly typeText =
    this.t.measurementType === 'Boolean' ? 'Yes / no' : this.t.measurementType;

  protected readonly examples = exampleRows(this.t);
}

/** The example rows of the details table: a few results, scored as a scorecard would. */
export function exampleRows(t: KpiTemplate) {
  const rule = ruleOfTemplate(t);
  return exampleResults(rule, t.measurementType).map((actual) => ({
    actual,
    label:
      t.scoringMethod === 'Boolean'
        ? actual === 1
          ? 'Done'
          : 'Not done'
        : withUnit(actual, t.unit),
    result: tryResult(rule, t.defaultWeight, actual),
  }));
}
