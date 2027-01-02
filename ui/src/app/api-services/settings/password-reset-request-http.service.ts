import { HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import { PagedResult, PageRequest } from '../../core/models/common.models';
import { PasswordResetRequest, localDateTime } from '../../core/models/settings.models';
import { PasswordResetRequestDataService } from '../../core/services/data/settings-data.services';
import { MAX_SEARCH_LENGTH } from '../http-crud.service';
import {
  ApiShape,
  RecruitmentHttpBase,
  Versioned,
  textOrNull,
} from '../recruitment/recruitment-http.base';
import { settingsError } from './settings-http.errors';

const PAGE_SIZE = 200;

/**
 * HTTP implementation of the password reset requests (`/password-reset-requests`, administrators only).
 * The list is a paged `GET` on the resource itself (there is no `/query`). `complete` carries the
 * password in the request body only: it is never kept, logged or put into an error.
 */
@Injectable({ providedIn: 'root' })
export class PasswordResetRequestHttpService
  extends RecruitmentHttpBase<PasswordResetRequest>
  implements PasswordResetRequestDataService
{
  protected readonly resource = 'password-reset-requests';
  protected readonly filterKeys = ['status'];
  protected readonly sortKeys: readonly string[] = [];

  protected normalise(raw: ApiShape<PasswordResetRequest>): Versioned<PasswordResetRequest> {
    return {
      ...raw,
      displayName: raw.displayName ?? '',
      employeeCode: raw.employeeCode ?? '',
      phone: raw.phone ?? '',
      resolvedByName: raw.resolvedByName ?? '',
      note: raw.note ?? '',
      requestedOn: localDateTime(raw.requestedAtUtc),
      resolvedOn: localDateTime(raw.resolvedAtUtc),
    } as Versioned<PasswordResetRequest>;
  }

  protected override fail(error: unknown): Observable<never> {
    return throwError(() => settingsError(error));
  }

  override query(request: PageRequest<object>): Observable<PagedResult<PasswordResetRequest>> {
    let params = new HttpParams()
      .set('pageIndex', request.pageIndex)
      .set('pageSize', Math.min(request.pageSize, PAGE_SIZE));
    const status = String(
      (request.filters as Record<string, unknown> | undefined)?.['status'] ?? '',
    );
    if (status && status.toLowerCase() !== 'all') {
      params = params.set('status', status);
    }
    const search = request.search?.trim().slice(0, MAX_SEARCH_LENGTH);
    if (search) {
      params = params.set('search', search);
    }
    return this.http.get<PagedResult<ApiShape<PasswordResetRequest>>>(this.url, { params }).pipe(
      map((page) => ({ ...page, items: page.items.map((item) => this.keep(item)) })),
      catchError((e) => this.fail(e)),
    );
  }

  override getAll(): Observable<PasswordResetRequest[]> {
    return this.query({ pageIndex: 0, pageSize: PAGE_SIZE }).pipe(map((page) => page.items));
  }

  complete(id: number, newPassword: string): Observable<PasswordResetRequest> {
    return this.command(id, 'complete', { newPassword }).pipe(catchError((e) => this.fail(e)));
  }

  reject(id: number, note: string): Observable<PasswordResetRequest> {
    return this.command(id, 'reject', { note: textOrNull(note) }).pipe(
      catchError((e) => this.fail(e)),
    );
  }

  create(): Observable<PasswordResetRequest> {
    return throwError(() => ({
      code: 'Unknown',
      message: 'Requests are made from the sign-in page.',
    }));
  }

  update(): Observable<PasswordResetRequest> {
    return this.create();
  }
}
