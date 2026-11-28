import { ProviderToken, inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { Entity } from '../../core/models/common.models';
import { CrudDataService } from '../../core/services/data/crud-data.service';

/**
 * Resolves the name of the record at `:id`, for the breadcrumb and the browser title of a record
 * page. Never fails: an unknown or unreadable record falls back to `fallback` and the page shows
 * its own error.
 */
export function recordNameResolver<T extends Entity>(
  service: ProviderToken<CrudDataService<T>>,
  nameOf: (record: T) => string,
  fallback: string,
): ResolveFn<string> {
  return (route) =>
    inject(service)
      .getById(Number(route.paramMap.get('id')))
      .pipe(
        map(nameOf),
        catchError(() => of(fallback)),
      );
}
