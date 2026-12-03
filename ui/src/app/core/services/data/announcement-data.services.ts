import { Observable } from 'rxjs';
import {
  Announcement,
  AnnouncementDownload,
  AnnouncementFilter,
  AnnouncementInput,
  AnnouncementListItem,
  AnnouncementReader,
  MyAnnouncement,
  ReaderState,
} from '../../models/announcement.models';
import { PagedResult, PageRequest } from '../../models/common.models';

/**
 * Writing and managing announcements (announcements permissions). Draft → Published or Scheduled →
 * Withdrawn. Only a draft can be changed or deleted, because people may have read the others.
 */
export abstract class AnnouncementDataService {
  abstract query(
    request: PageRequest<AnnouncementFilter>,
  ): Observable<PagedResult<AnnouncementListItem>>;
  abstract getById(id: number): Observable<Announcement>;
  abstract create(input: AnnouncementInput): Observable<Announcement>;
  abstract update(id: number, input: AnnouncementInput): Observable<Announcement>;
  abstract delete(id: number): Observable<void>;
  /** Now, or at `publishAt` (an ISO instant in the future). */
  abstract publish(id: number, publishAt: string | null): Observable<Announcement>;
  abstract unschedule(id: number): Observable<Announcement>;
  abstract withdraw(id: number): Observable<Announcement>;
  abstract pin(id: number, isPinned: boolean): Observable<Announcement>;
  abstract addFile(id: number, file: File, isCover: boolean): Observable<Announcement>;
  abstract removeFile(id: number, fileId: number): Observable<Announcement>;
  abstract download(fileId: number): Observable<AnnouncementDownload>;
  abstract readers(
    id: number,
    request: PageRequest<{ state: ReaderState | null }>,
  ): Observable<PagedResult<AnnouncementReader>>;
}

/**
 * The signed-in user's announcements: published, not expired, and for everybody or for their
 * company, branch, department or themselves. No permission is needed.
 */
export abstract class MyAnnouncementDataService {
  /** Pinned first, then newest. */
  abstract query(request: {
    pageIndex: number;
    pageSize: number;
    unreadOnly: boolean;
  }): Observable<PagedResult<MyAnnouncement>>;
  abstract getById(id: number): Observable<MyAnnouncement>;
  abstract markRead(id: number): Observable<void>;
  abstract acknowledge(id: number): Observable<void>;
  abstract download(fileId: number): Observable<AnnouncementDownload>;
}

export const ANNOUNCEMENT_METHODS: readonly (keyof AnnouncementDataService)[] = [
  'query',
  'getById',
  'create',
  'update',
  'delete',
  'publish',
  'unschedule',
  'withdraw',
  'pin',
  'addFile',
  'removeFile',
  'download',
  'readers',
];

export const MY_ANNOUNCEMENT_METHODS: readonly (keyof MyAnnouncementDataService)[] = [
  'query',
  'getById',
  'markRead',
  'acknowledge',
  'download',
];
