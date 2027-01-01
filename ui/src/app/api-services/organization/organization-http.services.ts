import { Injectable } from '@angular/core';
import { Observable, catchError, switchMap, tap } from 'rxjs';
import { CreateModel, UpdateModel } from '../../core/models/common.models';
import {
  Branch,
  Company,
  Department,
  JobGrade,
  Position,
  Section,
} from '../../core/models/organization.models';
import {
  BranchDataService,
  CompanyDataService,
  DepartmentDataService,
  JobGradeDataService,
  PositionDataService,
  SectionDataService,
} from '../../core/services/data/organization-data.services';
import { HttpCrudService } from '../http-crud.service';

// HTTP implementations of the Organization contracts. Filter keys match the API's query filters.

@Injectable({ providedIn: 'root' })
export class CompanyHttpService extends HttpCrudService<Company> implements CompanyDataService {
  protected readonly resource = 'companies';
  protected readonly filterKeys = ['status'] as const;

  /**
   * POST /{id}/logo as multipart (`rowVersion`, `file`) with the company's newest rowVersion. The
   * answer is the whole company with its new `logoUrl` and rowVersion.
   */
  uploadLogo(id: number, file: File): Observable<Company> {
    return this.versionFor(id).pipe(
      switchMap((rowVersion) => {
        const body = new FormData();
        body.append('rowVersion', rowVersion);
        body.append('file', file, file.name);
        // No Content-Type header: the browser sets it with the multipart boundary.
        return this.http.post<Company>(`${this.url}/${id}/logo`, body);
      }),
      tap((company) => this.remember(company)),
      catchError((e) => this.fail(e)),
    );
  }

  removeLogo(id: number): Observable<Company> {
    return this.versionFor(id).pipe(
      switchMap((rowVersion) =>
        this.http.delete<Company>(`${this.url}/${id}/logo`, { body: { rowVersion } }),
      ),
      tap((company) => this.remember(company)),
      catchError((e) => this.fail(e)),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class BranchHttpService extends HttpCrudService<Branch> implements BranchDataService {
  protected readonly resource = 'branches';
  protected readonly filterKeys = ['companyId', 'type', 'status'] as const;

  override create(model: CreateModel<Branch>): Observable<Branch> {
    return super.create(withOptionalOpenedDate(model));
  }

  override update(id: number, changes: UpdateModel<Branch>): Observable<Branch> {
    return super.update(id, withOptionalOpenedDate(changes));
  }
}

/** The opened date is optional: a blank one is sent as null (the API cannot read an empty date). */
function withOptionalOpenedDate<T extends Partial<Branch>>(model: T): T {
  return 'openedDate' in model ? { ...model, openedDate: model.openedDate || null } : model;
}

@Injectable({ providedIn: 'root' })
export class DepartmentHttpService
  extends HttpCrudService<Department>
  implements DepartmentDataService
{
  protected readonly resource = 'departments';
  protected readonly filterKeys = ['companyId', 'branchId', 'status'] as const;
}

@Injectable({ providedIn: 'root' })
export class SectionHttpService extends HttpCrudService<Section> implements SectionDataService {
  protected readonly resource = 'sections';
  protected readonly filterKeys = ['departmentId', 'status'] as const;
}

@Injectable({ providedIn: 'root' })
export class JobGradeHttpService extends HttpCrudService<JobGrade> implements JobGradeDataService {
  protected readonly resource = 'job-grades';
  protected readonly filterKeys = ['status'] as const;
}

@Injectable({ providedIn: 'root' })
export class PositionHttpService extends HttpCrudService<Position> implements PositionDataService {
  protected readonly resource = 'positions';
  protected readonly filterKeys = ['departmentId', 'jobGradeId', 'status'] as const;
}
