import { Component, computed, effect, input, signal } from '@angular/core';
import { KpiMeasurementType } from '../../../core/models/kpi.models';
import { KpiRuleInput } from '../../../core/utilities/kpi-calculation';
import { exampleResults, num, parseNumber, tryResult, two } from './kpi-template-view';

/**
 * "Try a result": type (or pick) a result and see its achievement and points with the working.
 * The figures use the same calculation as the scorecards (see `kpi-template-view`).
 */
@Component({
  selector: 'app-kpi-try-result',
  template: `
    <section class="try" aria-labelledby="try-title">
      <div class="try__head">
        <h3 id="try-title">Try a result</h3>
        <p>{{ ready() ? sentence() : 'Finish the scoring settings to try a result.' }}</p>

        @if (rule().scoringMethod === 'Boolean') {
          <div class="picks picks--wide" role="group" aria-label="Result">
            <button
              type="button"
              class="pick"
              [class.pick--on]="actualText() === '1'"
              [attr.aria-pressed]="actualText() === '1'"
              (click)="actualText.set('1')"
            >
              Done
            </button>
            <button
              type="button"
              class="pick"
              [class.pick--on]="actualText() === '0'"
              [attr.aria-pressed]="actualText() === '0'"
              (click)="actualText.set('0')"
            >
              Not done
            </button>
          </div>
        } @else {
          <label class="actual">
            <span class="actual__label">Actual</span>
            <input
              id="try-actual"
              inputmode="decimal"
              autocomplete="off"
              [value]="actualText()"
              (input)="actualText.set($any($event.target).value)"
            />
            @if (unit()) {
              <span class="actual__unit">{{ unit() }}</span>
            }
          </label>
          @if (ready() && picks().length > 0) {
            <div class="picks" role="group" aria-label="Quick results">
              @for (p of picks(); track p) {
                <button
                  type="button"
                  class="pick"
                  [class.pick--on]="actualValue() === p"
                  [attr.aria-pressed]="actualValue() === p"
                  (click)="actualText.set(String(p))"
                >
                  {{ pickLabel(p) }}
                </button>
              }
            </div>
          }
        }
      </div>

      <dl class="figures" aria-live="polite">
        <div class="figure">
          <dt>Achievement</dt>
          <dd class="figure__main">{{ result()?.ok ? two(achievement()) + '%' : '—' }}</dd>
        </div>
        <div class="figure">
          <dt>Points</dt>
          <dd>
            <span class="figure__main figure__main--light">{{
              result()?.ok ? two(points()) : '—'
            }}</span>
            <span class="figure__of"> / {{ num(weight()) }}</span>
          </dd>
        </div>
      </dl>

      <div class="working">
        @let r = result();
        @if (r && r.ok) {
          <p>Achievement: {{ r.formula }}</p>
          @if (r.note) {
            <p class="working__note">{{ r.note }}</p>
          }
          <p>Points: {{ two(r.achievement) }} × {{ num(weight()) }} ÷ 100</p>
        } @else if (r && !r.ok) {
          <p class="working__error">{{ r.message }}</p>
        } @else if (ready()) {
          <p>Enter a result to see its score.</p>
        }
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .try {
      overflow: hidden;
      border-radius: var(--app-radius-lg, 14px);
      color: #e2e8f0;
      background: light-dark(#0f3a5f, #0c2a45);
    }
    .try__head {
      padding: 16px 18px;
    }
    h3 {
      margin: 0;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #cbd5e1;
    }
    .try__head p {
      margin: 6px 0 12px;
      font-size: 13px;
      line-height: 1.45;
      color: #f1f5f9;
    }
    .actual {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 10px;
      background: #ffffff;
      color: #0f172a;
    }
    .actual:focus-within {
      outline: 2px solid var(--app-color-accent-light);
      outline-offset: 2px;
    }
    .actual__label {
      font-size: 12px;
      font-weight: 600;
      color: #475569;
    }
    .actual input {
      flex: 1;
      min-width: 0;
      border: 0;
      outline: 0;
      background: transparent;
      font: inherit;
      font-size: 18px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: #0f172a;
    }
    .actual__unit {
      font-size: 12px;
      color: #64748b;
    }
    .picks {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 10px;
    }
    .picks--wide .pick {
      flex: 1;
      height: 40px;
      font-size: 14px;
    }
    .pick {
      min-width: 36px;
      height: 30px;
      padding: 0 10px;
      border: 1px solid rgb(255 255 255 / 25%);
      border-radius: 999px;
      background: rgb(255 255 255 / 8%);
      color: #f8fafc;
      font: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .pick:hover {
      background: rgb(255 255 255 / 16%);
    }
    .pick:focus-visible {
      outline: 2px solid var(--app-color-accent-light);
      outline-offset: 2px;
    }
    .pick--on {
      border-color: var(--app-color-accent-light);
      background: var(--app-color-accent-light);
      color: #0f3a5f;
    }
    .figures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin: 0;
      border-top: 1px solid rgb(255 255 255 / 12%);
      background: rgb(255 255 255 / 5%);
    }
    .figure {
      padding: 12px 18px;
    }
    .figure + .figure {
      border-left: 1px solid rgb(255 255 255 / 12%);
    }
    .figure dt {
      font-size: 11.5px;
      color: #cbd5e1;
    }
    .figure dd {
      margin: 2px 0 0;
    }
    .figure__main {
      font-size: 26px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--app-color-accent-light);
    }
    .figure__main--light {
      color: #ffffff;
    }
    .figure__of {
      font-size: 12px;
      color: #cbd5e1;
    }
    .working {
      padding: 10px 18px 14px;
      border-top: 1px solid rgb(255 255 255 / 12%);
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .working p {
      margin: 2px 0;
    }
    .working__note {
      color: #fcd34d;
      font-weight: 600;
    }
    .working__error {
      color: #fca5a5;
    }
  `,
})
export class KpiTryResultComponent {
  readonly rule = input.required<KpiRuleInput>();
  /** False while the scoring settings are incomplete or invalid. */
  readonly ready = input.required<boolean>();
  readonly sentence = input.required<string>();
  readonly weight = input.required<number>();
  readonly unit = input<string | null>(null);
  readonly measurementType = input.required<KpiMeasurementType>();

  protected readonly num = num;
  protected readonly two = two;
  protected readonly String = String;

  protected readonly actualText = signal('');
  protected readonly actualValue = computed(() => parseNumber(this.actualText()));

  protected readonly picks = computed(() => {
    const rule = this.rule();
    if (rule.scoringMethod === 'Rating Based') {
      const max = rule.maxRating ?? 0;
      // Whole steps for a small scale; a rating can still be typed with decimals (e.g. 4.3).
      if (Number.isInteger(max) && max > 0 && max <= 10) {
        return Array.from({ length: max + 1 }, (_, i) => i);
      }
    }
    return exampleResults(rule, this.measurementType());
  });

  protected readonly result = computed(() => {
    const actual = this.actualValue();
    if (!this.ready() || actual === null) return null;
    if (Number.isNaN(actual)) return { ok: false as const, message: 'Enter a number.' };
    return tryResult(this.rule(), this.weight(), actual);
  });
  protected readonly achievement = computed(() => {
    const r = this.result();
    return r && r.ok ? r.achievement : 0;
  });
  protected readonly points = computed(() => {
    const r = this.result();
    return r && r.ok ? r.points : 0;
  });

  constructor() {
    // Start with a useful result, and again when the method changes (a rating of 99 means nothing).
    let seededFor: string | null = null;
    effect(() => {
      const rule = this.rule();
      if (!this.ready() || seededFor === rule.scoringMethod) return;
      seededFor = rule.scoringMethod;
      if (rule.scoringMethod === 'Boolean') {
        this.actualText.set('1');
        return;
      }
      const picks = this.picks();
      const start =
        rule.scoringMethod === 'Rating Based'
          ? Math.round(((rule.maxRating ?? 5) * 4) / 5)
          : (picks[Math.min(2, picks.length - 1)] ?? rule.target);
      this.actualText.set(String(start));
    });
  }

  protected pickLabel(value: number): string {
    const u = this.unit();
    return u === '%' ? `${num(value)}%` : num(value);
  }
}
