import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import { AttendanceBonusPolicy } from '../../core/models/payroll.models';
import { AttendanceBonusPolicyDataService } from '../../core/services/data/payroll-data.services';
import { VersionedHttp } from './fine-http.services';

type Raw = Partial<AttendanceBonusPolicy> & { id: number; rowVersion?: string };

/**
 * Attendance bonus rules (`/api/bonus-policies`), like the fine policies: an unpaged list, and every
 * PUT and DELETE carries the `rowVersion` last seen. The server checks the rule and the component.
 */
@Injectable({ providedIn: 'root' })
export class AttendanceBonusPolicyHttpService
  extends VersionedHttp
  implements AttendanceBonusPolicyDataService
{
  private readonly url = `${this.base}/bonus-policies`;

  getAll(): Observable<AttendanceBonusPolicy[]> {
    return this.run(
      this.http.get<Raw[]>(this.url).pipe(map((items) => items.map((i) => this.read(i)))),
    );
  }

  create(model: CreateModel<AttendanceBonusPolicy>): Observable<AttendanceBonusPolicy> {
    return this.run(this.http.post<Raw>(this.url, body(model)).pipe(map((i) => this.read(i))));
  }

  update(
    id: number,
    changes: UpdateModel<AttendanceBonusPolicy>,
  ): Observable<AttendanceBonusPolicy> {
    return this.run(
      this.http
        .put<Raw>(`${this.url}/${id}`, { ...body(changes), ...this.version(id) })
        .pipe(map((i) => this.read(i))),
    );
  }

  delete(id: number): Observable<void> {
    return this.run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }

  private read(raw: Raw): AttendanceBonusPolicy {
    const policy = this.keep<AttendanceBonusPolicy>(raw as AttendanceBonusPolicy);
    return {
      ...policy,
      companyId: policy.companyId ?? null,
      isActive: policy.isActive === true,
      effectiveFrom: (policy.effectiveFrom ?? '').slice(0, 10),
      tiers: policy.tiers ?? [],
      excludedJobGradeIds: policy.excludedJobGradeIds ?? [],
    };
  }
}

function body(model: UpdateModel<AttendanceBonusPolicy>) {
  return {
    companyId: model.companyId ?? null,
    isActive: model.isActive === true,
    effectiveFrom: model.effectiveFrom || null,
    salaryComponentId: model.salaryComponentId ?? null,
    tiers: (model.tiers ?? []).map((t) => ({ fromDays: t.fromDays, amount: t.amount })),
    excludedJobGradeIds: model.excludedJobGradeIds ?? [],
  };
}
