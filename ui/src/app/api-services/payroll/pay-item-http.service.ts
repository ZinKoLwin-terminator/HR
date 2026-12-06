import { HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, catchError, map, switchMap } from 'rxjs';
import {
  AttendanceBonusGeneration,
  AttendanceBonusRow,
  PayItem,
  PayItemInput,
  PayItemSummary,
} from '../../core/models/payroll.models';
import { PayItemDataService } from '../../core/services/data/payroll-data.services';
import {
  ApiShape,
  RecruitmentHttpBase,
  Versioned,
  textOrNull,
} from '../recruitment/recruitment-http.base';

/**
 * HTTP implementation of the monthly pay item contract (`/api/pay-items`). Pay is personal data, so
 * there is no "get all": `/query` is paged (filters `year`, `month`, `employeeId`, `componentId`,
 * `departmentId`). Create and PUT send `employeeId, year, month, componentId, amount, note` (blank
 * note as null); PUT and DELETE add the `rowVersion` last seen. `/summary?year&month` gives the
 * totals per component and whether the month is locked. `POST /generate-attendance-bonus` with
 * `{ year, month, save }` previews or saves the attendance bonus. The server decides the rules (lock,
 * own items, duplicates) and answers with the message the user sees.
 */
@Injectable({ providedIn: 'root' })
export class PayItemHttpService extends RecruitmentHttpBase<PayItem> implements PayItemDataService {
  protected readonly resource = 'pay-items';
  protected readonly filterKeys = ['year', 'month', 'employeeId', 'componentId', 'departmentId'];
  protected readonly sortKeys = ['id', 'employeeId', 'componentId', 'amount'];

  protected normalise(raw: ApiShape<PayItem>): Versioned<PayItem> {
    return {
      ...raw,
      note: raw.note ?? '',
      componentType: raw.componentType ?? 'Earning',
      locked: raw.locked === true,
      source: raw.source ?? 'Manual',
      countedDays: raw.countedDays ?? null,
    } as Versioned<PayItem>;
  }

  generateAttendanceBonus(
    year: number,
    month: number,
    save: boolean,
  ): Observable<AttendanceBonusGeneration> {
    return this.http
      .post<ApiShape<AttendanceBonusGeneration>>(`${this.url}/generate-attendance-bonus`, {
        year,
        month,
        save,
      })
      .pipe(
        map((raw): AttendanceBonusGeneration => ({
          saved: raw.saved === true,
          provisional: raw.provisional === true,
          rows: (raw.rows ?? []).map(bonusRow),
          notes: raw.notes ?? [],
        })),
        catchError((e) => this.fail(e)),
      );
  }

  create(input: PayItemInput): Observable<PayItem> {
    return this.post('', body(input)).pipe(catchError((e) => this.fail(e)));
  }

  update(id: number, input: PayItemInput): Observable<PayItem> {
    return this.versionFor(id).pipe(
      switchMap((rowVersion) => this.put(id, body(input), rowVersion)),
      catchError((e) => this.fail(e)),
    );
  }

  summary(year: number, month: number): Observable<PayItemSummary> {
    const params = new HttpParams().set('year', year).set('month', month);
    return this.http.get<ApiShape<PayItemSummary>>(`${this.url}/summary`, { params }).pipe(
      map((raw): PayItemSummary => ({
        year: raw.year ?? year,
        month: raw.month ?? month,
        runStatus: raw.runStatus ?? null,
        locked: raw.locked === true,
        components: raw.components ?? [],
      })),
      catchError((e) => this.fail(e)),
    );
  }
}

function body(input: PayItemInput): Record<string, unknown> {
  return {
    employeeId: Number(input.employeeId),
    year: Number(input.year),
    month: Number(input.month),
    componentId: Number(input.componentId),
    amount: Number(input.amount),
    note: textOrNull(input.note),
  };
}

function bonusRow(raw: ApiShape<AttendanceBonusRow>): AttendanceBonusRow {
  return {
    employeeId: raw.employeeId ?? 0,
    code: raw.code ?? '',
    name: raw.name ?? '',
    leave: raw.leave ?? 0,
    absent: raw.absent ?? 0,
    notEmployed: raw.notEmployed ?? 0,
    count: raw.count ?? 0,
    amount: raw.amount ?? 0,
    action: raw.action ?? 'Unchanged',
    disputed: raw.disputed === true,
  };
}
