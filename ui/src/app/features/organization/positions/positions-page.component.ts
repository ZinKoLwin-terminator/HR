import { Component, inject } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { Position } from '../../../core/models/organization.models';
import { PositionDataService } from '../../../core/services/data/organization-data.services';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { companyInitials } from '../companies/company-fields';
import { OrgLookups, STATUS_OPTIONS, nameMap, options } from '../organization-lookups';
import { OrganizationPageBase } from '../organization-page.component';
import { positionFields } from './position-fields';

@Component({
  selector: 'app-positions-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading" />
    }
  `,
})
export class PositionsPageComponent extends OrganizationPageBase<Position> {
  private readonly service = inject(PositionDataService);

  protected buildConfig(l: OrgLookups): CrudPageConfig<Position> {
    const departmentName = nameMap(l.departments, (d) => d.name);
    const gradeName = nameMap(l.grades, (g) => `${g.code} · ${g.name}`);
    const departmentOptions = options(l.departments, (d) => d.name);
    const gradeOptions = options(l.grades, (g) => `${g.code} · ${g.name}`);

    // Head counts need every employee (employees:View); without it the Filled column is hidden.
    const canCount = this.canSeeEmployees();
    const filled = new Map<number, number>();
    for (const e of l.employeeRecords) {
      if (e.employmentStatus !== 'Resigned' && e.employmentStatus !== 'Terminated') {
        filled.set(e.positionId, (filled.get(e.positionId) ?? 0) + 1);
      }
    }

    return {
      title: 'Positions',
      excel: { moduleCode: 'positions' },
      description: 'Approved positions, grades and headcount.',
      workspace: {
        plural: 'positions',
        hints: { total: 'Across all departments', active: 'Open for hiring', inactive: 'Retired' },
      },
      entityLabel: 'Position',
      service: this.service,
      searchLabel: 'Search by code or title',
      defaultSort: { active: 'title', direction: 'asc' },
      // Status is filtered by the workspace's All / Active / Inactive tabs.
      filters: [
        { key: 'departmentId', label: 'Department', options: departmentOptions },
        { key: 'jobGradeId', label: 'Job grade', options: gradeOptions },
      ],
      nameOf: (p) => p.title,
      detailsRoute: (p) => ['/organization/positions', p.id],
      editRoute: (p) => ['/organization/positions', p.id, 'edit'],
      createRoute: ['/organization/positions', 'new'],
      columns: [
        { key: 'code', header: 'Code', type: 'code', sortable: true, width: '110px', nowrap: true },
        {
          key: 'title',
          header: 'Position',
          sortable: true,
          badge: (p) => companyInitials(p.title),
          subtitle: (p) => departmentName(p.departmentId),
        },
        {
          key: 'jobGradeId',
          header: 'Grade',
          hideBelow: 'md',
          value: (p) => gradeName(p.jobGradeId),
        },
        {
          key: 'headcount',
          header: 'Approved',
          type: 'number',
          sortable: true,
          align: 'end',
          hideBelow: 'md',
        },
        ...(canCount
          ? [
              {
                key: 'filled',
                header: 'Filled',
                type: 'number' as const,
                align: 'end' as const,
                hideBelow: 'md' as const,
                value: (p: Position) => filled.get(p.id) ?? 0,
              },
            ]
          : []),
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ headcount: 1, status: 'Active' }),
      fields: [
        ...positionFields(l),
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
