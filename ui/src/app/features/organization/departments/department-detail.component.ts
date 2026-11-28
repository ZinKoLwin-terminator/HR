import { Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { Department, Section } from '../../../core/models/organization.models';
import {
  DepartmentDataService,
  SectionDataService,
} from '../../../core/services/data/organization-data.services';
import { readAllPages } from '../../../shared/utilities/paged-query';
import { OrgLookups, nameMap, personLabel } from '../organization-lookups';
import { RECORD_DETAIL_IMPORTS, RecordDetailPageBase } from '../record-detail-page.base';
import { RecordDetailView, RelatedLoader } from '../record-pages.models';

/** One department: its details and the sections under it. */
@Component({
  selector: 'app-department-detail',
  imports: RECORD_DETAIL_IMPORTS,
  templateUrl: '../record-detail-page.html',
  styleUrl: '../record-detail.scss',
})
export class DepartmentDetailComponent extends RecordDetailPageBase<Department, Section> {
  protected readonly service = inject(DepartmentDataService);
  private readonly sections = inject(SectionDataService);
  protected readonly meta = {
    label: 'Department',
    listRoute: '/organization/departments',
    icon: 'account_tree',
  };

  protected override readonly loadRelated: RelatedLoader<Section> = (id) =>
    readAllPages(
      (r) => this.sections.query(r),
      { filters: { departmentId: id }, sort: { active: 'name', direction: 'asc' } },
      500,
    ).pipe(map((r) => r.items));

  protected view(d: Department, l: OrgLookups): RecordDetailView<Section> {
    const company = l.companies.find((c) => c.id === d.companyId);
    const branch = l.branches.find((b) => b.id === d.branchId);
    const person = nameMap(l.employees, (e) => e.displayName);
    const canName = this.canSeeEmployees();
    const head = personLabel(l.employees, d.headEmployeeId);
    const missing = [
      ...(d.headEmployeeId === null ? ['department head'] : []),
      ...(d.costCenter?.trim() ? [] : ['cost center']),
      ...(d.description?.trim() ? [] : ['description']),
    ];
    return {
      name: d.name,
      code: d.code,
      tagline: branch?.name ?? null,
      cards: [
        {
          title: 'Department information',
          facts: [
            {
              label: 'Company',
              value: company?.name ?? '—',
              link: company ? ['/organization/companies', company.id] : undefined,
            },
            {
              label: 'Branch',
              value: branch?.name ?? '—',
              link: branch ? ['/organization/branches', branch.id] : undefined,
            },
            { label: 'Department head', value: head },
            { label: 'Cost center', value: d.costCenter?.trim() || null },
          ],
        },
        {
          title: 'About',
          facts: [{ label: 'Description', value: d.description?.trim() || null, span: true }],
        },
      ],
      glance: [
        { label: 'Department code', value: d.code },
        { label: 'Branch', value: branch?.code ?? '—' },
        { label: 'Company', value: company?.code ?? '—' },
        { label: 'Cost center', value: d.costCenter?.trim() || '—' },
      ],
      statusText: {
        active: 'Employees can be placed in this department.',
        inactive: "Inactive departments can't be picked for new employees.",
      },
      missing,
      related: {
        title: 'Sections',
        singular: 'section',
        icon: 'workspaces',
        columns: [
          { key: 'code', header: 'Code', type: 'code', width: '110px', nowrap: true },
          { key: 'name', header: 'Section', subtitle: (s) => s.description || null },
          ...(canName
            ? [
                {
                  key: 'supervisorEmployeeId',
                  header: 'Supervisor',
                  hideBelow: 'md' as const,
                  value: (s: Section) =>
                    s.supervisorEmployeeId === null
                      ? 'Not assigned'
                      : person(s.supervisorEmployeeId),
                },
              ]
            : []),
          { key: 'status', header: 'Status', type: 'status' },
        ],
        searchText: (s) => [s.code, s.name, s.description],
        rowLabel: (s) => s.name,
        rowLink: (s) => ['/organization/sections', s.id],
        manage: { label: 'Manage sections', route: ['/organization/sections'] },
      },
    };
  }
}
