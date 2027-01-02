import { Injectable } from '@angular/core';
import { Observable, throwError } from 'rxjs';
import { PagedResult, PageRequest } from '../../core/models/common.models';
import { PasswordResetRequest, localDateTime } from '../../core/models/settings.models';
import { MIN_PASSWORD_LENGTH } from '../../core/services/auth.service';
import { PasswordResetRequestDataService } from '../../core/services/data/settings-data.services';
import { mockError, mockResponse } from '../mock-response';

/**
 * Demo stand-in: requests made from the mock sign-in page are kept for the session only (nothing
 * is persisted and no sign-in exists). It lets the list and the "Set new password" action be tried.
 */
@Injectable({ providedIn: 'root' })
export class PasswordResetRequestMockService implements PasswordResetRequestDataService {
  private rows: PasswordResetRequest[] = [];
  private next = 1;

  /** Called by the mock sign-in page. Same outcome whatever was typed. */
  record(identifier: string, channel: 'Web' | 'Mobile'): void {
    const typed = identifier.trim();
    if (
      !typed ||
      this.rows.some((r) => r.status === 'Pending' && r.requestedIdentifier === typed)
    ) {
      return;
    }
    this.rows.unshift({
      id: this.next++,
      requestedIdentifier: typed,
      identifierType: /^\+?[\d\s-]{7,}$/.test(typed) ? 'Phone' : 'EmployeeCode',
      userId: null,
      displayName: '',
      employeeCode: '',
      phone: '',
      channel,
      status: 'Pending',
      requestedAtUtc: new Date().toISOString(),
      requestedOn: localDateTime(new Date().toISOString()),
      resolvedAtUtc: null,
      resolvedOn: '',
      resolvedByName: '',
      note: '',
      canReset: false,
    });
  }

  getAll(): Observable<PasswordResetRequest[]> {
    return mockResponse(() => this.rows, 150);
  }

  getById(id: number): Observable<PasswordResetRequest> {
    return mockResponse(() => this.find(id), 150);
  }

  query(
    request: PageRequest<Record<string, unknown>>,
  ): Observable<PagedResult<PasswordResetRequest>> {
    return mockResponse(() => {
      const status = String(request.filters?.['status'] ?? '');
      const search = (request.search ?? '').trim().toLowerCase();
      const all = this.rows.filter(
        (r) =>
          (!status || status === 'All' || r.status === status) &&
          (!search || `${r.requestedIdentifier} ${r.displayName}`.toLowerCase().includes(search)),
      );
      const start = request.pageIndex * request.pageSize;
      return {
        items: all.slice(start, start + request.pageSize),
        total: all.length,
        pageIndex: request.pageIndex,
        pageSize: request.pageSize,
      };
    }, 150);
  }

  complete(id: number, newPassword: string): Observable<PasswordResetRequest> {
    return mockResponse(() => {
      const row = this.pending(id);
      if (newPassword.length < MIN_PASSWORD_LENGTH) {
        throw mockError('Validation', 'The password could not be set.', {
          newPassword: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
        });
      }
      return this.close(row, 'Completed', '');
    }, 200);
  }

  reject(id: number, note: string): Observable<PasswordResetRequest> {
    return mockResponse(() => this.close(this.pending(id), 'Rejected', note.trim()), 200);
  }

  create(): Observable<PasswordResetRequest> {
    return throwError(() => mockError('Unknown', 'Requests are made from the sign-in page.'));
  }

  update(): Observable<PasswordResetRequest> {
    return this.create();
  }

  delete(): Observable<void> {
    return throwError(() => mockError('Unknown', 'Requests are kept for the record.'));
  }

  private find(id: number): PasswordResetRequest {
    const row = this.rows.find((r) => r.id === id);
    if (!row) throw mockError('NotFound', 'This request no longer exists.');
    return row;
  }

  private pending(id: number): PasswordResetRequest {
    const row = this.find(id);
    if (row.status !== 'Pending') {
      throw mockError('Conflict', 'This request was already answered.');
    }
    return row;
  }

  private close(row: PasswordResetRequest, status: 'Completed' | 'Rejected', note: string) {
    row.status = status;
    row.note = note;
    row.canReset = false;
    row.resolvedAtUtc = new Date().toISOString();
    row.resolvedOn = localDateTime(row.resolvedAtUtc);
    row.resolvedByName = 'Demo administrator';
    return row;
  }
}
