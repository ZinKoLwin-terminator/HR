import { DatePipe } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { MyAnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { safeValue } from '../../../shared/utilities/resource-value';

/** The newest announcements for the signed-in user (pinned first). Hidden when there are none. */
@Component({
  selector: 'app-announcements-card',
  imports: [DatePipe, RouterLink, MatIconModule],
  template: `
    @if (items().length) {
      <section class="card" aria-labelledby="announcements-heading">
        <div class="head">
          <h2 id="announcements-heading">
            <mat-icon aria-hidden="true">campaign</mat-icon>Announcements
          </h2>
          <a routerLink="/my/announcements">See all</a>
        </div>
        <ul>
          @for (a of items(); track a.id) {
            <li>
              <a [routerLink]="['/my/announcements', a.id]" [class.unseen]="!a.readAt">{{
                a.title
              }}</a>
              <span>{{ a.publishedAt | date: 'd MMM' }} · {{ a.summary }}</span>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .card {
      padding: 14px 18px;
      border: 1px solid var(--app-card-border, var(--mat-sys-outline-variant));
      border-radius: var(--app-radius-lg);
      background: var(--app-card-bg);
      box-shadow: var(--app-shadow-sm);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    h2 {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 0 0 6px;
      font-size: 16px;
    }
    a {
      color: var(--app-color-primary);
      font-weight: 600;
      text-decoration: none;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      padding: 6px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    li:last-child {
      border-bottom: 0;
    }
    li span {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      color: var(--mat-sys-on-surface-variant);
      font-size: 12.5px;
    }
    .unseen {
      font-weight: 800;
    }
  `,
})
export class AnnouncementsCardComponent {
  private readonly api = inject(MyAnnouncementDataService);
  private readonly page = rxResource({
    stream: () => this.api.query({ pageIndex: 0, pageSize: 3, unreadOnly: false }),
  });
  protected readonly items = computed(() => safeValue(this.page)?.items ?? []);
}
