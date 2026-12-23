import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../../core/configuration/app-config';
import { Entity, PageRequest } from '../../../core/models/common.models';
import { CrudDataService } from '../../../core/services/data/crud-data.service';
import { PermissionService } from '../../../core/services/permission.service';
import { CrudPageComponent } from './crud-page.component';
import { CrudPageConfig } from './crud.models';

interface Thing extends Entity {
  name: string;
}

async function settle(fixture: ComponentFixture<unknown>) {
  for (let i = 0; i < 4; i++) {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 10));
    fixture.detectChanges();
  }
}

describe('CrudPageComponent Refresh button', () => {
  it('reads the list again with the same search and shows the new rows', async () => {
    const requests: PageRequest<object>[] = [];
    let name = 'Fictional before';
    const service = {
      query: (request: PageRequest<object>) => {
        requests.push(request);
        return of({ items: [{ id: 1, name }], total: 1, pageIndex: 0, pageSize: 10 });
      },
    } as unknown as CrudDataService<Thing>;
    const config: CrudPageConfig<Thing> = {
      title: 'Things',
      description: 'Sample things',
      entityLabel: 'Thing',
      service,
      columns: [{ key: 'name', header: 'Name' }],
      fields: [{ key: 'name', label: 'Name', type: 'text' }],
      newItem: () => ({}),
      nameOf: (row) => row.name,
      hasStatus: false,
    };
    TestBed.configureTestingModule({
      imports: [MatDialogModule],
      providers: [
        provideRouter([]),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
        { provide: PermissionService, useValue: { can: () => true } },
      ],
    });
    const fixture = TestBed.createComponent(CrudPageComponent<Thing>);
    fixture.componentRef.setInput('config', config);
    await settle(fixture);
    (
      fixture.componentInstance as unknown as { query: { setSearch(term: string): void } }
    ).query.setSearch('fict');
    await settle(fixture);
    const before = requests.length;

    name = 'Fictional after';
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLButtonElement>('app-refresh-button button')!;
    expect(button.getAttribute('aria-label')).toBe('Refresh Things');
    button.click();
    await settle(fixture);

    expect(requests.length).toBe(before + 1);
    expect(requests.at(-1)).toEqual(requests.at(-2));
    expect(requests.at(-1)?.search).toBe('fict');
    expect(el.textContent).toContain('Fictional after');
  });
});
