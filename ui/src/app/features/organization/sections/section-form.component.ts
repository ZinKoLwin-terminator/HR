import { Component, inject } from '@angular/core';
import { Section } from '../../../core/models/organization.models';
import { SectionDataService } from '../../../core/services/data/organization-data.services';
import { OrgLookups } from '../organization-lookups';
import { RECORD_FORM_IMPORTS, RecordFormPageBase } from '../record-form-page.base';
import { RecordFormView } from '../record-pages.models';
import { SECTION_SECTIONS, sectionFields } from './section-fields';

/** Adds (`sections/new`) or edits (`sections/:id/edit`) a section on its own page. */
@Component({
  selector: 'app-section-form',
  imports: RECORD_FORM_IMPORTS,
  templateUrl: '../record-form-page.html',
  styleUrl: '../record-form.scss',
})
export class SectionFormComponent extends RecordFormPageBase<Section> {
  protected readonly service = inject(SectionDataService);
  protected readonly meta = {
    label: 'Section',
    listRoute: '/organization/sections',
    icon: 'workspaces',
  };

  protected formView(l: OrgLookups): RecordFormView {
    return {
      fields: sectionFields(l, this.canSeeEmployees()),
      sections: SECTION_SECTIONS,
      newItem: {},
      nameKey: 'name',
      inactiveText: "Inactive sections can't be picked for new positions.",
    };
  }
}
