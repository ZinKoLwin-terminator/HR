import { Component, inject } from '@angular/core';
import { Position } from '../../../core/models/organization.models';
import { PositionDataService } from '../../../core/services/data/organization-data.services';
import { OrgLookups } from '../organization-lookups';
import { RECORD_DETAIL_IMPORTS, RecordDetailPageBase } from '../record-detail-page.base';
import { RecordDetailView, StatusRecord } from '../record-pages.models';

/** One position: department, section, grade, headcount and reporting line. */
@Component({
  selector: 'app-position-detail',
  imports: RECORD_DETAIL_IMPORTS,
  templateUrl: '../record-detail-page.html',
  styleUrl: '../record-detail.scss',
})
export class PositionDetailComponent extends RecordDetailPageBase<Position, StatusRecord> {
  protected readonly service = inject(PositionDataService);
  protected readonly meta = {
    label: 'Position',
    listRoute: '/organization/positions',
    icon: 'work',
  };

  protected view(p: Position, l: OrgLookups): RecordDetailView<StatusRecord> {
    const department = l.departments.find((d) => d.id === p.departmentId);
    const section = l.sections.find((s) => s.id === p.sectionId);
    const grade = l.grades.find((g) => g.id === p.jobGradeId);
    const reportsTo = l.positions.find((x) => x.id === p.reportsToPositionId);
    // Head counts need every employee (employees:View); without it Filled is not shown.
    const canCount = this.canSeeEmployees();
    const filled = l.employeeRecords.filter(
      (e) =>
        e.positionId === p.id &&
        e.employmentStatus !== 'Resigned' &&
        e.employmentStatus !== 'Terminated',
    ).length;
    const missing = [
      ...(p.reportsToPositionId === null ? ['reporting line'] : []),
      ...(p.description?.trim() ? [] : ['description']),
    ];
    return {
      name: p.title,
      code: p.code,
      tagline: department?.name ?? null,
      cards: [
        {
          title: 'Position information',
          facts: [
            {
              label: 'Department',
              value: department?.name ?? '—',
              link: department ? ['/organization/departments', department.id] : undefined,
            },
            {
              label: 'Section',
              value: section?.name ?? null,
              link: section ? ['/organization/sections', section.id] : undefined,
            },
            { label: 'Job grade', value: grade ? `${grade.code} · ${grade.name}` : '—' },
            {
              label: 'Reports to',
              value: reportsTo?.title ?? null,
              link: reportsTo ? ['/organization/positions', reportsTo.id] : undefined,
            },
          ],
        },
        {
          title: 'Headcount',
          facts: [
            { label: 'Approved', value: String(p.headcount) },
            ...(canCount
              ? [
                  { label: 'Filled', value: String(filled) },
                  { label: 'Open', value: String(Math.max(0, p.headcount - filled)) },
                ]
              : []),
          ],
        },
        {
          title: 'About',
          facts: [{ label: 'Description', value: p.description?.trim() || null, span: true }],
        },
      ],
      glance: [
        { label: 'Position code', value: p.code },
        { label: 'Grade', value: grade?.code ?? '—' },
        { label: 'Department', value: department?.code ?? '—' },
        {
          label: 'Headcount',
          value: canCount ? `${filled} of ${p.headcount}` : String(p.headcount),
        },
      ],
      statusText: {
        active: 'Employees can be hired into this position.',
        inactive: "Inactive positions can't be picked for new employees.",
      },
      missing,
    };
  }
}
