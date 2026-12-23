import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { PageEvent } from '@angular/material/paginator';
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
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

const PAGE_SIZE = 12;
const PAGE_SIZE_OPTIONS = [12, 24, 60];

/** The signed-in user's own fines, newest first (read only). Sample data only. */
@Component({
  selector: 'app-my-fines',
  host: { class: 'list-page' },
  imports: [
    RouterLink,
    MatButtonModule,
    MatProgressBarModule,
    EmptyStateComponent,
    ErrorBannerComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-page-header
      title="My fines"
      description="Your own fines, newest first. Payroll deducts approved ones. Sample data only."
    >
      <app-list-summary pageTools label="My fines summary" [items]="summary()" />
      <app-refresh-button
        pageTools
        label="Refresh my fines"
        [loading]="refreshing()"
        (refresh)="reload()"
      />
    </app-page-header>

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
        @if (canAdjust()) {
          <p class="hint">
            Is a late day wrong? Ask for an
            <a routerLink="/attendance/adjustments">attendance adjustment</a> before the fine is
            approved.
          </p>
        }
        <app-list-card role="region" aria-label="My fines" [loading]="page.isLoading()">
          <div class="list-scroll">
            <table class="list-table">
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
          <app-list-pager
            caption="My fines"
            itemsLabel="fines"
            [total]="r.total"
            [pageIndex]="r.pageIndex"
            [pageSize]="pageSize()"
            [pageSizeOptions]="pageSizeOptions"
            (pageChange)="onPage($event)"
          />
        </app-list-card>
      }
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading my fines" />
    }
  `,
  styles: `
    .sub,
    .hint {
      color: var(--mat-sys-on-surface-variant);
    }
    .hint {
      margin: 0 0 12px;
    }
    .hint a {
      color: var(--app-color-primary);
      font-weight: 700;
    }
    .sub {
      display: block;
      font-size: 12px;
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
  protected readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly pageIndex = signal(0);
  protected readonly canAdjust = computed(() => this.permissions.can('attendance:View'));

  protected readonly page = rxResource({
    params: () => ({ pageIndex: this.pageIndex(), pageSize: this.pageSize() }),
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
  /** True while the list or the totals are loading. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.totals.isLoading());

  /** The fine count and the totals beside the title (a failed totals call shows dashes). */
  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const t = this.totalsValue();
    const amount = (value: number | undefined) =>
      value === undefined ? null : `${this.currency()} ${this.money(value)}`;
    return [
      { label: 'Total fines', value: this.result()?.total, tone: 'primary' },
      { label: 'Waiting for approval', value: amount(t?.pending), tone: 'warning' },
      { label: 'Still to deduct', value: amount(t?.toDeduct), tone: 'danger' },
      { label: 'Deducted so far', value: amount(t?.deducted), tone: 'success' },
    ];
  });

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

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
