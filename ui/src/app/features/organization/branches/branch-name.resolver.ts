import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { BranchDataService } from '../../../core/services/data/organization-data.services';

/**
 * The branch's name for the breadcrumb and the browser title of `branches/:id`. Never fails: an
 * unknown or unreadable branch falls back to "Branch" and the page shows its own error.
 */
export const branchNameResolver: ResolveFn<string> = (route) =>
  inject(BranchDataService)
    .getById(Number(route.paramMap.get('id')))
    .pipe(
      map((branch) => branch.name),
      catchError(() => of('Branch')),
    );
