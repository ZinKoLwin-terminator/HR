import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { LeaveBalance } from '../../../../core/models/leave.models';
import { balanceYearOptions } from '../../../../core/utilities/leave-balance';
import {
  LeaveApplicationDataService,
  LeaveBalanceDataService,
  LeaveTypeDataService,
} from '../../../../core/services/data/leave-data.services';
import { errorMessage } from '../../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { StatusBadgeComponent } from '../../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../../shared/utilities/resource-value';

@Component({
  selector: 'app-profile-leave-tab',
  imports: [
    DatePipe,
    DecimalPipe,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatProgressBarModule,
    MatSelectModule,
    StatusBadgeComponent,
    EmptyStateComponent,
  ],
  template: `
    @if (data.isLoading() && !data.hasValue()) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading leave" />
    } @else if (data.error()) {
      <app-empty-state icon="error" title="Leave could not be loaded" [message]="errorText()">
        <button mat-flat-button type="button" (click)="data.reload()">Try again</button>
      </app-empty-state>
    } @else {
      <section class="p-card" aria-labelledby="lv-balance">
        <div class="p-card__head">
          <div>
            <h2 id="lv-balance">Leave balances · {{ year() }}</h2>
            <p>Approved leave counts as taken; submitted requests show as pending.</p>
          </div>
          <div class="header-tools">
            <mat-form-field subscriptSizing="dynamic" class="year-field">
              <mat-select
                aria-label="Balance year"
                [value]="year()"
                (selectionChange)="year.set($event.value)"
              >
                @for (y of yearOptions; track y) {
                  <mat-option [value]="y">{{ y }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <a routerLink="/leave/balances" class="p-link">All balances →</a>
          </div>
        </div>
        @if (balanceData.isLoading()) {
          <mat-progress-bar mode="indeterminate" aria-label="Loading leave balances" />
        }
        <div class="p-card__body">
          @if (balances().length) {
            <ul class="balances" aria-label="Leave balances">
              @for (b of balances(); track b.leaveTypeId) {
                <li class="bal">
                  <div class="bal__head">
                    <span class="bal__name" [title]="b.name">
                      <span class="dot" [style.background]="b.color" aria-hidden="true"></span
                      ><span class="bal__label">{{ b.name }}</span>
                    </span>
                  </div>
                  <p class="bal__available">
                    <span
                      ><strong>{{ b.available | number: '1.0-1' }}</strong> available</span
                    >
                    <span class="bal__entitled">of {{ b.entitled | number: '1.0-1' }} days</span>
                  </p>
                  <div
                    class="bal__bar"
                    role="img"
                    [attr.aria-label]="
                      b.name + ': ' + b.taken + ' taken, ' + b.pending + ' pending of ' + b.entitled
                    "
                  >
                    <span
                      class="bal__taken"
                      [style.width.%]="usage(b.taken, b.entitled)"
                      [style.background]="b.color"
                    ></span>
                    <span
                      class="bal__pending"
                      [style.width.%]="usage(b.pending, b.entitled)"
                      [style.background]="b.color"
                    ></span>
                  </div>
                  <p class="bal__foot">
                    Taken <strong>{{ b.taken | number: '1.0-1' }}</strong>
                    <span class="sep"></span>
                    Pending <strong>{{ b.pending | number: '1.0-1' }}</strong>
                  </p>
                </li>
              }
            </ul>
          } @else if (!balanceData.isLoading()) {
            <p class="none">No leave entitlements for {{ year() }}.</p>
          }
        </div>
      </section>

      <section class="p-card apps" aria-labelledby="lv-apps">
        <div class="p-card__head">
          <div>
            <h2 id="lv-apps">Leave history</h2>
            <p>Most recent applications</p>
          </div>
          <a routerLink="/leave/applications" class="p-link">All applications →</a>
        </div>
        @if (applications().length) {
          <div class="scroll">
            <table class="p-table">
              <caption class="cdk-visually-hidden">
                Leave applications
              </caption>
              <thead>
                <tr>
                  <th scope="col">Leave type</th>
                  <th scope="col">Dates</th>
                  <th scope="col" class="end">Days</th>
                  <th scope="col">Applied</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                @for (a of applications(); track a.id) {
                  <tr>
                    <th scope="row">
                      <span class="type">
                        <span
                          class="dot"
                          [style.background]="typeColor(a.leaveTypeId)"
                          aria-hidden="true"
                        ></span>
                        <span class="type__text">
                          <span class="type__name">{{ typeName(a.leaveTypeId) }}</span>
                          <span class="type__no">{{ a.applicationNo }}</span>
                        </span>
                      </span>
                    </th>
                    <td class="nowrap">
                      {{ a.startDate | date: 'd MMM' }}
                      @if (a.endDate !== a.startDate) {
                        – {{ a.endDate | date: 'd MMM yyyy' }}
                      } @else {
                        {{ a.startDate | date: 'yyyy' }}
                      }
                    </td>
                    <td class="num end">{{ a.days }}</td>
                    <td class="nowrap muted">{{ a.appliedOn | date: 'd MMM yyyy' }}</td>
                    <td><app-status-badge [status]="a.status" /></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <app-empty-state icon="beach_access" title="No leave applications" />
        }
      </section>
    }
  `,
  styleUrl: './profile-tab.scss',
  styles: `
    .apps {
      margin-top: 14px;
    }
    .header-tools {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .year-field {
      width: 96px;
      --mat-form-field-container-height: 34px;
      --mat-form-field-container-vertical-padding: 6px;
    }
    .scroll {
      overflow-x: auto;
    }
    .dot {
      display: inline-block;
      flex: none;
      width: 8px;
      height: 8px;
      margin-right: 7px;
      border-radius: 50%;
    }
    .none {
      margin: 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }

    // Balance cards
    .balances {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
      gap: 10px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .bal {
      padding: 9px 12px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      background: var(--app-card-bg);
    }
    .bal__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .bal__name {
      display: inline-flex;
      align-items: center;
      min-width: 0;
      font-size: 12px;
      font-weight: 700;
      color: var(--mat-sys-on-surface);
    }
    .bal__label {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .bal__entitled {
      flex: none;
      font-size: 10.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .bal__available {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
      margin: 4px 0 5px;
      font-size: 11px;
      color: var(--mat-sys-on-surface-variant);

      strong {
        margin-right: 2px;
        font-size: 18px;
        font-weight: 800;
        letter-spacing: -0.01em;
        color: var(--mat-sys-on-surface);
      }
    }
    .bal__bar {
      display: flex;
      height: 4px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      overflow: hidden;
    }
    .bal__pending {
      opacity: 0.4;
    }
    .bal__foot {
      margin: 6px 0 0;
      font-size: 10.5px;
      color: var(--mat-sys-on-surface-variant);

      strong {
        color: var(--mat-sys-on-surface);
      }
    }
    .sep {
      display: inline-block;
      width: 10px;
    }

    // Row headers read like normal cells (the shared style is for column headers).
    .p-table tbody th {
      padding: 10px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-size: 12.5px;
      letter-spacing: 0;
      text-transform: none;
      color: var(--mat-sys-on-surface);
    }
    .p-table tbody tr:last-child th {
      border-bottom: 0;
    }
    // History table
    .type {
      display: inline-flex;
      align-items: center;
      text-align: left;
    }
    .type__text {
      display: flex;
      flex-direction: column;
    }
    .type__name {
      font-weight: 700;
    }
    .type__no {
      font-size: 11px;
      font-weight: 400;
      color: var(--mat-sys-on-surface-variant);
    }
    .nowrap {
      white-space: nowrap;
    }
  `,
})
export class ProfileLeaveTabComponent {
  readonly employeeId = input.required<number>();
  private readonly typesApi = inject(LeaveTypeDataService);
  private readonly applicationsApi = inject(LeaveApplicationDataService);
  private readonly balancesApi = inject(LeaveBalanceDataService);

  /** Next year, this year and last year: leave applied for in advance counts in next year. */
  protected readonly yearOptions = balanceYearOptions(new Date().getFullYear());
  protected readonly year = signal(new Date().getFullYear());

  protected readonly errorText = computed(() =>
    this.data.error() ? errorMessage(this.data.error()) : '',
  );
  protected readonly data = rxResource({
    params: () => ({ id: this.employeeId() }),
    stream: ({ params }) =>
      forkJoin({
        types: this.typesApi.getAll(),
        applications: this.applicationsApi.query({
          pageIndex: 0,
          pageSize: 200,
          filters: { employeeId: params.id },
          sort: { active: 'startDate', direction: 'desc' },
        }),
      }),
  });

  /** Loaded on its own so that changing the year does not reload the leave history. */
  protected readonly balanceData = rxResource({
    params: () => ({ id: this.employeeId(), year: this.year() }),
    // Same service as the Leave Balances screen, so entitlements follow the leave policies.
    stream: ({ params }) => this.balancesApi.getForEmployee(params.id, params.year),
  });

  protected readonly applications = computed(() => safeValue(this.data)?.applications.items ?? []);
  /** Keeps the previous year's rows on screen while the next year loads. */
  protected readonly balances = linkedSignal<LeaveBalance[] | undefined, LeaveBalance[]>({
    source: () => safeValue(this.balanceData),
    computation: (value, previous) => value ?? previous?.value ?? [],
  });

  protected typeColor(id: number): string {
    return (
      safeValue(this.data)?.types.find((t) => t.id === id)?.color ??
      'var(--mat-sys-outline-variant)'
    );
  }

  protected typeName(id: number): string {
    return safeValue(this.data)?.types.find((t) => t.id === id)?.name ?? `#${id}`;
  }

  protected usage(used: number, entitled: number): number {
    return entitled ? Math.min(100, Math.round((used / entitled) * 100)) : 0;
  }
}
