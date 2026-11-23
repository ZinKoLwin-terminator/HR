import { Component, inject } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { Department } from '../../../core/models/organization.models';
import { DepartmentDataService } from '../../../core/services/data/organization-data.services';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { companyInitials } from '../companies/company-fields';
import { OrgLookups, STATUS_OPTIONS, nameMap, options } from '../organization-lookups';
import { OrganizationPageBase } from '../organization-page.component';
import { departmentFields } from './department-fields';

@Component({
  selector: 'app-departments-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading" />
    }
  `,
})
export class DepartmentsPageComponent extends OrganizationPageBase<Department> {
  private readonly service = inject(DepartmentDataService);

  protected buildConfig(l: OrgLookups): CrudPageConfig<Department> {
    const companyName = nameMap(l.companies, (c) => c.name);
    const branchName = nameMap(l.branches, (b) => b.name);
    const personName = nameMap(l.employees, (e) => e.displayName);
    const companyOptions = options(l.companies, (c) => c.name);
    // Without employees:View the role cannot name heads: no column, read-only field.
    const canPick = this.canSeeEmployees();
    return {
      title: 'Departments',
      excel: { moduleCode: 'departments' },
      description: 'Functional departments within each branch.',
      workspace: {
        plural: 'departments',
        hints: { total: 'Across all branches', active: 'In use', inactive: 'Closed or merged' },
      },
      entityLabel: 'Department',
      service: this.service,
      searchLabel: 'Search by code, name or cost center',
      defaultSort: { active: 'name', direction: 'asc' },
      // Status is filtered by the workspace's All / Active / Inactive tabs.
      filters: [
        { key: 'companyId', label: 'Company', options: companyOptions },
        { key: 'branchId', label: 'Branch', options: options(l.branches, (b) => b.name) },
      ],
      nameOf: (d) => d.name,
      detailsRoute: (d) => ['/organization/departments', d.id],
      editRoute: (d) => ['/organization/departments', d.id, 'edit'],
      createRoute: ['/organization/departments', 'new'],
      columns: [
        { key: 'code', header: 'Code', type: 'code', sortable: true, width: '100px', nowrap: true },
        {
          key: 'name',
          header: 'Department',
          sortable: true,
          badge: (d) => companyInitials(d.name),
          subtitle: (d) => branchName(d.branchId),
        },
        {
          key: 'companyId',
          header: 'Company',
          hideBelow: 'lg',
          value: (d) => companyName(d.companyId),
        },
        ...(canPick
          ? [
              {
                key: 'headEmployeeId',
                header: 'Head',
                hideBelow: 'md' as const,
                value: (d: Department) => personName(d.headEmployeeId),
              },
            ]
          : []),
        { key: 'costCenter', header: 'Cost center', sortable: true, hideBelow: 'lg', nowrap: true },
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ status: 'Active' }),
      fields: [
        ...departmentFields(l, canPick),
        {
          key: 'status',
          label: 'Status',
          type: 'select',
          required: true,
          options: () => STATUS_OPTIONS,
        },
      ],
    };
  }
}
