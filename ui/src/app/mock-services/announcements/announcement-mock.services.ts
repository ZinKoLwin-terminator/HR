import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { APP_CONFIG } from '../../core/configuration/app-config';
import {
  Announcement,
  AnnouncementDownload,
  AnnouncementFile,
  AnnouncementFilter,
  AnnouncementInput,
  AnnouncementListItem,
  AnnouncementReader,
  AnnouncementState,
  MyAnnouncement,
  ReaderState,
} from '../../core/models/announcement.models';
import { PagedResult, PageRequest } from '../../core/models/common.models';
import { CurrentUserService } from '../../core/services/current-user.service';
import {
  AnnouncementDataService,
  MyAnnouncementDataService,
} from '../../core/services/data/announcement-data.services';
import { announcementErrors, announcementFileProblem } from '../../core/utilities/announcements';
import {
  StoredAnnouncement,
  mockAnnouncements,
} from '../../mock-data/announcements/announcements.mock';
import { paginate } from '../../shared/utilities/query.util';
import { ActivityMockService } from '../activity/activity-mock.service';
import { NotificationMockService } from '../activity/notification-mock.service';
import { EmployeeMockService } from '../employees/employee-mock.service';
import { mockError, mockResponse } from '../mock-response';
import { persistedSignal } from '../persistence';
import { initialRecords } from '../seed-mode';
import { UserMockService } from '../settings/settings-mock.services';

interface Receipt {
  readAt: string;
  acknowledgedAt: string | null;
}

/** File contents live in memory only: after a reload the demo no longer has them. */
const contents = new Map<number, Blob>();

const now = () => new Date().toISOString();

/**
 * Announcements in the browser (a simulation that enforces nothing). A scheduled one counts as
 * published once its time has passed; publishing now tells the people it is for through the
 * notification bell. Receipts are kept per user.
 */
@Injectable({ providedIn: 'root' })
export class AnnouncementMockService implements AnnouncementDataService {
  private readonly latency = inject(APP_CONFIG).mockLatencyMs;
  private readonly user = inject(CurrentUserService);
  private readonly users = inject(UserMockService);
  private readonly employees = inject(EmployeeMockService);
  private readonly notifications = inject(NotificationMockService);
  private readonly activity = inject(ActivityMockService);
  private readonly store = persistedSignal<StoredAnnouncement[]>('announcements', () => [
    ...initialRecords(mockAnnouncements()),
  ]);
  /** `announcementId:userId` → receipt. */
  private readonly receipts = persistedSignal<Record<string, Receipt>>(
    'announcement_receipts',
    () => ({}),
  );

  // ---- HR -------------------------------------------------------------------------------

  query(request: PageRequest<AnnouncementFilter>): Observable<PagedResult<AnnouncementListItem>> {
    return this.respond(() => {
      const term = request.search?.trim().toLowerCase() ?? '';
      const { state, category } = request.filters ?? {};
      const rows = this.store()
        .filter((a) => !state || this.stateOf(a) === state)
        .filter((a) => !category || a.category === category)
        .filter((a) => !term || `${a.title} ${a.summary}`.toLowerCase().includes(term))
        .sort((a, b) => b.id - a.id)
        .map((a) => this.listItem(a));
      return paginate(rows, request.pageIndex, request.pageSize);
    });
  }

  getById(id: number): Observable<Announcement> {
    return this.respond(() => this.detail(this.require(id)));
  }

  create(input: AnnouncementInput): Observable<Announcement> {
    return this.respond(() => {
      this.check(input);
      const created: StoredAnnouncement = {
        ...this.clean(input),
        id: Math.max(0, ...this.store().map((a) => a.id)) + 1,
        status: 'Draft',
        publishAt: null,
        publishedBy: null,
        files: [],
      };
      this.store.update((list) => [...list, created]);
      this.activity.record('organization', `Announcement "${created.title}" created`);
      return this.detail(created);
    });
  }

  update(id: number, input: AnnouncementInput): Observable<Announcement> {
    return this.change(id, 'updated', (a) => {
      this.draft(a);
      this.check(input);
      return { ...a, ...this.clean(input) };
    });
  }

  delete(id: number): Observable<void> {
    return this.respond(() => {
      const a = this.require(id);
      if (a.status !== 'Draft') {
        throw mockError(
          'Conflict',
          'Only a draft can be deleted. Withdraw a published announcement instead.',
        );
      }
      a.files.forEach((f) => contents.delete(f.id));
      this.store.update((list) => list.filter((item) => item.id !== id));
      this.activity.record('organization', `Announcement "${a.title}" deleted`);
    });
  }

  publish(id: number, publishAt: string | null): Observable<Announcement> {
    const later = !!publishAt && publishAt > now();
    return this.change(id, later ? 'scheduled' : 'published', (a) => {
      if (a.status !== 'Draft') throw mockError('Conflict', 'Only a draft can be published.');
      const start = later ? publishAt : now();
      if (a.expiresAt && a.expiresAt <= start) {
        const message = 'The announcement would already have expired. Change its expiry first.';
        throw mockError('Validation', message, { expiresAt: message });
      }
      const published: StoredAnnouncement = {
        ...a,
        status: later ? 'Scheduled' : 'Published',
        publishAt: start,
        publishedBy: this.user.current().displayName,
      };
      if (!later) {
        // A scheduled one is not announced in the demo: there is no background publisher.
        this.notifications.add(
          {
            title: published.title,
            message: published.summary,
            icon: 'campaign',
            link: `/my/announcements/${id}`,
          },
          this.recipients(published).map((u) => u.id),
        );
      }
      return published;
    });
  }

  unschedule(id: number): Observable<Announcement> {
    return this.change(id, 'taken back to a draft', (a) => {
      if (this.stateOf(a) !== 'Scheduled') {
        throw mockError('Conflict', 'Only a scheduled announcement can be taken back to a draft.');
      }
      return { ...a, status: 'Draft', publishAt: null, publishedBy: null };
    });
  }

  withdraw(id: number): Observable<Announcement> {
    return this.change(id, 'withdrawn', (a) => {
      if (!this.isPublished(a)) {
        throw mockError('Conflict', 'Only a published announcement can be withdrawn.');
      }
      return { ...a, status: 'Withdrawn' };
    });
  }

  pin(id: number, isPinned: boolean): Observable<Announcement> {
    return this.change(id, isPinned ? 'pinned' : 'unpinned', (a) => {
      if (!this.isPublished(a)) {
        throw mockError('Conflict', 'Only a published announcement can be pinned or unpinned.');
      }
      return { ...a, isPinned };
    });
  }

  addFile(id: number, file: File, isCover: boolean): Observable<Announcement> {
    return this.change(id, 'updated', (a) => {
      this.draft(a);
      const problem = announcementFileProblem(file, isCover, a.files);
      if (problem) throw mockError('Validation', problem, { file: problem });
      const fileId = Math.max(0, ...this.store().flatMap((x) => x.files.map((f) => f.id))) + 1;
      contents.set(fileId, file);
      const added: AnnouncementFile = {
        id: fileId,
        fileName: file.name,
        contentType: file.type,
        sizeBytes: file.size,
        isCover,
      };
      return { ...a, files: [...a.files, added] };
    });
  }

  removeFile(id: number, fileId: number): Observable<Announcement> {
    return this.change(id, 'updated', (a) => {
      this.draft(a);
      contents.delete(fileId);
      return { ...a, files: a.files.filter((f) => f.id !== fileId) };
    });
  }

  download(fileId: number): Observable<AnnouncementDownload> {
    return this.respond(() => {
      const file = this.store()
        .flatMap((a) => a.files)
        .find((f) => f.id === fileId);
      const blob = contents.get(fileId);
      if (!file || !blob) {
        throw mockError('NotFound', 'The file is not kept in the demo after a reload.');
      }
      return { blob, fileName: file.fileName };
    });
  }

  readers(
    id: number,
    request: PageRequest<{ state: ReaderState | null }>,
  ): Observable<PagedResult<AnnouncementReader>> {
    return this.respond(() => {
      const a = this.require(id);
      const term = request.search?.trim().toLowerCase() ?? '';
      const state = request.filters?.state ?? null;
      const rows = this.recipients(a)
        .map((u) => {
          const receipt = this.receipts()[`${id}:${u.id}`];
          const employee = this.employees.records().find((e) => e.id === u.employeeId);
          return {
            userId: u.id,
            name: u.displayName,
            employeeCode: employee?.employeeCode ?? null,
            departmentName: null,
            readAt: receipt?.readAt ?? null,
            acknowledgedAt: receipt?.acknowledgedAt ?? null,
          } satisfies AnnouncementReader;
        })
        .filter((r) => !term || r.name.toLowerCase().includes(term))
        .filter(
          (r) =>
            !state ||
            (state === 'Read' && r.readAt) ||
            (state === 'Unread' && !r.readAt) ||
            (state === 'Acknowledged' && r.acknowledgedAt) ||
            (state === 'NotAcknowledged' && !r.acknowledgedAt),
        )
        .sort((x, y) => x.name.localeCompare(y.name));
      return paginate(rows, request.pageIndex, request.pageSize);
    });
  }

  // ---- The employee ---------------------------------------------------------------------

  /** For MyAnnouncementDataService (bound through {@link MyAnnouncementMockService}). */
  myQuery(request: {
    pageIndex: number;
    pageSize: number;
    unreadOnly: boolean;
  }): Observable<PagedResult<MyAnnouncement>> {
    return this.respond(() => {
      const me = this.user.current().id;
      const rows = this.visible()
        .filter((a) => !request.unreadOnly || !this.receipts()[`${a.id}:${me}`])
        .sort(
          (a, b) =>
            Number(b.isPinned) - Number(a.isPinned) ||
            (b.publishAt ?? '').localeCompare(a.publishAt ?? '') ||
            b.id - a.id,
        )
        .map((a) => ({ ...this.mine(a), body: '' }));
      return paginate(rows, request.pageIndex, request.pageSize);
    });
  }

  myGetById(id: number): Observable<MyAnnouncement> {
    return this.respond(() => this.mine(this.requireVisible(id)));
  }

  markRead(id: number): Observable<void> {
    return this.respond(() => this.record(id, false));
  }

  acknowledge(id: number): Observable<void> {
    return this.respond(() => this.record(id, true));
  }

  myDownload(fileId: number): Observable<AnnouncementDownload> {
    const owner = this.visible().find((a) => a.files.some((f) => f.id === fileId));
    return owner
      ? this.download(fileId)
      : this.respond(() => {
          throw mockError('NotFound', `Attachment #${fileId} was not found.`);
        });
  }

  // ---- Rules ----------------------------------------------------------------------------

  private stateOf(a: StoredAnnouncement): AnnouncementState {
    const published =
      a.status === 'Published' || (a.status === 'Scheduled' && (a.publishAt ?? '') <= now());
    if (!published) return a.status === 'Scheduled' ? 'Scheduled' : a.status;
    return a.expiresAt && a.expiresAt <= now() ? 'Expired' : 'Published';
  }

  private isPublished(a: StoredAnnouncement): boolean {
    return this.stateOf(a) === 'Published' || this.stateOf(a) === 'Expired';
  }

  /** Accounts that can sign in and, unless it is for everybody, whose employee is in the audience. */
  private recipients(a: StoredAnnouncement) {
    return this.users
      .records()
      .filter((u) => u.status === 'Active')
      .filter((u) => {
        const e = this.employees.records().find((x) => x.id === u.employeeId);
        if (a.appliesToAll) return !e?.exitDate;
        return !!e && !e.exitDate && this.covers(a, e);
      });
  }

  private covers(
    a: StoredAnnouncement,
    e: { id: number; companyId: number; branchId: number; departmentId: number },
  ): boolean {
    return (
      a.appliesToAll ||
      a.audience.some(
        (t) =>
          (t.kind === 'Company' && t.id === e.companyId) ||
          (t.kind === 'Branch' && t.id === e.branchId) ||
          (t.kind === 'Department' && t.id === e.departmentId) ||
          (t.kind === 'Employee' && t.id === e.id),
      )
    );
  }

  private visible(): StoredAnnouncement[] {
    const employeeId = this.user.current().employeeId;
    const e = this.employees.records().find((x) => x.id === employeeId);
    return this.store()
      .filter((a) => this.stateOf(a) === 'Published')
      .filter((a) => a.appliesToAll || (!!e && this.covers(a, e)));
  }

  private requireVisible(id: number): StoredAnnouncement {
    const found = this.visible().find((a) => a.id === id);
    if (!found) throw mockError('NotFound', `Announcement #${id} was not found.`);
    return found;
  }

  private record(id: number, acknowledge: boolean): void {
    const a = this.requireVisible(id);
    if (acknowledge && !a.requiresAck) {
      throw mockError('Conflict', 'This announcement does not need to be acknowledged.');
    }
    const key = `${id}:${this.user.current().id}`;
    const existing = this.receipts()[key];
    const receipt: Receipt = existing ?? { readAt: now(), acknowledgedAt: null };
    if (acknowledge && !receipt.acknowledgedAt) receipt.acknowledgedAt = now();
    this.receipts.update((map) => ({ ...map, [key]: { ...receipt } }));
  }

  private mine(a: StoredAnnouncement): MyAnnouncement {
    const receipt = this.receipts()[`${a.id}:${this.user.current().id}`];
    return {
      id: a.id,
      title: a.title,
      summary: a.summary,
      body: a.body,
      category: a.category,
      priority: a.priority,
      isPinned: a.isPinned,
      requiresAck: a.requiresAck,
      publishedAt: a.publishAt ?? '',
      publishedBy: a.publishedBy,
      readAt: receipt?.readAt ?? null,
      acknowledgedAt: receipt?.acknowledgedAt ?? null,
      files: a.files,
    };
  }

  private counts(a: StoredAnnouncement) {
    const people = this.recipients(a);
    const receipts = people.map((u) => this.receipts()[`${a.id}:${u.id}`]).filter(Boolean);
    return {
      recipientCount: people.length,
      readCount: receipts.length,
      acknowledgedCount: receipts.filter((r) => r.acknowledgedAt).length,
    };
  }

  private listItem(a: StoredAnnouncement): AnnouncementListItem {
    const { readCount, acknowledgedCount } = this.counts(a);
    return {
      id: a.id,
      title: a.title,
      summary: a.summary,
      category: a.category,
      priority: a.priority,
      isPinned: a.isPinned,
      requiresAck: a.requiresAck,
      appliesToAll: a.appliesToAll,
      targetCount: a.audience.length,
      state: this.stateOf(a),
      publishAt: a.publishAt,
      expiresAt: a.expiresAt,
      publishedBy: a.publishedBy,
      readCount,
      acknowledgedCount,
    };
  }

  private detail(a: StoredAnnouncement): Announcement {
    const { status, ...rest } = a;
    void status;
    return { ...rest, state: this.stateOf(a), ...this.counts(a) };
  }

  private clean(input: AnnouncementInput): AnnouncementInput {
    return {
      ...input,
      title: input.title.trim(),
      summary: input.summary.trim(),
      body: input.body.trim(),
      audience: input.appliesToAll ? [] : input.audience,
    };
  }

  private check(input: AnnouncementInput): void {
    const errors = announcementErrors(input);
    const keys = Object.keys(errors);
    if (keys.length) {
      throw mockError(
        'Validation',
        keys.length === 1 ? errors[keys[0]] : 'One or more validation errors occurred.',
        errors,
      );
    }
  }

  private draft(a: StoredAnnouncement): void {
    if (a.status !== 'Draft') throw mockError('Conflict', 'Only a draft can be changed.');
  }

  private require(id: number): StoredAnnouncement {
    const found = this.store().find((a) => a.id === id);
    if (!found) throw mockError('NotFound', `Announcement #${id} was not found.`);
    return found;
  }

  private change(
    id: number,
    action: string,
    apply: (a: StoredAnnouncement) => StoredAnnouncement,
  ): Observable<Announcement> {
    return this.respond(() => {
      const next = apply(this.require(id));
      this.store.update((list) => list.map((a) => (a.id === id ? next : a)));
      this.activity.record('organization', `Announcement "${next.title}" ${action}`);
      return this.detail(next);
    });
  }

  private respond<T>(work: () => T): Observable<T> {
    return mockResponse(work, this.latency);
  }
}

/** The employee's side of {@link AnnouncementMockService}. */
@Injectable({ providedIn: 'root' })
export class MyAnnouncementMockService implements MyAnnouncementDataService {
  private readonly all = inject(AnnouncementMockService);

  query(request: { pageIndex: number; pageSize: number; unreadOnly: boolean }) {
    return this.all.myQuery(request);
  }

  getById(id: number) {
    return this.all.myGetById(id);
  }

  markRead(id: number) {
    return this.all.markRead(id);
  }

  acknowledge(id: number) {
    return this.all.acknowledge(id);
  }

  download(fileId: number) {
    return this.all.myDownload(fileId);
  }
}
