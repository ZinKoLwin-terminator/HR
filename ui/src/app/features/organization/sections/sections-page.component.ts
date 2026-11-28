import { Component, inject } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { Section } from '../../../core/models/organization.models';
import { SectionDataService } from '../../../core/services/data/organization-data.services';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { companyInitials } from '../companies/company-fields';
import { OrgLookups, STATUS_OPTIONS, nameMap, options } from '../organization-lookups';
import { OrganizationPageBase } from '../organization-page.component';
import { sectionFields } from './section-fields';

@Component({
  selector: 'app-sections-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading" />
    }
  `,
})
export class SectionsPageComponent extends OrganizationPageBase<Section> {
  private readonly service = inject(SectionDataService);

  protected buildConfig(l: OrgLookups): CrudPageConfig<Section> {
    const departmentName = nameMap(l.departments, (d) => d.name);
    const personName = nameMap(l.employees, (e) => e.displayName);
    // Without employees:View the role cannot name supervisors: no column, read-only field.
    const canPick = this.canSeeEmployees();
    const departmentOptions = options(l.departments, (d) => d.name);
    return {
      title: 'Sections',
      excel: { moduleCode: 'sections' },
      description: 'Teams and units within departments.',
      workspace: {
        plural: 'sections',
        hints: { total: 'Across all departments', active: 'In use', inactive: 'Closed or merged' },
      },
      entityLabel: 'Section',
      service: this.service,
      searchLabel: 'Search by code or name',
      defaultSort: { active: 'name', direction: 'asc' },
      // Status is filtered by the workspace's All / Active / Inactive tabs.
      filters: [{ key: 'departmentId', label: 'Department', options: departmentOptions }],
      nameOf: (s) => s.name,
      detailsRoute: (s) => ['/organization/sections', s.id],
      editRoute: (s) => ['/organization/sections', s.id, 'edit'],
      createRoute: ['/organization/sections', 'new'],
      columns: [
        { key: 'code', header: 'Code', type: 'code', sortable: true, width: '110px', nowrap: true },
        {
          key: 'name',
          header: 'Section',
          sortable: true,
          badge: (s) => companyInitials(s.name),
          subtitle: (s) => departmentName(s.departmentId),
        },
        ...(canPick
          ? [
              {
                key: 'supervisorEmployeeId',
                header: 'Supervisor',
                hideBelow: 'md' as const,
                value: (s: Section) => personName(s.supervisorEmployeeId),
              },
            ]
          : []),
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ status: 'Active' }),
      fields: [
        ...sectionFields(l, canPick),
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
