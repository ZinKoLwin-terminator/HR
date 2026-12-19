import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ListPagerComponent } from '../../../shared/components/list-workspace/list-pager.component';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, filter, switchMap } from 'rxjs';
import { Announcement, READER_STATES, ReaderState } from '../../../core/models/announcement.models';
import { ConfirmDialogService } from '../../../core/services/confirm-dialog.service';
import { AnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import { PermissionService } from '../../../core/services/permission.service';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import {
  ANNOUNCEMENT_STATE_TONES,
  audienceText,
  fromLocalInput,
} from '../../../core/utilities/announcements';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { AnnouncementContentComponent } from '../shared/announcement-content.component';

const READERS_PAGE = 20;

const READER_LABELS: Record<ReaderState, string> = {
  Read: 'Read',
  Unread: 'Not read',
  Acknowledged: 'Confirmed',
  NotAcknowledged: 'Not confirmed',
};

/** One announcement: how people see it, what can be done with it, and who has read it. */
@Component({
  selector: 'app-announcement-detail',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    ListPagerComponent,
    MatProgressBarModule,
    AnnouncementContentComponent,
    EmptyStateComponent,
    PageHeaderComponent,
    StatusBadgeComponent,
  ],
  template: `
    @if (item.error() && !current()) {
      <app-empty-state
        icon="error"
        title="The announcement could not be loaded"
        [message]="error()"
      >
        <a mat-flat-button routerLink="/announcements">Back to the list</a>
      </app-empty-state>
    } @else if (current(); as a) {
      <app-page-header [title]="a.title" [description]="audience(a)">
        <ng-container pageActions>
          @if (a.state === 'Draft') {
            @if (can('Edit')) {
              <a mat-stroked-button [routerLink]="['edit']"><mat-icon>edit</mat-icon>Edit</a>
            }
            @if (can('Delete')) {
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="remove(a)">
                <mat-icon>delete</mat-icon>Delete
              </button>
            }
            @if (can('Approve')) {
              <button mat-flat-button type="button" [disabled]="busy()" (click)="publish(a)">
                <mat-icon>campaign</mat-icon>Publish now
              </button>
            }
          }
          @if (a.state === 'Scheduled' && can('Approve')) {
            <button mat-stroked-button type="button" [disabled]="busy()" (click)="unschedule()">
              Back to draft
            </button>
          }
          @if (a.state === 'Published' || a.state === 'Expired') {
            @if (can('Approve')) {
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="pin(a)">
                <mat-icon>push_pin</mat-icon>{{ a.isPinned ? 'Unpin' : 'Pin' }}
              </button>
              <button mat-stroked-button type="button" [disabled]="busy()" (click)="withdraw(a)">
                Withdraw
              </button>
            }
          }
        </ng-container>
      </app-page-header>

      <div class="facts">
        <app-status-badge [status]="a.state" [tone]="tones[a.state]" />
        @if (a.publishAt) {
          <span
            >{{ a.state === 'Scheduled' ? 'Goes out' : 'Published' }}
            {{ a.publishAt | date: 'd MMM y, HH:mm'
            }}{{ a.publishedBy ? ' by ' + a.publishedBy : '' }}</span
          >
        }
        @if (a.expiresAt) {
          <span>Expires {{ a.expiresAt | date: 'd MMM y, HH:mm' }}</span>
        }
        <span>{{ a.readCount }} of {{ a.recipientCount }} read</span>
        @if (a.requiresAck) {
          <span>{{ a.acknowledgedCount }} confirmed</span>
        }
      </div>

      @if (a.state === 'Draft' && can('Approve')) {
        <div class="card padded schedule">
          <label for="publish-at">Or publish later</label>
          <input
            id="publish-at"
            class="field"
            type="datetime-local"
            [value]="later()"
            (input)="later.set($any($event.target).value)"
          />
          <button
            mat-stroked-button
            type="button"
            [disabled]="busy() || !later()"
            (click)="schedule()"
          >
            <mat-icon>schedule</mat-icon>Schedule
          </button>
        </div>
      }

      <div class="layout">
        <section class="card padded" aria-label="Preview">
          <app-announcement-content
            [content]="{
              title: a.title,
              summary: a.summary,
              body: a.body,
              category: a.category,
              priority: a.priority,
              publishedAt: a.publishAt,
              publishedBy: a.publishedBy,
              files: a.files,
            }"
            [fetch]="fetch"
          />
        </section>

        @if (a.state !== 'Draft') {
          <section class="card" aria-label="Who has read it">
            <div class="bar padded-bar">
              <select
                class="field"
                aria-label="Show"
                (change)="readerState.set($any($event.target).value || null)"
              >
                <option value="">Everybody it is for</option>
                @for (s of readerStates; track s) {
                  @if (a.requiresAck || (s !== 'Acknowledged' && s !== 'NotAcknowledged')) {
                    <option [value]="s">{{ readerLabels[s] }}</option>
                  }
                }
              </select>
              <input
                class="field grow"
                type="search"
                placeholder="Name"
                aria-label="Search people"
                (input)="search.set($any($event.target).value)"
              />
            </div>
            @if (readers.isLoading() && !people().length) {
              <mat-progress-bar mode="indeterminate" aria-label="Loading readers" />
            }
            <div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Read</th>
                    @if (a.requiresAck) {
                      <th scope="col">Confirmed</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (r of people(); track r.userId) {
                    <tr>
                      <td>
                        {{ r.name }}
                        <span class="sub"
                          >{{ r.employeeCode
                          }}{{ r.departmentName ? ' · ' + r.departmentName : '' }}</span
                        >
                      </td>
                      <td class="nowrap">
                        {{ r.readAt ? (r.readAt | date: 'd MMM, HH:mm') : '—' }}
                      </td>
                      @if (a.requiresAck) {
                        <td class="nowrap">
                          {{ r.acknowledgedAt ? (r.acknowledgedAt | date: 'd MMM, HH:mm') : '—' }}
                        </td>
                      }
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="3" class="none">Nobody here.</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (readerTotal() > readersPage) {
              <app-list-pager
                caption="readers"
                itemsLabel="readers"
                [total]="readerTotal()"
                [pageIndex]="readerPage()"
                [pageSize]="readersPage"
                [pageSizeOptions]="[readersPage]"
                (pageChange)="readerPage.set($event.pageIndex)"
              />
            }
          </section>
        }
      </div>
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the announcement" />
    }
  `,
  styleUrl: '../announcements.scss',
  styles: `
    .facts {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;
      margin-bottom: 14px;
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
    }
    .schedule {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      gap: 16px;
      align-items: start;
    }
    .padded-bar {
      padding: 12px 16px 0;
    }
    @media (max-width: 959.98px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class AnnouncementDetailComponent {
  private readonly api = inject(AnnouncementDataService);
  private readonly permissions = inject(PermissionService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly toast = inject(UiNotificationService);
  private readonly router = inject(Router);
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  protected readonly tones = ANNOUNCEMENT_STATE_TONES;
  protected readonly readerStates = READER_STATES;
  protected readonly readerLabels = READER_LABELS;
  protected readonly readersPage = READERS_PAGE;
  protected readonly fetch = (fileId: number) => this.api.download(fileId);
  protected readonly busy = signal(false);
  protected readonly later = signal('');

  protected readonly item = rxResource({ stream: () => this.api.getById(this.id) });
  /** The answer of the last action, else what was loaded. */
  protected readonly current = linkedSignal<Announcement | undefined>(() => safeValue(this.item));
  protected readonly error = computed(() =>
    this.item.error() ? errorMessage(this.item.error()) : '',
  );

  protected readonly readerState = signal<ReaderState | null>(null);
  protected readonly search = signal('');
  protected readonly readerPage = linkedSignal({
    source: () => [this.readerState(), this.search()],
    computation: () => 0,
  });
  protected readonly readers = rxResource({
    params: () =>
      this.current() && this.current()!.state !== 'Draft'
        ? {
            pageIndex: this.readerPage(),
            pageSize: READERS_PAGE,
            search: this.search(),
            filters: { state: this.readerState() },
            version: this.current()!.readCount,
          }
        : undefined,
    stream: ({ params }) => this.api.readers(this.id, params),
  });
  protected readonly people = computed(() => safeValue(this.readers)?.items ?? []);
  protected readonly readerTotal = computed(() => safeValue(this.readers)?.total ?? 0);

  protected can(action: 'Edit' | 'Delete' | 'Approve'): boolean {
    return this.permissions.can(`announcements:${action}`);
  }

  protected audience(a: Announcement): string {
    return `For ${audienceText(a.appliesToAll, a.audience)}`;
  }

  protected publish(a: Announcement): void {
    this.ask(
      'Publish now?',
      `${a.recipientCount} people will see it and get a notification. It cannot be changed afterwards, only withdrawn.`,
      'Publish',
      () => this.api.publish(this.id, null),
      'Published. People have been notified.',
    );
  }

  protected schedule(): void {
    const at = fromLocalInput(this.later());
    if (!at || at <= new Date().toISOString()) {
      this.toast.error({ code: 'Validation', message: 'Choose a time in the future.' });
      return;
    }
    this.run(this.api.publish(this.id, at), 'Scheduled. It goes out at the chosen time.');
  }

  protected unschedule(): void {
    this.run(this.api.unschedule(this.id), 'Back to a draft.');
  }

  protected pin(a: Announcement): void {
    this.run(this.api.pin(this.id, !a.isPinned), a.isPinned ? 'Unpinned.' : 'Pinned on top.');
  }

  protected withdraw(a: Announcement): void {
    this.ask(
      'Withdraw this announcement?',
      `"${a.title}" will no longer be shown to anybody. This cannot be undone.`,
      'Withdraw',
      () => this.api.withdraw(this.id),
      'Withdrawn.',
      true,
    );
  }

  protected remove(a: Announcement): void {
    this.confirm
      .confirm({
        title: 'Delete this draft?',
        message: `"${a.title}" and its files will be deleted.`,
        confirmText: 'Delete',
        destructive: true,
      })
      .pipe(
        filter(Boolean),
        switchMap(() => this.api.delete(this.id)),
      )
      .subscribe({
        next: () => {
          this.toast.success('Draft deleted.');
          void this.router.navigate(['/announcements']);
        },
        error: (error: unknown) => this.toast.error(error),
      });
  }

  private ask(
    title: string,
    message: string,
    confirmText: string,
    action: () => Observable<Announcement>,
    done: string,
    destructive = false,
  ): void {
    this.confirm
      .confirm({ title, message, confirmText, destructive })
      .pipe(filter(Boolean))
      .subscribe(() => this.run(action(), done));
  }

  private run(call: Observable<Announcement>, done: string): void {
    this.busy.set(true);
    call.subscribe({
      next: (a) => {
        this.busy.set(false);
        this.current.set(a);
        this.toast.success(done);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.toast.error(error);
        this.item.reload();
      },
    });
  }
}
