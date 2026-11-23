import { Component, inject } from '@angular/core';
import { Position } from '../../../core/models/organization.models';
import { PositionDataService } from '../../../core/services/data/organization-data.services';
import { OrgLookups } from '../organization-lookups';
import { RECORD_FORM_IMPORTS, RecordFormPageBase } from '../record-form-page.base';
import { RecordFormView } from '../record-pages.models';
import { POSITION_SECTIONS, positionFields } from './position-fields';

/** Adds (`positions/new`) or edits (`positions/:id/edit`) a position on its own page. */
@Component({
  selector: 'app-position-form',
  imports: RECORD_FORM_IMPORTS,
  templateUrl: '../record-form-page.html',
  styleUrl: '../record-form.scss',
})
export class PositionFormComponent extends RecordFormPageBase<Position> {
  protected readonly service = inject(PositionDataService);
  protected readonly meta = {
    label: 'Position',
    listRoute: '/organization/positions',
    icon: 'work',
  };

  protected formView(l: OrgLookups): RecordFormView {
    return {
      fields: positionFields(l),
      sections: POSITION_SECTIONS,
      newItem: { headcount: 1, sectionId: null, reportsToPositionId: null },
      nameKey: 'title',
      inactiveText: "Inactive positions can't be picked for new employees.",
    };
  }
}
