import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { EntityDetailsDialogComponent } from './entity-details-dialog.component';
import { EntityDetailsDialogData, FieldConfig } from './crud.models';

describe('EntityDetailsDialogComponent help', () => {
  function render(fields: FieldConfig[], helpIntro?: string) {
    const data: EntityDetailsDialogData = {
      title: 'HARASSMENT',
      subtitle: 'Category details',
      fields,
      row: { code: 'HARASSMENT' },
      id: 1,
      helpIntro,
    };
    TestBed.configureTestingModule({ providers: [{ provide: MAT_DIALOG_DATA, useValue: data }] });
    const fixture = TestBed.createComponent(EntityDetailsDialogComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('has a Help button when a field explains itself', () => {
    const el = render([{ key: 'code', label: 'Code', type: 'text', help: 'A unique ID' }]);
    expect(el.querySelector('app-help-drawer button.toggle')).not.toBeNull();
  });

  it('has a Help button when the form has an introduction only', () => {
    const el = render([{ key: 'code', label: 'Code', type: 'text' }], 'What this is');
    expect(el.querySelector('app-help-drawer')).not.toBeNull();
  });

  it('has no Help button when nothing is explained', () => {
    const el = render([{ key: 'code', label: 'Code', type: 'text' }]);
    expect(el.querySelector('app-help-drawer')).toBeNull();
  });
});
