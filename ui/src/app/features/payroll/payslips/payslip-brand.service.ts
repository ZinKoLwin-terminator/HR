import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import { OrganizationLookup } from '../../../core/models/organization.models';
import { OrganizationLookupDataService } from '../../../core/services/data/organization-data.services';

/**
 * The logo of each company, by company name, for the payslip header. Loaded once and shared by
 * every payslip on screen (a printed run repeats the sheet once per employee). Never fails: a
 * missing lookup just means no logo, and the sheet shows the company's initial instead.
 */
@Injectable({ providedIn: 'root' })
export class PayslipBrandService {
  private readonly lookup = inject(OrganizationLookupDataService, { optional: true });

  readonly logos$: Observable<ReadonlyMap<string, string>> = (
    (this.lookup?.getLookup() ?? of({ companies: [] })) as Observable<
      Pick<OrganizationLookup, 'companies'>
    >
  ).pipe(
    map((org) => {
      const logos = new Map<string, string>();
      for (const c of org.companies) if (c.logoUrl) logos.set(c.name, c.logoUrl);
      return logos as ReadonlyMap<string, string>;
    }),
    catchError(() => of(new Map<string, string>() as ReadonlyMap<string, string>)),
    shareReplay(1),
  );
}
