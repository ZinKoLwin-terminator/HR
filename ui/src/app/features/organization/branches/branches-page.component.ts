import { Component, inject } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { Branch, BranchType } from '../../../core/models/organization.models';
import { BranchDataService } from '../../../core/services/data/organization-data.services';
import { CrudPageConfig, FieldOption } from '../../../shared/components/crud/crud.models';
import { OrgLookups, STATUS_OPTIONS, nameMap, options, personField } from '../organization-lookups';
import { companyInitials } from '../companies/company-fields';
import { OrganizationPageBase } from '../organization-page.component';

const BRANCH_TYPES: BranchType[] = ['Head Office', 'Branch', 'Regional Office', 'Warehouse'];
const TYPE_OPTIONS: FieldOption[] = BRANCH_TYPES.map((t) => ({ value: t, label: t }));

@Component({
  selector: 'app-branches-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading" />
    }
  `,
})
export class BranchesPageComponent extends OrganizationPageBase<Branch> {
  private readonly service = inject(BranchDataService);

  protected buildConfig(l: OrgLookups): CrudPageConfig<Branch> {
    const companyName = nameMap(l.companies, (c) => c.name);
    const companyOptions = options(l.companies, (c) => c.name);
    const personName = nameMap(l.employees, (e) => e.displayName);
    // Without employees:View the role cannot name managers: no column, read-only field.
    const canPick = this.canSeeEmployees();
    return {
      title: 'Branches',
      excel: { moduleCode: 'branches' },
      description: 'Head offices, branches, regional offices and warehouses.',
      workspace: {
        plural: 'branches',
        hints: { total: 'Across all companies', active: 'Open now', inactive: 'Closed or on hold' },
      },
      entityLabel: 'Branch',
      service: this.service,
      searchLabel: 'Search by code, name or city',
      defaultSort: { active: 'name', direction: 'asc' },
      // Status is filtered by the workspace's All / Active / Inactive tabs.
      filters: [
        { key: 'companyId', label: 'Company', options: companyOptions },
        { key: 'type', label: 'Type', options: TYPE_OPTIONS },
      ],
      nameOf: (b) => b.name,
      detailsRoute: (b) => ['/organization/branches', b.id],
      editRoute: (b) => ['/organization/branches', b.id, 'edit'],
      createRoute: ['/organization/branches', 'new'],
      columns: [
        { key: 'code', header: 'Code', type: 'code', sortable: true, width: '110px', nowrap: true },
        {
          key: 'name',
          header: 'Branch',
          sortable: true,
          badge: (b) => companyInitials(b.name),
          subtitle: (b) => b.type,
        },
        {
          key: 'companyId',
          header: 'Company',
          sortable: true,
          hideBelow: 'md',
          value: (b) => companyName(b.companyId),
        },
        {
          key: 'city',
          header: 'Location',
          sortable: true,
          hideBelow: 'sm',
          subtitle: (b) => b.country,
        },
        ...(canPick
          ? [
              {
                key: 'managerEmployeeId',
                header: 'Manager',
                hideBelow: 'lg' as const,
                value: (b: Branch) => personName(b.managerEmployeeId),
              },
            ]
          : []),
        {
          key: 'openedDate',
          header: 'Opened',
          type: 'date',
          sortable: true,
          hideBelow: 'lg',
          nowrap: true,
        },
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ country: 'Myanmar', type: 'Branch', status: 'Active' }),
      fields: [
        {
          key: 'companyId',
          label: 'Company',
          type: 'select',
          required: true,
          options: () => companyOptions,
        },
        {
          key: 'code',
          label: 'Branch code',
          type: 'text',
          required: true,
          pattern: 'code',
          maxLength: 12,
          lockedOnEdit: true,
          hint: 'e.g. YGN-HQ',
        },
        { key: 'name', label: 'Branch name', type: 'text', required: true, maxLength: 100 },
        {
          key: 'type',
          label: 'Branch type',
          type: 'select',
          required: true,
          options: () => TYPE_OPTIONS,
        },
        { key: 'email', label: 'Email', type: 'email', maxLength: 120 },
        { key: 'phone', label: 'Phone', type: 'tel' },
        { key: 'address', label: 'Address', type: 'text', maxLength: 200, fullWidth: true },
        { key: 'city', label: 'City', type: 'text', required: true, maxLength: 60 },
        { key: 'country', label: 'Country', type: 'text', required: true, maxLength: 60 },
        {
          key: 'managerEmployeeId',
          label: 'Branch manager',
          type: 'select',
          nullable: true,
          ...personField('managerEmployeeId', l.employees, canPick),
        },
        {
          key: 'openedDate',
          label: 'Opened date',
          type: 'date',
          required: true,
          notInFuture: true,
        },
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
