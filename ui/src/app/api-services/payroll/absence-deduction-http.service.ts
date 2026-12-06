import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import { AbsenceDeductionPolicy } from '../../core/models/payroll.models';
import { AbsenceDeductionPolicyDataService } from '../../core/services/data/payroll-data.services';
import { VersionedHttp } from './fine-http.services';

type Raw = Partial<AbsenceDeductionPolicy> & { id: number; rowVersion?: string };

/**
 * Absence deduction rules (`/api/absence-policies`), like the attendance bonus rules: an unpaged
 * list, and every PUT and DELETE carries the `rowVersion` last seen. The server checks the rule.
 */
@Injectable({ providedIn: 'root' })
export class AbsenceDeductionPolicyHttpService
  extends VersionedHttp
  implements AbsenceDeductionPolicyDataService
{
  private readonly url = `${this.base}/absence-policies`;

  getAll(): Observable<AbsenceDeductionPolicy[]> {
    return this.run(
      this.http.get<Raw[]>(this.url).pipe(map((items) => items.map((i) => this.read(i)))),
    );
  }

  create(model: CreateModel<AbsenceDeductionPolicy>): Observable<AbsenceDeductionPolicy> {
    return this.run(this.http.post<Raw>(this.url, body(model)).pipe(map((i) => this.read(i))));
  }

  update(
    id: number,
    changes: UpdateModel<AbsenceDeductionPolicy>,
  ): Observable<AbsenceDeductionPolicy> {
    return this.run(
      this.http
        .put<Raw>(`${this.url}/${id}`, { ...body(changes), ...this.version(id) })
        .pipe(map((i) => this.read(i))),
    );
  }

  delete(id: number): Observable<void> {
    return this.run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }

  private read(raw: Raw): AbsenceDeductionPolicy {
    const policy = this.keep<AbsenceDeductionPolicy>(raw as AbsenceDeductionPolicy);
    return {
      ...policy,
      companyId: policy.companyId ?? null,
      isActive: policy.isActive === true,
      effectiveFrom: (policy.effectiveFrom ?? '').slice(0, 10),
      divisorMethod: policy.divisorMethod ?? 'FixedDays',
      divisorDays: policy.divisorDays ?? null,
    };
  }
}

function body(model: UpdateModel<AbsenceDeductionPolicy>) {
  return {
    companyId: model.companyId ?? null,
    isActive: model.isActive === true,
    effectiveFrom: model.effectiveFrom || null,
    divisorMethod: model.divisorMethod ?? null,
    divisorDays: model.divisorMethod === 'FixedDays' ? (model.divisorDays ?? null) : null,
  };
}
