import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import {
  Announcement,
  AnnouncementDownload,
  AnnouncementFilter,
  AnnouncementInput,
  AnnouncementListItem,
  AnnouncementReader,
  MyAnnouncement,
  ReaderState,
} from '../../core/models/announcement.models';
import { PagedResult, PageRequest } from '../../core/models/common.models';
import {
  AnnouncementDataService,
  MyAnnouncementDataService,
} from '../../core/services/data/announcement-data.services';
import { API_BASE_URL } from '../api-base-url';
import { downloadGrievanceFile, uploadForm } from '../grievance/grievance-http.support';
import { mapHttpError } from '../http-error.mapper';

type Versioned<T> = T & { rowVersion?: string };

function run<T>(request: Observable<T>): Observable<T> {
  return request.pipe(catchError((e) => throwError(() => mapHttpError(e))));
}

function pageParams(request: PageRequest<object>): HttpParams {
  let params = new HttpParams()
    .set('pageIndex', request.pageIndex)
    .set('pageSize', request.pageSize);
  const search = request.search?.trim();
  if (search) params = params.set('search', search.slice(0, 100));
  if (request.sort?.active && request.sort.direction) {
    params = params.set('sort', `${request.sort.active}:${request.sort.direction}`);
  }
  for (const [key, value] of Object.entries(request.filters ?? {})) {
    if (value) params = params.set(key, String(value));
  }
  return params;
}

/** Every change carries the row version last seen of the announcement. */
@Injectable({ providedIn: 'root' })
export class AnnouncementHttpService implements AnnouncementDataService {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(API_BASE_URL)}/announcements`;
  private readonly versions = new Map<number, string>();

  query(request: PageRequest<AnnouncementFilter>): Observable<PagedResult<AnnouncementListItem>> {
    return run(
      this.http
        .get<PagedResult<Versioned<AnnouncementListItem>>>(`${this.url}/query`, {
          params: pageParams(request),
        })
        .pipe(
          map((page) => ({
            ...page,
            items: page.items.map((item) => this.keep<AnnouncementListItem>(item)),
          })),
        ),
    );
  }

  getById(id: number): Observable<Announcement> {
    return this.one(this.http.get<Versioned<Announcement>>(`${this.url}/${id}`));
  }

  create(input: AnnouncementInput): Observable<Announcement> {
    return this.one(this.http.post<Versioned<Announcement>>(this.url, input));
  }

  update(id: number, input: AnnouncementInput): Observable<Announcement> {
    return this.one(
      this.http.put<Versioned<Announcement>>(`${this.url}/${id}`, {
        ...input,
        ...this.version(id),
      }),
    );
  }

  delete(id: number): Observable<void> {
    return run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }

  publish(id: number, publishAt: string | null): Observable<Announcement> {
    return this.command(id, 'publish', { publishAt });
  }

  unschedule(id: number): Observable<Announcement> {
    return this.command(id, 'unschedule', {});
  }

  withdraw(id: number): Observable<Announcement> {
    return this.command(id, 'withdraw', {});
  }

  pin(id: number, isPinned: boolean): Observable<Announcement> {
    return this.command(id, 'pin', { isPinned });
  }

  addFile(id: number, file: File, isCover: boolean): Observable<Announcement> {
    const body = uploadForm(this.versions.get(id) ?? '', file, { cover: String(isCover) });
    return this.one(this.http.post<Versioned<Announcement>>(`${this.url}/${id}/files`, body));
  }

  removeFile(id: number, fileId: number): Observable<Announcement> {
    return this.one(
      this.http.delete<Versioned<Announcement>>(`${this.url}/files/${fileId}`, {
        body: this.version(id),
      }),
    );
  }

  download(fileId: number): Observable<AnnouncementDownload> {
    return downloadGrievanceFile(this.http, `${this.url}/files/${fileId}`);
  }

  readers(
    id: number,
    request: PageRequest<{ state: ReaderState | null }>,
  ): Observable<PagedResult<AnnouncementReader>> {
    return run(
      this.http.get<PagedResult<AnnouncementReader>>(`${this.url}/${id}/readers`, {
        params: pageParams(request),
      }),
    );
  }

  private command(id: number, name: string, extra: object): Observable<Announcement> {
    return this.one(
      this.http.post<Versioned<Announcement>>(`${this.url}/${id}/${name}`, {
        ...this.version(id),
        ...extra,
      }),
    );
  }

  private one(request: Observable<Versioned<Announcement>>): Observable<Announcement> {
    return run(request.pipe(map((item) => this.keep<Announcement>(item))));
  }

  private keep<T extends { id: number }>(raw: Versioned<T>): T {
    const { rowVersion, ...rest } = raw;
    if (rowVersion) this.versions.set(raw.id, rowVersion);
    return rest as unknown as T;
  }

  private version(id: number): { rowVersion: string | undefined } {
    return { rowVersion: this.versions.get(id) };
  }
}

/** The server decides what is for the caller, so no employee id is ever sent. */
@Injectable({ providedIn: 'root' })
export class MyAnnouncementHttpService implements MyAnnouncementDataService {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(API_BASE_URL)}/me/announcements`;

  query(request: {
    pageIndex: number;
    pageSize: number;
    unreadOnly: boolean;
  }): Observable<PagedResult<MyAnnouncement>> {
    return run(this.http.get<PagedResult<MyAnnouncement>>(this.url, { params: { ...request } }));
  }

  getById(id: number): Observable<MyAnnouncement> {
    return run(this.http.get<MyAnnouncement>(`${this.url}/${id}`));
  }

  markRead(id: number): Observable<void> {
    return run(this.http.post<void>(`${this.url}/${id}/read`, null));
  }

  acknowledge(id: number): Observable<void> {
    return run(this.http.post<void>(`${this.url}/${id}/acknowledge`, null));
  }

  download(fileId: number): Observable<AnnouncementDownload> {
    return downloadGrievanceFile(this.http, `${this.url}/files/${fileId}`);
  }
}
