import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import { ProrationPolicy } from '../../core/models/payroll.models';
import { ProrationPolicyDataService } from '../../core/services/data/payroll-data.services';
import { prorationUsesDays } from '../../core/utilities/proration';
import { VersionedHttp } from './fine-http.services';

type Raw = Partial<ProrationPolicy> & { id: number; rowVersion?: string };

/**
 * Salary proration rules (`/api/proration-policies`), like the absence deduction rules: an unpaged
 * list, and every PUT and DELETE carries the `rowVersion` last seen. The server checks the rule.
 */
@Injectable({ providedIn: 'root' })
export class ProrationPolicyHttpService
  extends VersionedHttp
  implements ProrationPolicyDataService
{
  private readonly url = `${this.base}/proration-policies`;

  getAll(): Observable<ProrationPolicy[]> {
    return this.run(
      this.http.get<Raw[]>(this.url).pipe(map((items) => items.map((i) => this.read(i)))),
    );
  }

  create(model: CreateModel<ProrationPolicy>): Observable<ProrationPolicy> {
    return this.run(this.http.post<Raw>(this.url, body(model)).pipe(map((i) => this.read(i))));
  }

  update(id: number, changes: UpdateModel<ProrationPolicy>): Observable<ProrationPolicy> {
    return this.run(
      this.http
        .put<Raw>(`${this.url}/${id}`, { ...body(changes), ...this.version(id) })
        .pipe(map((i) => this.read(i))),
    );
  }

  delete(id: number): Observable<void> {
    return this.run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }

  private read(raw: Raw): ProrationPolicy {
    const policy = this.keep<ProrationPolicy>(raw as ProrationPolicy);
    return {
      ...policy,
      companyId: policy.companyId ?? null,
      isActive: policy.isActive === true,
      effectiveFrom: (policy.effectiveFrom ?? '').slice(0, 10),
      method: policy.method ?? 'CalendarDays',
      fixedDays: policy.fixedDays ?? null,
    };
  }
}

function body(model: UpdateModel<ProrationPolicy>) {
  return {
    companyId: model.companyId ?? null,
    isActive: model.isActive === true,
    effectiveFrom: model.effectiveFrom || null,
    method: model.method ?? null,
    fixedDays: prorationUsesDays(model.method) ? (model.fixedDays ?? null) : null,
  };
}
