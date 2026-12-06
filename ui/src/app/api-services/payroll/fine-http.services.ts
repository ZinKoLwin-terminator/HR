import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import {
  CreateModel,
  PagedResult,
  PageRequest,
  UpdateModel,
} from '../../core/models/common.models';
import {
  Fine,
  FineApproval,
  FineFilter,
  FineGeneration,
  FineInput,
  FineIssue,
  FinePolicy,
  FineStaffRow,
  FineStateTotal,
  FineType,
  MyFine,
  MyFineTotals,
} from '../../core/models/fine.models';
import {
  FineDataService,
  FinePolicyDataService,
  FineTypeDataService,
  MyFineDataService,
} from '../../core/services/data/fine-data.services';
import { API_BASE_URL } from '../api-base-url';
import { HttpCrudService } from '../http-crud.service';
import { mapHttpError } from '../http-error.mapper';

/** Fine types: status changes use the activate and deactivate commands, as in `HttpCrudService`. */
@Injectable({ providedIn: 'root' })
export class FineTypeHttpService extends HttpCrudService<FineType> implements FineTypeDataService {
  protected readonly resource = 'fine-types';
  protected readonly filterKeys = ['status'] as const;
  protected override readonly sortKeys = ['id', 'code', 'name', 'status'] as const;
}

type Versioned<T> = T & { rowVersion?: string };

/** Keeps the row version last seen of each record and sends it with every change. */
export abstract class VersionedHttp {
  protected readonly http = inject(HttpClient);
  protected readonly base = inject(API_BASE_URL);
  private readonly versions = new Map<number, string>();

  protected keep<T extends { id: number }>(raw: Versioned<T>): T {
    const { rowVersion, ...rest } = raw;
    if (rowVersion) this.versions.set(raw.id, rowVersion);
    return rest as unknown as T;
  }

  protected version(id: number): { rowVersion: string | undefined } {
    return { rowVersion: this.versions.get(id) };
  }

  protected run<T>(request: Observable<T>): Observable<T> {
    return request.pipe(catchError((e) => throwError(() => mapHttpError(e))));
  }
}

@Injectable({ providedIn: 'root' })
export class FinePolicyHttpService extends VersionedHttp implements FinePolicyDataService {
  private readonly url = `${this.base}/fine-policies`;

  getAll(): Observable<FinePolicy[]> {
    return this.run(
      this.http
        .get<Versioned<FinePolicy>[]>(this.url)
        .pipe(map((items) => items.map((item) => this.keep<FinePolicy>(item)))),
    );
  }

  create(model: CreateModel<FinePolicy>): Observable<FinePolicy> {
    return this.run(
      this.http
        .post<Versioned<FinePolicy>>(this.url, policyBody(model))
        .pipe(map((item) => this.keep<FinePolicy>(item))),
    );
  }

  update(id: number, changes: UpdateModel<FinePolicy>): Observable<FinePolicy> {
    return this.run(
      this.http
        .put<Versioned<FinePolicy>>(`${this.url}/${id}`, {
          ...policyBody(changes),
          ...this.version(id),
        })
        .pipe(map((item) => this.keep<FinePolicy>(item))),
    );
  }

  delete(id: number): Observable<void> {
    return this.run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }
}

/** Fines: the list is paged only, and every change of one fine carries its row version. */
@Injectable({ providedIn: 'root' })
export class FineHttpService extends VersionedHttp implements FineDataService {
  private readonly url = `${this.base}/fines`;

  query(request: PageRequest<FineFilter>): Observable<PagedResult<Fine>> {
    let params = this.params(request.search ?? '', request.filters ?? {})
      .set('pageIndex', request.pageIndex)
      .set('pageSize', request.pageSize);
    if (request.sort?.active && request.sort.direction) {
      params = params.set('sort', `${request.sort.active}:${request.sort.direction}`);
    }
    return this.run(
      this.http
        .get<PagedResult<Versioned<Fine>>>(`${this.url}/query`, { params })
        .pipe(map((page) => ({ ...page, items: page.items.map((item) => this.keep<Fine>(item)) }))),
    );
  }

  summary(search: string, filters: Partial<FineFilter>): Observable<FineStateTotal[]> {
    const params = this.params(search, { ...filters, state: null });
    return this.run(this.http.get<FineStateTotal[]>(`${this.url}/summary`, { params }));
  }

  byEmployee(search: string, filters: Partial<FineFilter>): Observable<FineStaffRow[]> {
    const params = this.params(search, { ...filters, state: null });
    return this.run(this.http.get<FineStaffRow[]>(`${this.url}/by-employee`, { params }));
  }

  create(input: FineInput): Observable<Fine> {
    return this.one(this.http.post<Versioned<Fine>>(this.url, input));
  }

  update(id: number, input: FineInput): Observable<Fine> {
    return this.one(
      this.http.put<Versioned<Fine>>(`${this.url}/${id}`, { ...input, ...this.version(id) }),
    );
  }

  delete(id: number): Observable<void> {
    return this.run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }

  approve(ids: readonly number[]): Observable<FineApproval> {
    return this.run(this.http.post<FineApproval>(`${this.url}/approve`, { ids }));
  }

  reject(id: number, reason: string): Observable<Fine> {
    return this.command(id, 'reject', { reason });
  }

  waive(id: number, reason: string): Observable<Fine> {
    return this.command(id, 'waive', { reason });
  }

  reopen(id: number): Observable<Fine> {
    return this.command(id, 'reopen', {});
  }

  generate(year: number, month: number, save: boolean): Observable<FineGeneration> {
    return this.run(this.http.post<FineGeneration>(`${this.url}/generate`, { year, month, save }));
  }

  issues(runId: number): Observable<FineIssue[]> {
    return this.run(this.http.get<FineIssue[]>(`${this.url}/issues`, { params: { runId } }));
  }

  private command(id: number, name: string, extra: object): Observable<Fine> {
    return this.one(
      this.http.post<Versioned<Fine>>(`${this.url}/${id}/${name}`, {
        ...this.version(id),
        ...extra,
      }),
    );
  }

  private one(request: Observable<Versioned<Fine>>): Observable<Fine> {
    return this.run(request.pipe(map((item) => this.keep<Fine>(item))));
  }

  private params(search: string, filters: Partial<FineFilter>): HttpParams {
    let params = new HttpParams();
    if (search.trim()) params = params.set('search', search.trim().slice(0, 100));
    for (const [key, value] of Object.entries(filters)) {
      if (value !== null && value !== undefined && value !== '') params = params.set(key, value);
    }
    return params;
  }
}

/** "My fines": the server decides which employee is meant, so no employee id is ever sent. */
@Injectable({ providedIn: 'root' })
export class MyFineHttpService implements MyFineDataService {
  private readonly http = inject(HttpClient);
  private readonly url = `${inject(API_BASE_URL)}/me/fines`;

  query(request: { pageIndex: number; pageSize: number }): Observable<PagedResult<MyFine>> {
    return this.http
      .get<PagedResult<MyFine>>(this.url, { params: { ...request } })
      .pipe(catchError((e) => throwError(() => mapHttpError(e))));
  }

  totals(): Observable<MyFineTotals> {
    return this.http
      .get<MyFineTotals>(`${this.url}/totals`)
      .pipe(catchError((e) => throwError(() => mapHttpError(e))));
  }
}

function policyBody(model: UpdateModel<FinePolicy>) {
  return {
    companyId: model.companyId ?? null,
    mode: model.mode,
    effectiveFrom: model.effectiveFrom || null,
    freeOccurrences: model.freeOccurrences,
    capPercent: model.capPercent ?? null,
    tiers: model.tiers,
  };
}
