import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnDestroy, effect, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { Observable } from 'rxjs';
import {
  AnnouncementCategory,
  AnnouncementDownload,
  AnnouncementFile,
  AnnouncementPriority,
} from '../../../core/models/announcement.models';
import { UiNotificationService } from '../../../core/services/ui-notification.service';
import { ANNOUNCEMENT_PRIORITY_TONES, fileSize } from '../../../core/utilities/announcements';
import { downloadFile } from '../../../core/utilities/file-download';
import { StatusBadgeComponent } from '../../../shared/components/status-badge/status-badge.component';

export interface AnnouncementContent {
  title: string;
  summary: string;
  body: string;
  category: AnnouncementCategory;
  priority: AnnouncementPriority;
  publishedAt: string | null;
  publishedBy: string | null;
  files: readonly AnnouncementFile[];
}

/**
 * An announcement as people read it: the cover picture, the title, who and when, the text (plain,
 * line breaks kept, never HTML) and the files. Used by HR's preview and the employee's page.
 */
@Component({
  selector: 'app-announcement-content',
  imports: [DatePipe, MatButtonModule, MatIconModule, StatusBadgeComponent],
  template: `
    @let a = content();
    <article class="content">
      @if (coverUrl(); as url) {
        <img class="cover" [src]="url" alt="" />
      }
      <div class="tags">
        <span class="tag">{{ a.category }}</span>
        @if (a.priority !== 'Normal') {
          <app-status-badge [status]="a.priority" [tone]="tones[a.priority]" />
        }
      </div>
      <h2 class="title">{{ a.title }}</h2>
      @if (a.publishedAt) {
        <p class="meta">
          {{ a.publishedAt | date: 'd MMM y, HH:mm' }}
          @if (a.publishedBy) {
            · {{ a.publishedBy }}
          }
        </p>
      }
      <p class="summary">{{ a.summary }}</p>
      <div class="body">{{ a.body }}</div>
      @if (documents().length) {
        <ul class="files" aria-label="Files">
          @for (f of documents(); track f.id) {
            <li>
              <button
                mat-button
                type="button"
                [attr.aria-label]="'Download ' + f.fileName"
                (click)="save(f)"
              >
                <mat-icon>download</mat-icon>{{ f.fileName }}
              </button>
              <span class="meta">{{ size(f.sizeBytes) }}</span>
            </li>
          }
        </ul>
      }
    </article>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cover {
      width: 100%;
      max-height: 320px;
      object-fit: cover;
      border-radius: var(--app-radius-lg);
    }
    .tags {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .tag {
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--mat-sys-surface-container-high);
      font-size: 12px;
      font-weight: 600;
    }
    .title {
      margin: 0;
      font-size: 20px;
    }
    .meta {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      font-size: 12.5px;
    }
    .summary {
      margin: 0;
      font-weight: 600;
    }
    .body {
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      line-height: 1.6;
    }
    .files {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .files li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 8px;
    }
  `,
})
export class AnnouncementContentComponent implements OnDestroy {
  readonly content = input.required<AnnouncementContent>();
  /** Fetches a file of the announcement (HR's or the employee's endpoint). */
  readonly fetch = input.required<(fileId: number) => Observable<AnnouncementDownload>>();

  private readonly toast = inject(UiNotificationService);
  protected readonly tones = ANNOUNCEMENT_PRIORITY_TONES;
  protected readonly coverUrl = signal<string | null>(null);
  protected readonly size = fileSize;
  protected documents = () => this.content().files.filter((f) => !f.isCover);

  constructor() {
    inject(DestroyRef);
    // The cover is fetched like any file (it needs the session), then shown from memory.
    effect((onCleanup) => {
      const cover = this.content().files.find((f) => f.isCover);
      this.release();
      if (!cover) return;
      const sub = this.fetch()(cover.id).subscribe({
        next: (file) => this.coverUrl.set(URL.createObjectURL(file.blob)),
        error: () => this.coverUrl.set(null),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected save(file: AnnouncementFile): void {
    this.fetch()(file.id).subscribe({
      next: (download) => downloadFile(download),
      error: (error: unknown) => this.toast.error(error),
    });
  }

  ngOnDestroy(): void {
    this.release();
  }

  private release(): void {
    const url = this.coverUrl();
    if (url) URL.revokeObjectURL(url);
    this.coverUrl.set(null);
  }
}
