import { Component, computed, input, model } from '@angular/core';
import { SalaryComponent } from '../../../core/models/payroll.models';
import { amountText } from '../salary-components/salary-component-utils';
import { PREVIEW_BASICS, chipText, payPreview } from './salary-structure-utils';

let nextId = 0;

/**
 * Payslip-style example for a set of components: Basic → earnings → Gross → deductions → Net, on a
 * monthly basic the user picks. Worked out with the payroll rules; sample figures only.
 */
@Component({
  selector: 'app-structure-pay-preview',
  template: `
    @let p = preview();
    <section class="pp" [attr.aria-labelledby]="titleId">
      <header class="pp__head">
        <div class="pp__top">
          <h3 class="pp__title" [id]="titleId">Pay preview</h3>
          <span class="pp__hint" [id]="titleId + '-hint'">Monthly basic</span>
        </div>
        <div class="pp__basics" role="radiogroup" [attr.aria-labelledby]="titleId + '-hint'">
          @for (b of basics; track b) {
            <button
              type="button"
              role="radio"
              class="pp__basic"
              [class.is-on]="basic() === b"
              [attr.aria-checked]="basic() === b"
              (click)="basic.set(b)"
            >
              {{ amount(b) }}
            </button>
          }
        </div>
      </header>

      <dl class="pp__lines" aria-live="polite">
        <div class="pp__row">
          <dt>Basic salary</dt>
          <dd>{{ amount(p.basic) }}</dd>
        </div>
        @for (l of p.earnings; track l.component.id) {
          <div class="pp__row pp__row--sub">
            <dt>
              {{ l.component.name }} <span class="pp__basis">· {{ chip(l.component) }}</span>
            </dt>
            <dd class="plus">+ {{ amount(l.amount) }}</dd>
          </div>
        }
        <div class="pp__row pp__row--total">
          <dt>Gross pay</dt>
          <dd>{{ amount(p.gross) }}</dd>
        </div>
        @for (l of p.deductions; track l.component.id) {
          <div class="pp__row pp__row--sub">
            <dt>
              {{ l.component.name }} <span class="pp__basis">· {{ chip(l.component) }}</span>
            </dt>
            <dd class="minus">– {{ amount(l.amount) }}</dd>
          </div>
        }
      </dl>
      @if (!p.earnings.length && !p.deductions.length) {
        <p class="pp__empty">Pick components to see the breakdown.</p>
      }

      <div class="pp__net">
        <span>Net pay</span>
        <strong>{{ currency() }} {{ amount(p.net) }}</strong>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
      --plus: light-dark(#0f766e, #5eead4);
      --minus: light-dark(#c62828, #fca5a5);
    }
    .pp {
      overflow: hidden;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 14px;
      background: var(--mat-sys-surface);
    }
    .pp__head {
      padding: 14px 16px 12px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-low);
    }
    .pp__top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .pp__title {
      margin: 0;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--mat-sys-on-surface-variant);
    }
    .pp__hint {
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pp__basics {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .pp__basic {
      height: 30px;
      padding: 0 11px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: 999px;
      background: var(--mat-sys-surface);
      color: var(--mat-sys-on-surface);
      font: inherit;
      font-size: 12.5px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .pp__basic:hover:not(.is-on) {
      background: var(--mat-sys-surface-container);
    }
    .pp__basic.is-on {
      border-color: var(--app-color-primary);
      background: var(--app-color-primary);
      color: var(--mat-sys-on-primary, #fff);
    }
    .pp__basic:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .pp__lines {
      margin: 0;
      padding: 8px 16px;
    }
    .pp__row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 7px 0;
      font-size: 13.5px;
      color: var(--mat-sys-on-surface);
    }
    .pp__row dt {
      min-width: 0;
    }
    .pp__row dd {
      margin: 0;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .pp__row--sub {
      padding: 4px 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pp__row--sub dd {
      font-weight: 600;
    }
    .pp__row--total {
      margin-top: 4px;
      border-top: 1px dashed var(--mat-sys-outline-variant);
      padding-top: 9px;
      font-weight: 800;
    }
    .pp__basis {
      opacity: 0.8;
    }
    .plus {
      color: var(--plus);
    }
    .minus {
      color: var(--minus);
    }
    .pp__empty {
      margin: -4px 16px 12px;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .pp__net {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 16px;
      background: color-mix(in srgb, var(--plus) 8%, var(--mat-sys-surface));
    }
    .pp__net span {
      font-size: 13.5px;
      font-weight: 800;
      color: var(--mat-sys-on-surface);
    }
    .pp__net strong {
      font-size: 22px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
      color: var(--plus);
      white-space: nowrap;
    }
  `,
})
export class StructurePayPreviewComponent {
  /** The components the structure has (or would have); inactive ones are skipped. */
  readonly components = input.required<readonly SalaryComponent[]>();
  readonly currency = input.required<string>();
  /** The monthly basic the example is worked out on; two-way so a dialog can remember it. */
  readonly basic = model(PREVIEW_BASICS[1]);

  protected readonly basics = PREVIEW_BASICS;
  protected readonly titleId = `pp-${nextId++}`;

  protected readonly preview = computed(() => payPreview(this.basic(), this.components()));

  protected amount(value: number): string {
    return amountText(value);
  }

  protected chip(component: SalaryComponent): string {
    return chipText(component);
  }
}
