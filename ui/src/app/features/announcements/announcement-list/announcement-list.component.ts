import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of } from 'rxjs';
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
import { SearchFieldComponent } from '../../../shared/components/search-field/search-field.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';

/** Rows per page at first. */
const PAGE_SIZE = 10;

/** Counts beside the title (every announcement, not the current filters). */
const SUMMARY: {
  state: AnnouncementState | null;
  label: string;
  tone: ListSummaryItem['tone'];
}[] = [
  { state: null, label: 'Total announcements', tone: 'primary' },
  { state: 'Published', label: 'Published', tone: 'success' },
  { state: 'Scheduled', label: 'Scheduled', tone: 'info' },
  { state: 'Draft', label: 'Drafts', tone: 'neutral' },
];

/** Every announcement, newest first, with who has read it. */
@Component({
  selector: 'app-announcement-list',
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
    SearchFieldComponent,
    StatusBadgeComponent,
  ],
  template: `
    <app-page-header
      title="Announcements"
      description="Tell everybody, or a company, branch, department or person. Publishing notifies them."
    >
      <app-filter-chips
        pageFilters
        [chips]="chips()"
        (removed)="removeChip($event)"
        (cleared)="clearFilters()"
      />
      <app-list-summary
        pageTools
        label="Announcements summary"
        [items]="summary()"
        [activeFilter]="state() ?? 'all'"
        (filterChange)="onSummaryFilter($event)"
      />
      <ng-container pageActions>
        @if (canCreate()) {
          <a mat-flat-button routerLink="new"><mat-icon>add</mat-icon>New announcement</a>
        }
      </ng-container>
    </app-page-header>

    @if (page.error() && !rows().length) {
      <app-empty-state icon="error" title="Announcements could not be loaded" [message]="error()">
        <button mat-flat-button type="button" (click)="page.reload()">Try again</button>
      </app-empty-state>
    } @else {
      <app-list-card [loading]="page.isLoading()">
        <app-list-toolbar label="Filter announcements">
          <app-search-field
            label="Search announcements"
            placeholder="Search title or summary"
            [value]="search()"
            [debounceMs]="250"
            (searchChange)="setSearch($event)"
          />
          <app-filter-popup [activeCount]="filterCount()" (cleared)="clearFilters()">
            <app-filter-field label="State">
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  placeholder="All"
                  aria-label="State"
                  [value]="state()"
                  (selectionChange)="setState($event.value)"
                >
                  <mat-option [value]="null">All</mat-option>
                  @for (s of states; track s) {
                    <mat-option [value]="s">{{ s }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </app-filter-field>
            <app-filter-field label="Category">
              <mat-form-field subscriptSizing="dynamic">
                <mat-select
                  placeholder="All"
                  aria-label="Category"
                  [value]="category()"
                  (selectionChange)="setCategory($event.value)"
                >
                  <mat-option [value]="null">All</mat-option>
                  @for (c of categories; track c) {
                    <mat-option [value]="c">{{ c }}</mat-option>
                  }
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
                @if (!page.isLoading()) {
                  <tr>
                    <td colspan="5" class="none">No announcements match.</td>
                  </tr>
                }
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
          (pageChange)="onPage($event)"
        />
      </app-list-card>
    }
  `,
  styleUrl: '../announcements.scss',
  styles: `
    table.list-table .num {
      text-align: end;
    }
    table.list-table .none {
      padding: 28px 16px;
      text-align: center;
    }
  `,
})
export class AnnouncementListComponent {
  private readonly api = inject(AnnouncementDataService);
  private readonly permissions = inject(PermissionService);

  protected readonly canCreate = computed(() => this.permissions.can('announcements:Create'));
  protected readonly states = ANNOUNCEMENT_STATES;
  protected readonly categories = ANNOUNCEMENT_CATEGORIES;
  protected readonly stateTones = ANNOUNCEMENT_STATE_TONES;
  protected readonly priorityTones = ANNOUNCEMENT_PRIORITY_TONES;

  protected readonly state = signal<AnnouncementState | null>(null);
  protected readonly category = signal<AnnouncementCategory | null>(null);
  /** The search term (the search field debounces it). */
  protected readonly search = signal('');
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly pageIndex = linkedSignal({
    source: () => [this.state(), this.category(), this.search(), this.pageSize()],
    computation: () => 0,
  });

  protected readonly page = rxResource({
    params: () => ({
      pageIndex: this.pageIndex(),
      pageSize: this.pageSize(),
      search: this.search(),
      filters: { state: this.state(), category: this.category() },
    }),
    stream: ({ params }) => this.api.query(params),
  });
  protected readonly rows = computed(() => safeValue(this.page)?.items ?? []);
  protected readonly total = computed(() => safeValue(this.page)?.total ?? 0);
  protected readonly error = computed(() =>
    this.page.error() ? errorMessage(this.page.error()) : '',
  );

  /** Head counts beside the title. A failure shows dashes. */
  private readonly counts = rxResource({
    stream: () =>
      forkJoin(
        SUMMARY.map((item) =>
          this.api
            .query({
              pageIndex: 0,
              pageSize: 1,
              search: '',
              filters: { state: item.state, category: null },
            })
            .pipe(map((result) => result.total)),
        ),
      ).pipe(catchError(() => of(null))),
  });

  protected readonly summary = computed<ListSummaryItem[]>(() => {
    const totals = safeValue(this.counts);
    return SUMMARY.map((item, i) => ({
      label: item.label,
      value: totals ? totals[i] : null,
      tone: item.tone,
      filter: item.state ?? 'all',
    }));
  });

  /** True while the list or the counts are loading. */
  protected readonly refreshing = computed(() => this.page.isLoading() || this.counts.isLoading());

  /** Filters in the Filter drawer that are applied. */
  protected readonly filterCount = computed(
    () => (this.state() ? 1 : 0) + (this.category() ? 1 : 0),
  );

  protected readonly chips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = [];
    const state = this.state();
    const category = this.category();
    if (state) chips.push({ key: 'state', name: 'State', label: state });
    if (category) chips.push({ key: 'category', name: 'Category', label: category });
    return chips;
  });

  protected setSearch(term: string): void {
    this.search.set(term);
  }

  protected setState(state: AnnouncementState | null): void {
    this.state.set(state);
  }

  /** A summary count was chosen: its filter, or every row when it was already chosen (or Total was). */
  protected onSummaryFilter(value: string | null): void {
    this.setState(value === null || value === 'all' ? null : (value as AnnouncementState));
  }

  protected setCategory(category: AnnouncementCategory | null): void {
    this.category.set(category);
  }

  protected removeChip(key: string): void {
    if (key === 'state') this.state.set(null);
    if (key === 'category') this.category.set(null);
  }

  /** "Clear all" (the drawer's and the chips'): the State and Category filters. */
  protected clearFilters(): void {
    this.state.set(null);
    this.category.set(null);
  }

  /** The Refresh button: reads the list and the counts again, keeping search, filters and page. */
  protected refreshData(): void {
    this.page.reload();
    this.counts.reload();
  }

  protected onPage(event: PageEvent): void {
    this.pageSize.set(event.pageSize);
    this.pageIndex.set(event.pageIndex);
  }
}
