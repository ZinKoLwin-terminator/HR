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
      <header class="head">
        <a
          mat-stroked-button
          class="head__back"
          routerLink="/announcements"
          aria-label="Back to announcements"
        >
          <mat-icon>arrow_back</mat-icon>
        </a>
        <div class="head__main">
          <h1>{{ a.title }}</h1>
          <p class="head__audience">
            <mat-icon aria-hidden="true">groups</mat-icon>{{ audience(a) }}
          </p>
        </div>
        <div class="head__actions">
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
        </div>
      </header>

      <div class="facts">
        <app-status-badge [status]="a.state" [tone]="tones[a.state]" />
        @if (a.publishAt) {
          <span class="fact"
            ><mat-icon aria-hidden="true">event</mat-icon
            >{{ a.state === 'Scheduled' ? 'Goes out' : 'Published' }}
            {{ a.publishAt | date: 'd MMM y, HH:mm'
            }}{{ a.publishedBy ? ' by ' + a.publishedBy : '' }}</span
          >
        }
        @if (a.expiresAt) {
          <span class="fact"
            ><mat-icon aria-hidden="true">timer_off</mat-icon>Expires
            {{ a.expiresAt | date: 'd MMM y, HH:mm' }}</span
          >
        }
        @if (a.isPinned) {
          <span class="fact"><mat-icon aria-hidden="true">push_pin</mat-icon>Pinned</span>
        }
      </div>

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
            <div class="readers-head">
              <div class="readers-head__top">
                <h2>Who has read it</h2>
                <span class="readers-head__count"
                  ><strong>{{ a.readCount }}</strong> of {{ a.recipientCount }} read{{
                    a.requiresAck ? ' · ' + a.acknowledgedCount + ' confirmed' : ''
                  }}</span
                >
              </div>
              <div
                class="meter"
                role="progressbar"
                aria-label="Read"
                aria-valuemin="0"
                aria-valuemax="100"
                [attr.aria-valuenow]="readPercent(a)"
              >
                <span [style.width.%]="readPercent(a)"></span>
              </div>
            </div>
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
        } @else {
          <aside class="side" aria-label="Before it goes out">
            <section class="card padded">
              <h2 class="side__title">Before it goes out</h2>
              <dl class="summary-list">
                <div>
                  <dt>Will be sent to</dt>
                  <dd>{{ a.recipientCount }} {{ a.recipientCount === 1 ? 'person' : 'people' }}</dd>
                </div>
                <div>
                  <dt>Audience</dt>
                  <dd>{{ audienceLabel(a) }}</dd>
                </div>
                <div>
                  <dt>Priority</dt>
                  <dd>{{ a.priority }}</dd>
                </div>
                <div>
                  <dt>Confirmation</dt>
                  <dd>{{ a.requiresAck ? 'People must confirm' : 'Not needed' }}</dd>
                </div>
                <div>
                  <dt>Expires</dt>
                  <dd>{{ a.expiresAt ? (a.expiresAt | date: 'd MMM y, HH:mm') : 'Never' }}</dd>
                </div>
                <div>
                  <dt>Files</dt>
                  <dd>{{ a.files.length || 'None' }}</dd>
                </div>
              </dl>
              <p class="side__hint">
                A draft is visible to you only. Once published it cannot be changed, only withdrawn.
              </p>
            </section>

            @if (can('Approve')) {
              <section class="card padded schedule">
                <h2 class="side__title">Or publish later</h2>
                <div class="schedule__row">
                  <input
                    id="publish-at"
                    class="field grow"
                    type="datetime-local"
                    aria-label="Publish at"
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
              </section>
            }
          </aside>
        }
      </div>
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the announcement" />
    }
  `,
  styleUrl: '../announcements.scss',
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 12px;
      margin-bottom: 8px;
    }
    .head__back {
      flex: none;
      min-width: 36px;
      width: 36px;
      height: 36px;
      padding: 0;
    }
    .head__back mat-icon {
      margin: 0;
    }
    .head__main {
      flex: 1 1 240px;
      min-width: 0;
    }
    .head__main h1 {
      margin: 0 0 2px;
      font-size: clamp(20px, 1.6vw, 24px);
      line-height: 1.2;
      font-weight: 750;
      letter-spacing: -0.5px;
      color: var(--apex-ink);
      overflow-wrap: anywhere;
    }
    .head__audience {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0;
      font-size: 13px;
      color: var(--apex-muted);
    }
    .head__audience mat-icon,
    .fact mat-icon {
      width: 16px;
      height: 16px;
      font-size: 16px;
    }
    .head__actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .facts {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;
      margin: 0 0 16px 48px;
      color: var(--mat-sys-on-surface-variant);
      font-size: 13px;
    }
    .fact {
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .readers-head {
      padding: 16px 16px 4px;
    }
    .readers-head__top {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 4px 12px;
    }
    .readers-head h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
    }
    .readers-head__count {
      font-size: 13px;
      color: var(--mat-sys-on-surface-variant);
    }
    .readers-head__count strong {
      color: var(--mat-sys-on-surface);
    }
    .meter {
      height: 6px;
      margin-top: 10px;
      overflow: hidden;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
    }
    .meter span {
      display: block;
      height: 100%;
      border-radius: inherit;
      background: var(--app-color-primary);
    }
    .padded-bar {
      margin-bottom: 0;
    }
    @media (max-width: 640px) {
      .facts {
        margin-left: 0;
      }
    }
    .side {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .side__title {
      margin: 0 0 12px;
      font-size: 15px;
      font-weight: 700;
    }
    .summary-list {
      display: grid;
      gap: 0;
      margin: 0;
    }
    .summary-list div {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      padding: 9px 0;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      font-size: 13.5px;
    }
    .summary-list dt {
      color: var(--mat-sys-on-surface-variant);
    }
    .summary-list dd {
      margin: 0;
      font-weight: 600;
      text-align: right;
    }
    .side__hint {
      margin: 12px 0 0;
      font-size: 12.5px;
      color: var(--mat-sys-on-surface-variant);
    }
    .schedule__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      gap: 16px;
      align-items: start;
    }
    .padded-bar {
      padding: 12px 16px;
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

  protected readPercent(a: Announcement): number {
    return a.recipientCount ? Math.round((a.readCount / a.recipientCount) * 100) : 0;
  }

  protected audienceLabel(a: Announcement): string {
    return audienceText(a.appliesToAll, a.audience);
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
