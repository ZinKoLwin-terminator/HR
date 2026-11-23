import { Component, inject } from '@angular/core';
import { map, switchMap } from 'rxjs';
import { Position, Section } from '../../../core/models/organization.models';
import {
  PositionDataService,
  SectionDataService,
} from '../../../core/services/data/organization-data.services';
import { readAllPages } from '../../../shared/utilities/paged-query';
import { OrgLookups, nameMap, personLabel } from '../organization-lookups';
import { RECORD_DETAIL_IMPORTS, RecordDetailPageBase } from '../record-detail-page.base';
import { RecordDetailView, RelatedLoader } from '../record-pages.models';

/** One section: its details and the positions in it. */
@Component({
  selector: 'app-section-detail',
  imports: RECORD_DETAIL_IMPORTS,
  templateUrl: '../record-detail-page.html',
  styleUrl: '../record-detail.scss',
})
export class SectionDetailComponent extends RecordDetailPageBase<Section, Position> {
  protected readonly service = inject(SectionDataService);
  private readonly positions = inject(PositionDataService);
  protected readonly meta = {
    label: 'Section',
    listRoute: '/organization/sections',
    icon: 'workspaces',
  };

  /**
   * Positions are listed by department (the only position filter the API offers), then narrowed
   * to this section.
   */
  protected override readonly loadRelated: RelatedLoader<Position> = (id) =>
    this.service.getById(id).pipe(
      switchMap((section) =>
        readAllPages(
          (r) => this.positions.query(r),
          {
            filters: { departmentId: section.departmentId },
            sort: { active: 'title', direction: 'asc' },
          },
          1000,
        ),
      ),
      map((r) => r.items.filter((p) => p.sectionId === id)),
    );

  protected view(s: Section, l: OrgLookups): RecordDetailView<Position> {
    const department = l.departments.find((d) => d.id === s.departmentId);
    const branch = department && l.branches.find((b) => b.id === department.branchId);
    const grade = nameMap(l.grades, (g) => `${g.code} · ${g.name}`);
    const missing = [
      ...(s.supervisorEmployeeId === null ? ['supervisor'] : []),
      ...(s.description?.trim() ? [] : ['description']),
    ];
    return {
      name: s.name,
      code: s.code,
      tagline: department?.name ?? null,
      cards: [
        {
          title: 'Section information',
          facts: [
            {
              label: 'Department',
              value: department?.name ?? '—',
              link: department ? ['/organization/departments', department.id] : undefined,
            },
            {
              label: 'Branch',
              value: branch?.name ?? '—',
              link: branch ? ['/organization/branches', branch.id] : undefined,
            },
            { label: 'Supervisor', value: personLabel(l.employees, s.supervisorEmployeeId) },
          ],
        },
        {
          title: 'About',
          facts: [{ label: 'Description', value: s.description?.trim() || null, span: true }],
        },
      ],
      glance: [
        { label: 'Section code', value: s.code },
        { label: 'Department', value: department?.code ?? '—' },
        { label: 'Branch', value: branch?.code ?? '—' },
      ],
      statusText: {
        active: 'Positions and employees can be placed in this section.',
        inactive: "Inactive sections can't be picked for new positions.",
      },
      missing,
      related: {
        title: 'Positions',
        singular: 'position',
        icon: 'work',
        columns: [
          { key: 'code', header: 'Code', type: 'code', width: '110px', nowrap: true },
          { key: 'title', header: 'Position', subtitle: (p) => grade(p.jobGradeId) },
          {
            key: 'headcount',
            header: 'Approved',
            type: 'number',
            align: 'end',
            hideBelow: 'sm',
          },
          { key: 'status', header: 'Status', type: 'status' },
        ],
        searchText: (p) => [p.code, p.title],
        rowLabel: (p) => p.title,
        rowLink: (p) => ['/organization/positions', p.id],
        manage: { label: 'Manage positions', route: ['/organization/positions'] },
      },
    };
  }
}
