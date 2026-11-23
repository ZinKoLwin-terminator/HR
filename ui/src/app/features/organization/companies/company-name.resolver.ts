import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { CompanyDataService } from '../../../core/services/data/organization-data.services';

/**
 * The company's name for the breadcrumb and the browser title of `companies/:id`. Never fails: an
 * unknown or unreadable company falls back to "Company" and the page shows its own error.
 */
export const companyNameResolver: ResolveFn<string> = (route) =>
  inject(CompanyDataService)
    .getById(Number(route.paramMap.get('id')))
    .pipe(
      map((company) => company.name),
      catchError(() => of('Company')),
    );
