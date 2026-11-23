import { Component, inject } from '@angular/core';
import { Department } from '../../../core/models/organization.models';
import { DepartmentDataService } from '../../../core/services/data/organization-data.services';
import { OrgLookups } from '../organization-lookups';
import { RECORD_FORM_IMPORTS, RecordFormPageBase } from '../record-form-page.base';
import { RecordFormView } from '../record-pages.models';
import { DEPARTMENT_SECTIONS, departmentFields } from './department-fields';

/** Adds (`departments/new`) or edits (`departments/:id/edit`) a department on its own page. */
@Component({
  selector: 'app-department-form',
  imports: RECORD_FORM_IMPORTS,
  templateUrl: '../record-form-page.html',
  styleUrl: '../record-form.scss',
})
export class DepartmentFormComponent extends RecordFormPageBase<Department> {
  protected readonly service = inject(DepartmentDataService);
  protected readonly meta = {
    label: 'Department',
    listRoute: '/organization/departments',
    icon: 'account_tree',
  };

  protected formView(l: OrgLookups): RecordFormView {
    return {
      fields: departmentFields(l, this.canSeeEmployees()),
      sections: DEPARTMENT_SECTIONS,
      newItem: {},
      nameKey: 'name',
      inactiveText: "Inactive departments can't be picked for new employees.",
    };
  }
}
