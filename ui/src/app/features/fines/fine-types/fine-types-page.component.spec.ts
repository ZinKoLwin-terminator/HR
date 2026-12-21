import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { Entity } from '../../../core/models/common.models';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { CrudPageConfig } from '../../../shared/components/crud/crud.models';
import { EntityFormDialogComponent } from '../../../shared/components/crud/entity-form-dialog.component';
import { FieldFormGroup } from '../../../shared/forms/form-builder';
import { FineTypesPageComponent } from './fine-types-page.component';

describe('Fine type form', () => {
  it('explains the choice for the money above the monthly limit', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: MatDialogRef, useValue: {} },
        {
          provide: MAT_DIALOG_DATA,
          useFactory: () => {
            const page = TestBed.runInInjectionContext(() => new FineTypesPageComponent());
            const { config } = page as unknown as { config: CrudPageConfig<Entity> };
            return { title: 'Add', id: null, value: config.newItem?.(), fields: config.fields };
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EntityFormDialogComponent);
    const { form } = fixture.componentInstance as unknown as { form: FieldFormGroup };
    const text = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      return (fixture.nativeElement as HTMLElement).textContent ?? '';
    };
    const dropped = 'What is over the limit is never deducted';
    const carried = 'What is over the limit is deducted in later months';

    // A new type drops the rest, so its explanation shows at once.
    expect(await text()).toContain(dropped);
    form.controls['aboveLimit'].setValue('carry');
    expect(await text()).toContain(carried);
    expect(await text()).not.toContain(dropped);
    form.controls['aboveLimit'].setValue('drop');
    expect(await text()).toContain(dropped);
  });
});
