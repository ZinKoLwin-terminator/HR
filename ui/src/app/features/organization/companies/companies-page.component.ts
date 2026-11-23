import { Component, inject } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { Company } from '../../../core/models/organization.models';
import { CompanyDataService } from '../../../core/services/data/organization-data.services';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { OrganizationPageBase } from '../organization-page.component';
import { COMPANY_FIELDS, companyInitials } from './company-fields';

@Component({
  selector: 'app-companies-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading" />
    }
  `,
})
export class CompaniesPageComponent extends OrganizationPageBase<Company> {
  private readonly service = inject(CompanyDataService);

  protected buildConfig(): CrudPageConfig<Company> {
    return {
      title: 'Companies',
      excel: { moduleCode: 'companies' },
      description: 'Legal entities that make up APEX Group.',
      workspace: {
        plural: 'companies',
        hints: { total: 'In the group', active: 'Operating now', inactive: 'Dormant or closed' },
      },
      entityLabel: 'Company',
      service: this.service,
      searchLabel: 'Search by code, name or city',
      defaultSort: { active: 'name', direction: 'asc' },
      // No filter popup: the All / Active / Inactive tabs of the workspace filter by status.
      nameOf: (c) => c.name,
      columns: [
        { key: 'code', header: 'Code', type: 'code', sortable: true, width: '110px', nowrap: true },
        {
          key: 'name',
          header: 'Company',
          sortable: true,
          badge: (c) => companyInitials(c.name),
          subtitle: (c) => c.legalName,
        },
        { key: 'industry', header: 'Industry', sortable: true, hideBelow: 'md' },
        {
          key: 'city',
          header: 'Location',
          sortable: true,
          hideBelow: 'sm',
          subtitle: (c) => c.country,
        },
        {
          key: 'foundedDate',
          header: 'Founded',
          type: 'date',
          sortable: true,
          hideBelow: 'lg',
          nowrap: true,
        },
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ country: 'Myanmar', status: 'Active' }),
      fields: COMPANY_FIELDS,
      detailsRoute: (c) => ['/organization/companies', c.id],
      editRoute: (c) => ['/organization/companies', c.id, 'edit'],
      createRoute: ['/organization/companies', 'new'],
    };
  }
}
