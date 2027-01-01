import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import { SandwichLeaveRule } from '../../core/models/leave.models';
import { SandwichLeaveRuleDataService } from '../../core/services/data/leave-data.services';
import { VersionedHttp } from '../payroll/fine-http.services';

type Raw = SandwichLeaveRule & { rowVersion?: string };

/**
 * Sandwich leave rules (`/api/sandwich-leave-rules`): an unpaged list, and every PUT and DELETE
 * carries the `rowVersion` last seen. The server checks the rule.
 */
@Injectable({ providedIn: 'root' })
export class SandwichLeaveRuleHttpService
  extends VersionedHttp
  implements SandwichLeaveRuleDataService
{
  private readonly url = `${this.base}/sandwich-leave-rules`;

  getAll(): Observable<SandwichLeaveRule[]> {
    return this.run(
      this.http.get<Raw[]>(this.url).pipe(map((items) => items.map((i) => this.read(i)))),
    );
  }

  create(model: CreateModel<SandwichLeaveRule>): Observable<SandwichLeaveRule> {
    return this.run(this.http.post<Raw>(this.url, body(model)).pipe(map((i) => this.read(i))));
  }

  update(id: number, changes: UpdateModel<SandwichLeaveRule>): Observable<SandwichLeaveRule> {
    return this.run(
      this.http
        .put<Raw>(`${this.url}/${id}`, { ...body(changes), ...this.version(id) })
        .pipe(map((i) => this.read(i))),
    );
  }

  delete(id: number): Observable<void> {
    return this.run(this.http.delete<void>(`${this.url}/${id}`, { body: this.version(id) }));
  }

  private read(raw: Raw): SandwichLeaveRule {
    const rule = this.keep<SandwichLeaveRule>(raw);
    return {
      ...rule,
      companyId: rule.companyId ?? null,
      exemptFromDays: rule.exemptFromDays ?? null,
      effectiveFrom: rule.effectiveFrom.slice(0, 10),
    };
  }
}

function body(model: UpdateModel<SandwichLeaveRule>) {
  return {
    companyId: model.companyId ?? null,
    holidayEnabled: model.holidayEnabled === true,
    weekendEnabled: model.weekendEnabled === true,
    exemptFromDays: model.exemptFromDays ?? null,
    effectiveFrom: model.effectiveFrom || null,
  };
}
