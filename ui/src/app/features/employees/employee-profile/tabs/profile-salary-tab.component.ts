import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { EmployeeSalaryDataService } from '../../../../core/services/data/employee-extras-data.services';
import { errorMessage } from '../../../../core/services/ui-notification.service';
import { MoneyPipe } from '../../../../shared/pipes/money.pipe';
import { safeValue } from '../../../../shared/utilities/resource-value';

@Component({
  selector: 'app-profile-salary-tab',
  imports: [DecimalPipe, MoneyPipe, MatIconModule, MatProgressBarModule, RouterLink],
  template: `
    @if (errorText()) {
      <p class="banner banner--error" role="alert">{{ errorText() }}</p>
    } @else if (!summary()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading salary" />
    } @else {
      @let s = summary()!;
      @let b = band()!;
      <p class="banner" role="note">
        <mat-icon aria-hidden="true">science</mat-icon>
        <span
          >All salary figures on this tab are <strong>sample data</strong> from demonstration
          rules.</span
        >
      </p>

      <div class="grid">
        <section class="p-card" aria-labelledby="sal-monthly">
          <div class="p-card__head">
            <div>
              <h2 id="sal-monthly">Monthly salary</h2>
              <p>Grade {{ s.gradeCode }} · {{ s.gradeName }} · sample figures</p>
            </div>
            <a routerLink="/payroll/employee-salaries" class="p-link">Salary assignments →</a>
          </div>
          <div class="p-card__body">
            <table class="pay">
              <caption class="cdk-visually-hidden">
                Monthly salary breakdown
              </caption>
              <tbody>
                <tr class="group group--earn">
                  <th scope="colgroup" colspan="2">Earnings</th>
                </tr>
                <tr>
                  <th scope="row">
                    <span class="line__name">Basic salary</span>
                    <span class="line__rule">From salary assignment</span>
                  </th>
                  <td>{{ s.basic | money }}</td>
                </tr>
                <tr>
                  <th scope="row">
                    <span class="line__name">Allowances</span>
                    <span class="line__rule">All allowances of the salary structure</span>
                  </th>
                  <td>{{ s.allowances | money }}</td>
                </tr>
                <tr class="gross">
                  <th scope="row">Gross salary</th>
                  <td>{{ s.gross | money }}</td>
                </tr>
                <tr class="group group--deduct">
                  <th scope="colgroup" colspan="2">Deductions</th>
                </tr>
                <tr class="last">
                  <th scope="row">
                    <span class="line__name">Deductions</span>
                    <span class="line__rule">Tax and contributions (sample rules)</span>
                  </th>
                  <td class="minus">− {{ s.deductions | money }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr class="net">
                  <th scope="row">
                    <span class="net__label">Net salary · per month</span>
                    <span class="net__calc"
                      >Gross {{ s.gross | money }} − deductions {{ s.deductions | money }}</span
                    >
                  </th>
                  <td>{{ s.net | money }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section class="p-card" aria-labelledby="sal-band">
          <div class="p-card__head"><h2 id="sal-band">Position in grade band</h2></div>
          <div class="p-card__body">
            <p class="band__headline">
              <strong>{{ s.bandPosition }}%</strong> through the {{ s.gradeCode }} band
            </p>
            <div
              class="band__track"
              role="img"
              [attr.aria-label]="'Basic salary position in grade band: ' + s.bandPosition + '%'"
            >
              <span class="band__marker" [style.left.%]="b.marker"></span>
            </div>
            <p class="band__scale">
              <span>Min {{ s.bandMin | number: '1.0-0' }}</span>
              <span>Mid {{ b.mid | number: '1.0-0' }}</span>
              <span>Max {{ s.bandMax | number: '1.0-0' }}</span>
            </p>
            <p class="band__note">
              Basic salary of <strong>{{ s.basic | number: '1.0-0' }}</strong> is
              {{ b.relation }} the band midpoint{{
                b.room > 0 ? ', with' : ', and at or above the maximum of the band.'
              }}
              @if (b.room > 0) {
                <strong>{{ b.room | number: '1.0-0' }}</strong> of room left before the maximum.
              }
            </p>

            <details class="how">
              <summary>How these figures are worked out</summary>
              <ul>
                @for (a of s.assumptions; track a) {
                  <li>{{ a }}</li>
                }
              </ul>
            </details>
          </div>
        </section>
      </div>
    }
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    .banner {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 14px;
      padding: 9px 14px;
      border: 1px solid color-mix(in srgb, var(--app-on-warning-container) 18%, transparent);
      border-radius: var(--app-radius-md);
      background: var(--app-warning-container);
      color: var(--app-on-warning-container);
      font-size: 12.5px;

      mat-icon {
        flex: none;
        font-size: 18px;
        width: 18px;
        height: 18px;
      }
      &--error {
        border-color: color-mix(in srgb, var(--mat-sys-error) 30%, transparent);
        background: var(--mat-sys-error-container);
        color: var(--mat-sys-on-error-container);
      }
    }
    .grid {
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      gap: 14px;
      align-items: start;
    }

    // Monthly salary
    .pay {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      font-size: 12.5px;

      th {
        font-weight: 400;
        text-align: left;
      }
      th,
      td {
        padding: 7px 0;
        vertical-align: top;
      }
      td {
        font-weight: 700;
        text-align: right;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
    }
    .group th {
      padding: 10px 0 4px;
      font-size: 10.5px;
      font-weight: 800;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .group--earn th {
      color: light-dark(#15803d, #4ade80);
    }
    .group--deduct th {
      color: var(--mat-sys-error);
    }
    .line__name {
      display: block;
      font-weight: 600;
      color: var(--mat-sys-on-surface);
    }
    .line__rule {
      display: block;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .gross th,
    .gross td {
      padding-top: 10px;
      padding-bottom: 10px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-weight: 800;
    }
    .minus {
      color: var(--mat-sys-error);
    }
    // Net salary: a dark box made of the footer row's cells.
    .net th,
    .net td {
      padding: 14px 16px;
      background: var(--app-color-primary);
      color: #fff;
      vertical-align: middle;
    }
    .net th {
      border-radius: 12px 0 0 12px;
    }
    .net td {
      border-radius: 0 12px 12px 0;
      font-size: 22px;
      font-weight: 800;
      letter-spacing: -0.01em;
    }
    .last th,
    .last td {
      padding-bottom: 16px;
    }
    .net__label {
      display: block;
      font-weight: 700;
    }
    .net__calc {
      display: block;
      font-size: 11px;
      opacity: 0.8;
    }

    // Grade band
    .band__headline {
      margin: 0 0 12px;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);

      strong {
        margin-right: 4px;
        font-size: 26px;
        font-weight: 800;
        letter-spacing: -0.02em;
        color: var(--mat-sys-on-surface);
      }
    }
    .band__track {
      position: relative;
      height: 8px;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--app-color-accent-light), var(--app-color-primary));
    }
    .band__marker {
      position: absolute;
      top: 50%;
      width: 16px;
      height: 16px;
      border: 3px solid var(--app-color-primary);
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 4px rgb(0 0 0 / 25%);
      transform: translate(-50%, -50%);
    }
    .band__scale {
      display: flex;
      justify-content: space-between;
      margin: 8px 0 12px;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);
    }
    .band__note {
      margin: 0 0 14px;
      font-size: 12.5px;
      line-height: 1.5;
      color: var(--mat-sys-on-surface);
    }
    .how {
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-low);
      font-size: 12px;

      summary {
        padding: 9px 12px;
        font-weight: 700;
        cursor: pointer;
      }
      ul {
        margin: 0;
        padding: 0 14px 12px 30px;
        line-height: 1.6;
        color: var(--mat-sys-on-surface-variant);
      }
    }

    @media (max-width: 899.98px) {
      .grid {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class ProfileSalaryTabComponent {
  readonly employeeId = input.required<number>();
  private readonly salaryApi = inject(EmployeeSalaryDataService);

  private readonly resource = rxResource({
    params: () => ({ id: this.employeeId() }),
    stream: ({ params }) => this.salaryApi.getSummary(params.id),
  });
  protected readonly summary = computed(() => safeValue(this.resource) ?? null);
  protected readonly errorText = computed(() =>
    this.resource.error() ? errorMessage(this.resource.error()) : '',
  );

  /** Midpoint, marker position (0–100) and room to the maximum of the grade band. */
  protected readonly band = computed(() => {
    const s = this.summary();
    if (!s) {
      return null;
    }
    const mid = (s.bandMin + s.bandMax) / 2;
    return {
      mid,
      marker: Math.min(100, Math.max(0, s.bandPosition)),
      relation: s.basic > mid ? 'above' : s.basic < mid ? 'below' : 'at',
      room: s.bandMax - s.basic,
    };
  });
}
