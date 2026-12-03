import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_STATES,
  AnnouncementCategory,
  AnnouncementState,
} from '../../../core/models/announcement.models';
import { AnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import { errorMessage } from '../../../core/services/ui-notification.service';
import {
  ANNOUNCEMENT_PRIORITY_TONES,
  ANNOUNCEMENT_STATE_TONES,
} from '../../../core/utilities/announcements';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

const PAGE_SIZE = 20;

/** Every announcement, newest first, with who has read it. */
@Component({
  selector: 'app-announcement-list',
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
    <app-page-header
      title="Announcements"
      description="Tell everybody, or a company, branch, department or person. Publishing notifies them."
    >
      <ng-container pageActions>
        @if (canCreate()) {
          <a mat-flat-button routerLink="new"><mat-icon>add</mat-icon>New announcement</a>
        }
      </ng-container>
    </app-page-header>

    <div class="bar">
      <select
        class="field"
        aria-label="State"
        (change)="state.set($any($event.target).value || null)"
      >
        <option value="">All states</option>
        @for (s of states; track s) {
          <option [value]="s">{{ s }}</option>
        }
      </select>
      <select
        class="field"
        aria-label="Category"
        (change)="category.set($any($event.target).value || null)"
      >
        <option value="">All categories</option>
        @for (c of categories; track c) {
          <option [value]="c">{{ c }}</option>
        }
      </select>
      <input
        class="field grow"
        type="search"
        placeholder="Title or summary"
        aria-label="Search announcements"
        [value]="search()"
        (input)="search.set($any($event.target).value)"
      />
    </div>

    <section class="card" aria-label="Announcements">
      @if (page.error()) {
        <app-empty-state icon="error" title="Announcements could not be loaded" [message]="error()">
          <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
        </app-empty-state>
      } @else if (page.isLoading() && !rows().length) {
        <mat-progress-bar mode="indeterminate" aria-label="Loading announcements" />
      } @else {
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Announcement</th>
                <th scope="col" class="hide-sm">For</th>
                <th scope="col">Published</th>
                <th scope="col" class="num">Read</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              @for (a of rows(); track a.id) {
                <tr>
                  <td>
                    <a class="link" [routerLink]="[a.id]">
                      @if (a.isPinned) {
                        <mat-icon class="pin" role="img" aria-hidden="false" aria-label="Pinned"
                          >push_pin</mat-icon
                        >
                      }
                      {{ a.title }}</a
                    >
                    <span class="sub">
                      {{ a.category }}
                      @if (a.priority !== 'Normal') {
                        ·
                        <app-status-badge
                          [status]="a.priority"
                          [tone]="priorityTones[a.priority]"
                        />
                      }
                    </span>
                  </td>
                  <td class="hide-sm">
                    {{ a.appliesToAll ? 'Everybody' : a.targetCount + ' group(s)' }}
                  </td>
                  <td class="nowrap">
                    {{ a.publishAt ? (a.publishAt | date: 'd MMM y, HH:mm') : '—' }}
                    @if (a.publishedBy) {
                      <span class="sub">{{ a.publishedBy }}</span>
                    }
                  </td>
                  <td class="num">
                    {{ a.readCount }}
                    @if (a.requiresAck) {
                      <span class="sub">{{ a.acknowledgedCount }} confirmed</span>
                    }
                  </td>
                  <td><app-status-badge [status]="a.state" [tone]="stateTones[a.state]" /></td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5" class="none">No announcements match.</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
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
    </section>
  `,
  styleUrl: '../announcements.scss',
})
export class AnnouncementListComponent {
  private readonly api = inject(AnnouncementDataService);
  private readonly permissions = inject(PermissionService);

  protected readonly canCreate = computed(() => this.permissions.can('announcements:Create'));
  protected readonly states = ANNOUNCEMENT_STATES;
  protected readonly categories = ANNOUNCEMENT_CATEGORIES;
  protected readonly stateTones = ANNOUNCEMENT_STATE_TONES;
  protected readonly priorityTones = ANNOUNCEMENT_PRIORITY_TONES;
  protected readonly pageSize = PAGE_SIZE;

  protected readonly state = signal<AnnouncementState | null>(null);
  protected readonly category = signal<AnnouncementCategory | null>(null);
  protected readonly search = signal('');
  private readonly term = toSignal(toObservable(this.search).pipe(debounceTime(250)), {
    initialValue: '',
  });
  protected readonly pageIndex = linkedSignal({
    source: () => [this.state(), this.category(), this.term()],
    computation: () => 0,
  });

  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: PAGE_SIZE,
      search: this.term(),
      filters: { state: this.state(), category: this.category() },
    }),
    stream: ({ params }) => this.api.query(params),
  });
  protected readonly rows = computed(() => safeValue(this.page)?.items ?? []);
  protected readonly total = computed(() => safeValue(this.page)?.total ?? 0);
  protected readonly error = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );
}
