import { DatePipe } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { tap } from 'rxjs';
import { MyAnnouncement } from '../../../core/models/announcement.models';
import { MyAnnouncementDataService } from '../../../core/services/data/announcement-data.services';
import {
  UiNotificationService,
  errorMessage,
} from '../../../core/services/ui-notification.service';
import { EmptyStateComponent } from '../../../shared/components/empty-state/empty-state.component';
import { safeValue } from '../../../shared/utilities/resource-value';
import { AnnouncementContentComponent } from '../../announcements/shared/announcement-content.component';

/** One announcement. Opening it records the read; confirming is a button when HR asks for it. */
@Component({
  selector: 'app-my-announcement-view',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatProgressBarModule,
    AnnouncementContentComponent,
    EmptyStateComponent,
  ],
  template: `
    <a mat-button routerLink="/my/announcements"><mat-icon>arrow_back</mat-icon>Announcements</a>
    @if (item.error()) {
      <app-empty-state
        icon="campaign"
        title="This announcement is not available"
        [message]="error()"
      />
    } @else if (current(); as a) {
      <section class="card padded">
        <app-announcement-content [content]="a" [fetch]="fetch" />
        @if (a.requiresAck) {
          <div class="ack">
            @if (a.acknowledgedAt) {
              <mat-icon aria-hidden="true">task_alt</mat-icon>
              <span>You confirmed it on {{ a.acknowledgedAt | date: 'd MMM y, HH:mm' }}.</span>
            } @else {
              <span>HR asks you to confirm that you have read this.</span>
              <button mat-flat-button type="button" [disabled]="busy()" (click)="acknowledge()">
                I have read it
              </button>
            }
          </div>
        }
      </section>
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading the announcement" />
    }
  `,
  styleUrl: '../../announcements/announcements.scss',
  styles: `
    .card {
      max-width: 820px;
      margin-top: 8px;
    }
    .ack {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
  `,
})
export class MyAnnouncementViewComponent {
  private readonly api = inject(MyAnnouncementDataService);
  private readonly toast = inject(UiNotificationService);
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  protected readonly fetch = (fileId: number) => this.api.download(fileId);
  protected readonly busy = signal(false);
  protected readonly item = rxResource({
    stream: () =>
      this.api.getById(this.id).pipe(
        tap((a) => {
          // The read is recorded once; a failure only means it is counted next time.
          if (!a.readAt) this.api.markRead(this.id).subscribe({ error: () => undefined });
        }),
      ),
  });
  protected readonly current = linkedSignal<MyAnnouncement | undefined>(() => safeValue(this.item));
  protected readonly error = computed(() =>
    this.item.error() ? errorMessage(this.item.error()) : '',
  );

  protected acknowledge(): void {
    this.busy.set(true);
    this.api.acknowledge(this.id).subscribe({
      next: () => {
        this.busy.set(false);
        const a = this.current();
        if (a) this.current.set({ ...a, acknowledgedAt: new Date().toISOString() });
        this.toast.success('Thank you. Your confirmation was recorded.');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.toast.error(error);
      },
    });
  }
}
