import { Component, inject } from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { APP_CONFIG } from '../../../core/configuration/app-config';
import { JobGrade } from '../../../core/models/organization.models';
import { AppSettingsService } from '../../../core/services/app-settings.service';
import { JobGradeDataService } from '../../../core/services/data/organization-data.services';
import { CrudPageComponent } from '../../../shared/components/crud/crud-page.component';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { TableColumn } from '../../../shared/components/data-table/data-table.models';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { OrgLookups, STATUS_OPTIONS } from '../organization-lookups';
import { OrganizationPageBase } from '../organization-page.component';
import { JOB_GRADE_FIELDS } from './job-grade-fields';

@Component({
  selector: 'app-job-grades-page',
  imports: [CrudPageComponent, MatProgressBarModule],
  template: `
    @if (config(); as cfg) {
      <app-crud-page [config]="cfg" (changed)="lookups.reload()" />
    } @else {
      <mat-progress-bar mode="indeterminate" aria-label="Loading" />
    }
  `,
})
export class JobGradesPageComponent extends OrganizationPageBase<JobGrade> {
  private readonly service = inject(JobGradeDataService);
  private readonly appConfig = inject(APP_CONFIG);
  private readonly settings = inject(AppSettingsService);

  protected buildConfig(l: OrgLookups): CrudPageConfig<JobGrade> {
    const amount = new Intl.NumberFormat(this.appConfig.locale, { maximumFractionDigits: 0 });
    const gradeOfPosition = new Map(l.positions.map((p) => [p.id, p.jobGradeId]));

    // People per grade need every employee (employees:View); without it positions are counted.
    const canCount = this.canSeeEmployees();
    const perGrade = new Map<number, number>();
    const add = (gradeId: number | undefined) => {
      if (gradeId !== undefined) perGrade.set(gradeId, (perGrade.get(gradeId) ?? 0) + 1);
    };
    if (canCount) {
      for (const e of l.employeeRecords) {
        if (e.employmentStatus !== 'Resigned' && e.employmentStatus !== 'Terminated') {
          add(gradeOfPosition.get(e.positionId));
        }
      }
    } else {
      for (const p of l.positions) add(p.jobGradeId);
    }
    const countColumn: TableColumn<JobGrade> = {
      key: canCount ? 'employees' : 'positions',
      header: canCount ? 'Employees' : 'Positions',
      type: 'number',
      hideBelow: 'md',
      value: (g) => perGrade.get(g.id) ?? 0,
    };

    return {
      title: 'Job grades',
      excel: { moduleCode: 'job-grades' },
      description: 'Grade levels and their sample monthly salary ranges.',
      workspace: { plural: 'grades', compact: true },
      entityLabel: 'Job grade',
      service: this.service,
      searchLabel: 'Search code or name',
      defaultSort: { active: 'level', direction: 'asc' },
      nameOf: (g) => `${g.code} ${g.name}`,
      groupValidators: [HrmsValidators.minMax('minSalary', 'maxSalary')],
      detailsRoute: (g) => ['/organization/job-grades', g.id],
      editRoute: (g) => ['/organization/job-grades', g.id, 'edit'],
      createRoute: ['/organization/job-grades', 'new'],
      columns: [
        { key: 'code', header: 'Code', type: 'tile', sortable: true, width: '72px' },
        {
          key: 'name',
          header: 'Grade',
          sortable: true,
          subtitle: (g) => g.description?.trim() || null,
          clipSubtitle: true,
        },
        { key: 'level', header: 'Level', type: 'number', sortable: true, width: '80px' },
        {
          key: 'minSalary',
          header: `Monthly salary (${this.settings.currencyCode()})`,
          sortable: true,
          hideBelow: 'sm',
          nowrap: true,
          value: (g) => `${amount.format(g.minSalary)} – ${amount.format(g.maxSalary)}`,
          band: (g) => [g.minSalary, g.maxSalary],
        },
        countColumn,
        { key: 'status', header: 'Status', type: 'status', sortable: true },
      ],
      newItem: () => ({ level: 1, status: 'Active' }),
      fields: [
        ...JOB_GRADE_FIELDS,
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
