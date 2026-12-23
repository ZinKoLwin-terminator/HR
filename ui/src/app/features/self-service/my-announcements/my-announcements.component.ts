import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
import { MyAnnouncement } from '../../../core/models/announcement.models';
import { MyAnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { ANNOUNCEMENT_PRIORITY_TONES } from '../../../core/utilities/announcements';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import {
  FilterChip,
  FilterChipsComponent,
} from '../../../shared/components/filter-chips/filter-chips.component';
import {
  FilterFieldComponent,
  FilterPopupComponent,
} from '../../../shared/components/filter-popup/filter-popup.component';
import { ListCardComponent } from '../../../shared/components/list-workspace/list-card.component';
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import {
  ListSummaryComponent,
  ListSummaryItem,
} from '../../../shared/components/list-workspace/list-summary.component';
import { ListToolbarComponent } from '../../../shared/components/list-workspace/list-toolbar.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { RefreshButtonComponent } from '../../../shared/components/refresh-button/refresh-button.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

const PAGE_SIZE = 12;
const PAGE_SIZE_OPTIONS = [12, 24, 60];

/** The announcements for the signed-in user: pinned first, then newest. */
@Component({
  selector: 'app-my-announcements',
  host: { class: 'list-page' },
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatSelectModule,
    EmptyStateComponent,
    FilterChipsComponent,
    FilterFieldComponent,
    FilterPopupComponent,
    ListCardComponent,
    ListPagerComponent,
    ListSummaryComponent,
    ListToolbarComponent,
    PageHeaderComponent,
    RefreshButtonComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-page-header title="Announcements" description="What HR has told you, newest first.">
      <app-filter-chips
        pageFilters
        [chips]="chips()"
        (removed)="setUnreadOnly(false)"
        (cleared)="setUnreadOnly(false)"
      />
      <app-list-summary pageTools label="Announcements summary" [items]="summary()" />
    </app-page-header>

    @if (page.error()) {
      <app-empty-state icon="error" title="Announcements could not be loaded" [message]="error()">
        <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
      </app-empty-state>
    } @else {
      <app-list-card [loading]="page.isLoading()">
        <app-list-toolbar label="Filter announcements">
          <app-filter-popup [activeCount]="unreadOnly() ? 1 : 0" (cleared)="setUnreadOnly(false)">
            <app-filter-field label="Show">
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  aria-label="Show"
                  [value]="unreadOnly()"
                  (selectionChange)="setUnreadOnly($event.value)"
                >
                  <mat-option [value]="false">All</mat-option>
                  <mat-option [value]="true">Unread</mat-option>
                </mat-select>
              </mat-form-field>
            </app-filter-field>
          </app-filter-popup>
          <ng-container listTools>
            <app-refresh-button
              label="Refresh announcements"
              [loading]="refreshing()"
              (refresh)="refreshData()"
            />
          </ng-container>
        </app-list-toolbar>

        <div class="list-scroll">
          <table class="list-table" aria-label="Announcements">
            <thead>
              <tr>
                <th scope="col">Announcement</th>
                <th scope="col" class="hide-sm">Category</th>
                <th scope="col">Published</th>
                <th scope="col" class="hide-sm">Priority</th>
              </tr>
            </thead>
            <tbody>
              @for (a of rows(); track a.id) {
                <tr class="clickable" [class.unseen]="!a.readAt" (click)="open(a, $event)">
                  <td>
                    <a class="link" [routerLink]="[a.id]">
                      @if (a.isPinned) {
                        <mat-icon class="pin" role="img" aria-hidden="false" aria-label="Pinned"
                          >push_pin</mat-icon
                        >
                      }
                      {{ a.title }}
                    </a>
                    @if (!a.readAt || (a.requiresAck && !a.acknowledgedAt)) {
                      <span class="flags">
                        @if (!a.readAt) {
                          <strong>New</strong>
                        }
                        @if (!a.readAt && a.requiresAck && !a.acknowledgedAt) {
                          ·
                        }
                        @if (a.requiresAck && !a.acknowledgedAt) {
                          Please confirm
                        }
                      </span>
                    }
                    <span class="sub">{{ a.summary }}</span>
                  </td>
                  <td class="hide-sm">{{ a.category }}</td>
                  <td class="nowrap">{{ a.publishedAt | date: 'd MMM y' }}</td>
                  <td class="hide-sm">
                    @if (a.priority !== 'Normal') {
                      <app-status-badge [status]="a.priority" [tone]="tones[a.priority]" />
                    } @else {
                      <span class="muted">Normal</span>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4" class="none">
                    @if (page.isLoading()) {
                      Loading announcements…
                    } @else {
                      <strong>{{ unreadOnly() ? 'Nothing unread' : 'No announcements' }}</strong>
                      <span class="sub">Announcements from HR appear here.</span>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <app-list-pager
          caption="Announcements"
          itemsLabel="announcements"
          [total]="total()"
          [pageIndex]="pageIndex()"
          [pageSize]="pageSize()"
          [pageSizeOptions]="pageSizeOptions"
          (pageChange)="onPage($event)"
        />
      </app-list-card>
    }
  `,
  styles: `
    .link {
      color: var(--app-color-primary);
      font-weight: 700;
      text-decoration: none;
    }
    .link:hover {
      text-decoration: underline;
    }
    .link:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
    .unseen .link {
      font-weight: 800;
    }
    .pin {
      width: 16px;
      height: 16px;
      font-size: 16px;
      vertical-align: -3px;
    }
    .flags {
      margin-left: 6px;
      font-size: 12px;
      color: var(--app-color-primary);
    }
    .sub {
      display: block;
      font-size: 12px;
      color: var(--mat-sys-on-surface-variant);
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .nowrap {
      white-space: nowrap;
    }
    .none {
      padding: 28px 16px;
      text-align: center;
      color: var(--mat-sys-on-surface-variant);
    }
    @media (max-width: 699.98px) {
      .hide-sm {
        display: none;
      }
    }
  `,
})
export class MyAnnouncementsComponent {
  private readonly api = inject(MyAnnouncementDataService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly tones = ANNOUNCEMENT_PRIORITY_TONES;
  protected readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly unreadOnly = signal(false);
  protected readonly pageIndex = linkedSignal({ source: this.unreadOnly, computation: () => 0 });
  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: this.pageSize(),
      unreadOnly: this.unreadOnly(),
    }),
    stream: ({ params }) => this.api.query(params),
  });
  /** Every announcement and the unread ones, for the counts beside the title (dashes on failure). */
  private readonly counts = rxResource({
    stream: () =>
      forkJoin({
        all: this.api.query({ pageIndex: 0, pageSize: 1, unreadOnly: false }),
        unread: this.api.query({ pageIndex: 0, pageSize: 1, unreadOnly: true }),
      }).pipe(
        map(({ all, unread }) => ({ all: all.total, unread: unread.total })),
        catchError(() => of(null)),
      ),
  });
  protected readonly rows = computed(() => safeValue(this.page)?.items ?? []);
  protected readonly total = computed(() => safeValue(this.page)?.total ?? 0);
  protected readonly error = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const counts = safeValue(this.counts);
    return [
      { label: 'Total announcements', value: counts?.all, tone: 'primary' },
      { label: 'Unread', value: counts?.unread, tone: 'info' },
    ];
  });

  protected readonly chips = computed<FilterChip[]>(() =>
    this.unreadOnly() ? [{ key: 'show', name: 'Show', label: 'Unread' }] : [],
  );

  /** True while the list or the counts are loading. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.counts.isLoading());

  /** The Refresh button: reads the list and the counts again, keeping the filter and page. */
  protected refreshData(): void {
    this.page.reload();
    this.counts.reload();
  }

  protected setUnreadOnly(value: boolean): void {
    this.unreadOnly.set(value);
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }

  /** A click anywhere on the row opens it, like its title link (which navigates by itself). */
  protected open(announcement: MyAnnouncement, event: MouseEvent): void {
    if ((event.target as HTMLElement).closest('a, button')) return;
    void this.router.navigate([announcement.id], { relativeTo: this.route });
  }
}
