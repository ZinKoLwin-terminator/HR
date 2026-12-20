import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { PolicyRuleRow } from '../../../core/utilities/policy-scope';
import { StatusBadgeComponent } from '../status-badge/status-badge.component';

/**
 * Every saved rule of a per-company rule page as cards, so HR sees at a glance which company
 * follows which rule. Choosing a row opens that rule in the form below (the same as "Applies to").
 */
@Component({
  selector: 'app-policy-rules',
  imports: [MatButtonModule, MatIconModule, StatusBadgeComponent],
  template: `
    <section class="panel" aria-labelledby="rules-heading">
      <div class="head">
        <h2 id="rules-heading">Rules</h2>
        @if (addable()) {
          <button
            mat-stroked-button
            class="add-btn"
            type="button"
            [disabled]="locked() || !canAdd()"
            [attr.title]="canAdd() ? null : 'Every company already has a rule'"
            (click)="add.emit()"
          >
            <mat-icon>add</mat-icon>New rule
          </button>
        }
      </div>
      @if (rows().length) {
        <ul class="cards">
          @for (r of rows(); track r.scope) {
            <li class="card" [class.is-open]="r.scope === selected()">
              <div class="top">
                <h3>{{ r.appliesTo }}</h3>
                <app-status-badge [status]="r.status" [tone]="r.tone" />
              </div>
              <p class="detail">{{ r.detail }}</p>
              <p class="from">
                From {{ r.from }}
                @if (!r.started) {
                  <span class="later">not started yet</span>
                }
              </p>
              <div class="open">
                @if (r.scope === selected()) {
                  <span class="showing">Shown beside</span>
                } @else {
                  <button
                    mat-button
                    class="open-btn"
                    type="button"
                    [disabled]="locked()"
                    [attr.aria-label]="'Open the rule for ' + r.appliesTo"
                    (click)="pick.emit(r.scope)"
                  >
                    Open<mat-icon iconPositionEnd>chevron_right</mat-icon>
                  </button>
                }
              </div>
            </li>
          }
        </ul>
        <p class="note">
          {{
            locked()
              ? 'Save or reset the form to open another rule.'
              : 'A company without its own rule follows All companies.'
          }}
        </p>
      } @else {
        <p class="note">No rule saved yet. Save one below.</p>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      max-width: 960px;
      margin-bottom: 16px;
    }
    .panel {
      padding: 16px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    h2 {
      margin: 0;
      font: var(--mat-sys-title-medium);
    }
    .add-btn {
      --mat-button-outlined-container-height: 32px;
      --mat-button-outlined-label-text-size: 13px;
    }
    .cards {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .card {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 2px 12px;
      align-items: center;
      padding: 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
    }
    .card {
      position: relative;
    }
    .card.is-open {
      background: var(--apex-tint);
      border-color: var(--apex-gold);
      color: var(--apex-active-ink);
    }
    .card.is-open::before {
      content: '';
      position: absolute;
      top: 50%;
      left: 0;
      width: 3px;
      height: 60%;
      border-radius: 0 4px 4px 0;
      transform: translateY(-50%);
      background: var(--apex-gold);
    }
    .card.is-open .from,
    .card.is-open .showing {
      color: var(--apex-active-ink);
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      grid-column: 1;
    }
    h3 {
      margin: 0;
      font: var(--mat-sys-title-small);
    }
    .detail,
    .from {
      grid-column: 1;
      margin: 0;
      font: var(--mat-sys-body-medium);
    }
    .from {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
    .later {
      margin-left: 6px;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-error);
    }
    .open {
      grid-column: 2;
      grid-row: 1 / span 3;
      white-space: nowrap;
    }
    .open-btn {
      --mat-button-text-container-height: 28px;
      --mat-button-text-label-text-size: 12px;
      padding-inline: 8px 2px;
      min-width: 0;
      color: var(--apex-active-ink);
    }
    .open-btn .mat-icon {
      width: 18px;
      height: 18px;
      font-size: 18px;
    }
    .showing {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    .note {
      margin: 8px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    .visually-hidden {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
  `,
})
export class PolicyRulesComponent {
  readonly rows = input.required<readonly PolicyRuleRow[]>();
  /** The scope shown in the form: a company id, or 0 for All companies. */
  readonly selected = input.required<number>();
  /** True while the form has unsaved changes: another rule cannot be opened. */
  readonly locked = input(false);
  readonly pick = output<number>();
  /** Shows the "New rule" button. */
  readonly addable = input(false);
  /** False when every scope already has a rule. */
  readonly canAdd = input(true);
  readonly add = output<void>();
}
