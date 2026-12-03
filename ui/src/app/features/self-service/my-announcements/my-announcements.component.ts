import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { MyAnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { errorMessage } from '../../../core/services/ui-notification.service';
import { ANNOUNCEMENT_PRIORITY_TONES } from '../../../core/utilities/announcements';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

const PAGE_SIZE = 12;

/** The announcements for the signed-in user: pinned first, then newest. */
@Component({
  selector: 'app-my-announcements',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatPaginatorModule,
    MatProgressBarModule,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-page-header title="Announcements" description="What HR has told you, newest first." />
    <div class="bar" role="group" aria-label="Show">
      <button
        mat-stroked-button
        type="button"
        [attr.aria-pressed]="!unreadOnly()"
        [class.on]="!unreadOnly()"
        (click)="unreadOnly.set(false)"
      >
        All
      </button>
      <button
        mat-stroked-button
        type="button"
        [attr.aria-pressed]="unreadOnly()"
        [class.on]="unreadOnly()"
        (click)="unreadOnly.set(true)"
      >
        Unread
      </button>
    </div>
    @if (page.error()) {
      <app-empty-state icon="error" title="Announcements could not be loaded" [message]="error()">
        <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
      </app-empty-state>
    } @else if (page.isLoading() && !rows().length) {
      <mat-progress-bar mode="indeterminate" aria-label="Loading announcements" />
    } @else if (!rows().length) {
      <app-empty-state
        icon="campaign"
        [title]="unreadOnly() ? 'Nothing unread' : 'No announcements'"
        message="Announcements from HR appear here."
      />
    } @else {
      <ul class="list" aria-label="Announcements">
        @for (a of rows(); track a.id) {
          <li class="card item" [class.unseen]="!a.readAt">
            <a class="link" [routerLink]="[a.id]">
              @if (a.isPinned) {
                <mat-icon class="pin" role="img" aria-hidden="false" aria-label="Pinned"
                  >push_pin</mat-icon
                >
              }
              {{ a.title }}
            </a>
            <span class="sub"
              >{{ a.publishedAt | date: 'd MMM y' }} · {{ a.category }}
              @if (!a.readAt) {
                · <strong>New</strong>
              }
              @if (a.requiresAck && !a.acknowledgedAt) {
                · Please confirm
              }
            </span>
            @if (a.priority !== 'Normal') {
              <app-status-badge [status]="a.priority" [tone]="tones[a.priority]" />
            }
            <p class="summary">{{ a.summary }}</p>
          </li>
        }
      </ul>
      @if (total() > pageSize) {
        <mat-paginator
          [length]="total()"
          [pageIndex]="pageIndex()"
          [pageSize]="pageSize"
          [hidePageSize]="true"
          aria-label="Pages of announcements"
          (page)="pageIndex.set($event.pageIndex)"
        />
      }
    }
  `,
  styleUrl: '../../announcements/announcements.scss',
  styles: `
    .on {
      background: var(--app-color-primary);
      color: #fff;
    }
    .list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .item {
      padding: 14px 18px;
    }
    .unseen {
      border-left: 4px solid var(--app-color-primary);
    }
    .summary {
      margin: 6px 0 0;
    }
  `,
})
export class MyAnnouncementsComponent {
  private readonly api = inject(MyAnnouncementDataService);

  protected readonly tones = ANNOUNCEMENT_PRIORITY_TONES;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly unreadOnly = signal(false);
  protected readonly pageIndex = linkedSignal({ source: this.unreadOnly, computation: () => 0 });
  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: PAGE_SIZE,
      unreadOnly: this.unreadOnly(),
    }),
    stream: ({ params }) => this.api.query(params),
  });
  protected readonly rows = computed(() => safeValue(this.page)?.items ?? []);
  protected readonly total = computed(() => safeValue(this.page)?.total ?? 0);
  protected readonly error = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
}
