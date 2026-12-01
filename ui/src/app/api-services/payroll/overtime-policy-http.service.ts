import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, switchMap, tap, throwError } from 'rxjs';
import {
  OvertimePolicy,
  OvertimePolicyInput,
  OvertimePolicyRevision,
  OvertimePreview,
  OvertimePreviewRequest,
} from '../../core/models/overtime-policy.models';
import { OvertimePolicyDataService } from '../../core/services/data/overtime-policy-data.service';
import { overtimePolicyInput } from '../../core/utilities/overtime-policy-rules';
import { API_BASE_URL } from '../api-base-url';
import { mapHttpError } from '../http-error.mapper';

/**
 * HTTP implementation of the overtime policy contract (`/api/overtime-policies`). Every write sends the
 * `rowVersion` of the policy the user was looking at (else the last one seen, else it is read first),
 * so a save made from a stale list is a 409. Read-only fields are never sent.
 */
@Injectable({ providedIn: 'root' })
export class OvertimePolicyHttpService implements OvertimePolicyDataService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  private readonly rowVersions = new Map<number, string>();

  private get url(): string {
    return `${this.baseUrl}/overtime-policies`;
  }

  getAll(): Observable<OvertimePolicy[]> {
    return this.http.get<OvertimePolicy[]>(this.url).pipe(
      map((items) => items.map((item) => this.received(item))),
      catchError((e) => this.fail(e)),
    );
  }

  getById(id: number): Observable<OvertimePolicy> {
    return this.read(id).pipe(catchError((e) => this.fail(e)));
  }

  create(input: OvertimePolicyInput): Observable<OvertimePolicy> {
    return this.http.post<OvertimePolicy>(this.url, overtimePolicyInput(input)).pipe(
      map((item) => this.received(item)),
      catchError((e) => this.fail(e)),
    );
  }

  update(id: number, input: OvertimePolicyInput, rowVersion?: string): Observable<OvertimePolicy> {
    return this.versionFor(id, rowVersion).pipe(
      switchMap((version) =>
        this.http.put<OvertimePolicy>(`${this.url}/${id}`, {
          ...overtimePolicyInput(input),
          rowVersion: version,
        }),
      ),
      map((item) => this.received(item)),
      catchError((e) => this.fail(e)),
    );
  }

  delete(id: number, rowVersion?: string): Observable<void> {
    return this.versionFor(id, rowVersion).pipe(
      switchMap((version) =>
        this.http.delete<void>(`${this.url}/${id}`, { body: { rowVersion: version } }),
      ),
      // The version before it changed too, so every remembered version may be stale.
      tap(() => this.rowVersions.clear()),
      map(() => undefined),
      catchError((e) => this.fail(e)),
    );
  }

  revise(
    id: number,
    revision: OvertimePolicyRevision,
    rowVersion?: string,
  ): Observable<OvertimePolicy> {
    // The create body without the group fields (and the end date, which the new version takes over).
    const body: Partial<OvertimePolicyInput> = overtimePolicyInput({
      ...revision,
      companyId: null,
      jobGradeId: null,
      employmentType: null,
      effectiveTo: null,
    });
    delete body.companyId;
    delete body.jobGradeId;
    delete body.employmentType;
    delete body.effectiveTo;
    return this.versionFor(id, rowVersion).pipe(
      switchMap((version) =>
        this.http.post<OvertimePolicy>(`${this.url}/${id}/revise`, {
          ...body,
          rowVersion: version,
        }),
      ),
      tap(() => this.rowVersions.clear()),
      map((item) => this.received(item)),
      catchError((e) => this.fail(e)),
    );
  }

  end(id: number, effectiveTo: string, rowVersion?: string): Observable<OvertimePolicy> {
    return this.versionFor(id, rowVersion).pipe(
      switchMap((version) =>
        this.http.post<OvertimePolicy>(`${this.url}/${id}/end`, {
          effectiveTo,
          rowVersion: version,
        }),
      ),
      map((item) => this.received(item)),
      catchError((e) => this.fail(e)),
    );
  }

  preview(request: OvertimePreviewRequest): Observable<OvertimePreview> {
    return this.http
      .post<OvertimePreview>(`${this.url}/preview`, {
        ...request,
        policy: overtimePolicyInput(request.policy),
      })
      .pipe(
        map((result) => ({ ...result, lines: result.lines ?? [] })),
        catchError((e) => this.fail(e)),
      );
  }

  private read(id: number): Observable<OvertimePolicy> {
    return this.http
      .get<OvertimePolicy>(`${this.url}/${id}`)
      .pipe(map((item) => this.received(item)));
  }

  private versionFor(id: number, explicit?: string): Observable<string> {
    const known = explicit ?? this.rowVersions.get(id);
    return known ? of(known) : this.read(id).pipe(map((item) => item.rowVersion ?? ''));
  }

  private received(raw: OvertimePolicy): OvertimePolicy {
    if (raw.rowVersion) this.rowVersions.set(raw.id, raw.rowVersion);
    return { ...raw, componentIds: raw.componentIds ?? [], rates: raw.rates ?? [] };
  }

  private fail(error: unknown): Observable<never> {
    return throwError(() => mapHttpError(error));
  }
}
