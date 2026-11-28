import { Component, inject } from '@angular/core';
import { JobGrade } from '../../../core/models/organization.models';
import { JobGradeDataService } from '../../../core/services/data/organization-data.services';
import { HrmsValidators } from '../../../shared/validators/hrms-validators';
import { RECORD_FORM_IMPORTS, RecordFormPageBase } from '../record-form-page.base';
import { RecordFormView } from '../record-pages.models';
import { JOB_GRADE_FIELDS, JOB_GRADE_SECTIONS } from './job-grade-fields';

/** Adds (`job-grades/new`) or edits (`job-grades/:id/edit`) a job grade on its own page. */
@Component({
  selector: 'app-job-grade-form',
  imports: RECORD_FORM_IMPORTS,
  templateUrl: '../record-form-page.html',
  styleUrl: '../record-form.scss',
})
export class JobGradeFormComponent extends RecordFormPageBase<JobGrade> {
  protected readonly service = inject(JobGradeDataService);
  protected readonly meta = {
    label: 'Job grade',
    listRoute: '/organization/job-grades',
    icon: 'military_tech',
  };

  protected formView(): RecordFormView {
    return {
      fields: JOB_GRADE_FIELDS,
      sections: JOB_GRADE_SECTIONS,
      newItem: { level: 1 },
      nameKey: 'name',
      inactiveText: "Inactive grades can't be picked for new positions.",
      groupValidators: [HrmsValidators.minMax('minSalary', 'maxSalary')],
    };
  }
}
