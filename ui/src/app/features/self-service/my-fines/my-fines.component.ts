import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { PagedResult } from '../../../core/models/common.models';
import { MyFine } from '../../../core/models/fine.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { MyFineDataService } from '../../../core/services/data/fine-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { FINE_STATE_TONES } from '../../../core/utilities/fines';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { ErrorBannerComponent } from '../../../shared/components/error-banner/error-banner.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

const PAGE_SIZE = 12;

/** The signed-in user's own fines, newest first (read only). Sample data only. */
@Component({
  selector: 'app-my-fines',
  imports: [
    RouterLink,
    MatButtonModule,
    MatPaginatorModule,
    MatProgressBarModule,
    EmptyStateComponent,
    ErrorBannerComponent,
    PageHeaderComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-page-header
      title="My fines"
      description="Your own fines, newest first. Payroll deducts approved ones. Sample data only."
    />

    @if (page.error() && !result()) {
      <app-empty-state icon="error" title="Your fines could not be loaded" [message]="errorText()">
        <button mat-flat-button type="button" (click)="reload()">Try again</button>
      </app-empty-state>
    } @else if (result(); as r) {
      @if (page.error()) {
        <app-error-banner [message]="errorText()" (retry)="reload()" />
      }
      @if (r.total === 0) {
        <app-empty-state
          icon="task_alt"
          title="No fines"
          message="Fines appear here when HR adds one."
        />
      } @else {
        @if (totalsValue(); as t) {
          <dl class="totals">
            <div>
              <dt>Waiting for approval</dt>
              <dd>{{ currency() }} {{ money(t.pending) }}</dd>
            </div>
            <div>
              <dt>Still to deduct</dt>
              <dd>{{ currency() }} {{ money(t.toDeduct) }}</dd>
            </div>
            <div>
              <dt>Deducted so far</dt>
              <dd>{{ currency() }} {{ money(t.deducted) }}</dd>
            </div>
          </dl>
        }
        @if (canAdjust()) {
          <p class="hint">
            Is a late day wrong? Ask for an
            <a routerLink="/attendance/adjustments">attendance adjustment</a> before the fine is
            approved.
          </p>
        }
        <section class="card" aria-label="My fines">
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Fine</th>
                  <th scope="col" class="num">Amount ({{ currency() }})</th>
                  <th scope="col" class="num hide-sm">Deducted</th>
                  <th scope="col" class="num hide-sm">Still to deduct</th>
                  <th scope="col">State</th>
                </tr>
              </thead>
              <tbody>
                @for (f of r.items; track f.id) {
                  <tr>
                    <td class="nowrap">{{ f.date }}</td>
                    <td>
                      {{ f.typeName }}
                      <span class="sub">{{ detail(f) }}</span>
                    </td>
                    <td class="num">{{ money(f.amount) }}</td>
                    <td class="num hide-sm">{{ f.deducted ? money(f.deducted) : '—' }}</td>
                    <td class="num hide-sm">{{ f.remaining ? money(f.remaining) : '—' }}</td>
                    <td>
                      <app-status-badge [status]="f.state" [tone]="tones[f.state]" />
                      @if (f.decisionReason) {
                        <span class="sub">{{ f.decisionReason }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (r.total > pageSize) {
            <mat-paginator
              [length]="r.total"
              [pageIndex]="r.pageIndex"
              [pageSize]="pageSize"
              [hidePageSize]="true"
              aria-label="Pages of my fines"
              (page)="pageIndex.set($event.pageIndex)"
            />
          }
        </section>
      }
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading my fines" />
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .totals {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin: 0 0 14px;
    }
    .totals > div,
    .card {
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-lg);
      background: var(--app-card-bg);
      box-shadow: var(--app-shadow-sm);
    }
    .totals > div {
      padding: 14px 18px;
    }
    .card {
      overflow: hidden;
    }
    dt,
    .sub,
    .hint,
    th {
      color: var(--mat-sys-on-surface-variant);
    }
    dt {
      font-size: 12.5px;
    }
    dd {
      margin: 2px 0 0;
      font-size: 19px;
      font-weight: 800;
      font-variant-numeric: tabular-nums;
    }
    .hint {
      margin: 0 0 14px;
    }
    .hint a {
      color: var(--app-color-primary);
      font-weight: 700;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13.5px;
    }
    th,
    td {
      padding: 10px 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      text-align: left;
    }
    th,
    .sub {
      font-size: 12px;
    }
    .sub {
      display: block;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .nowrap {
      white-space: nowrap;
    }
    @media (max-width: 699.98px) {
      .hide-sm {
        display: none;
      }
    }
  `,
})
export class MyFinesComponent {
  private readonly api = inject(MyFineDataService);
  private readonly permissions = inject(PermissionService);
  protected readonly currency = inject(AppSettingsService).currencyCode;

  protected readonly tones = FINE_STATE_TONES;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly pageIndex = signal(0);
  protected readonly canAdjust = computed(() => this.permissions.can('attendance:View'));

  protected readonly page = rxResource({
    params: () => ({ pageIndex: this.pageIndex(), pageSize: PAGE_SIZE }),
    stream: ({ params }) => this.api.query(params),
  });
  /** A failure only hides the totals. */
  private readonly totals = rxResource({ stream: () => this.api.totals() });
  protected readonly totalsValue = computed(() => safeValue(this.totals));
  /** Keeps the last page on screen while the next one loads. */
  protected readonly result = linkedSignal<
    PagedResult<MyFine> | undefined,
    PagedResult<MyFine> | undefined
  >({
    source: () => safeValue(this.page),
    computation: (value, previous) => value ?? previous?.value,
  });
  protected readonly errorText = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  protected money(value: number): string {
    return value.toLocaleString('en-US');
  }

  protected detail(fine: MyFine): string {
    return fine.lateMinutes === null
      ? fine.reason
      : `${fine.lateMinutes} min late · ${fine.ruleText}`;
  }

  protected reload(): void {
    this.page.reload();
    this.totals.reload();
  }
}
