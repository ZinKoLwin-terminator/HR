import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { PolicyRuleRow } from '../../../core/utilities/policy-scope';
import { StatusBadgeComponent } from '../status-badge/status-badge.component';

/**
 * Every saved rule of a per-company rule page in one table, so HR sees at a glance which company
 * follows which rule. Choosing a row opens that rule in the form below (the same as "Applies to").
 */
@Component({
  selector: 'app-policy-rules',
  imports: [MatButtonModule, StatusBadgeComponent],
  template: `
    <section class="panel" aria-labelledby="rules-heading">
      <h2 id="rules-heading">Rules</h2>
      @if (rows().length) {
        <div class="table-wrap">
          <table aria-labelledby="rules-heading">
            <thead>
              <tr>
                <th scope="col">Applies to</th>
                <th scope="col">Status</th>
                <th scope="col">From</th>
                <th scope="col">Rule</th>
                <th scope="col"><span class="visually-hidden">Open</span></th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows(); track r.scope) {
                <tr [class.is-open]="r.scope === selected()">
                  <th scope="row">{{ r.appliesTo }}</th>
                  <td><app-status-badge [status]="r.status" [tone]="r.tone" /></td>
                  <td>
                    {{ r.from }}
                    @if (!r.started) {
                      <span class="later">not started yet</span>
                    }
                  </td>
                  <td>{{ r.detail }}</td>
                  <td class="open">
                    @if (r.scope === selected()) {
                      <span class="showing">Shown below</span>
                    } @else {
                      <button
                        mat-stroked-button
                        type="button"
                        [disabled]="locked()"
                        [attr.aria-label]="'Open the rule for ' + r.appliesTo"
                        (click)="pick.emit(r.scope)"
                      >
                        Open
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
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
    h2 {
      margin: 0 0 8px;
      font: var(--mat-sys-title-medium);
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th,
    td {
      padding: 8px;
      text-align: left;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      vertical-align: middle;
    }
    thead th {
      font: var(--mat-sys-label-medium);
      color: var(--mat-sys-on-surface-variant);
    }
    tbody th {
      font-weight: 600;
    }
    tr.is-open {
      background: var(--mat-sys-surface-container);
    }
    .later {
      display: block;
      font: var(--mat-sys-label-small);
      color: var(--mat-sys-error);
    }
    .open {
      text-align: right;
      white-space: nowrap;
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
}
