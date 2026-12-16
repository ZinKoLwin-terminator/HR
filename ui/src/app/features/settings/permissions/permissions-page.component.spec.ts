import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { PermissionGrants } from '../../../core/models/settings.models';
import { SERVER_SESSION } from '../../../core/services/auth.service';
import { RolePermissionDataService } from '../../../core/services/data/settings-data.services';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { PermissionsPageComponent } from './permissions-page.component';

/**
 * Opens the screen on role 2 (HR Officer in the mock seed: employees View, Create and Edit).
 * `grants`: what the server returns for the role instead (e.g. with actions the screen has no
 * column for); saves are then captured, not stored.
 */
async function render(grants?: PermissionGrants) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: SERVER_SESSION, useValue: true },
    ],
  });
  const api = TestBed.inject(RolePermissionDataService);
  const save = vi.spyOn(api, 'save');
  if (grants) {
    vi.spyOn(api, 'getForRole').mockImplementation((roleId) =>
      of({ id: roleId, roleId, grants: structuredClone(grants) }),
    );
    save.mockImplementation((roleId, sent) => of({ id: roleId, roleId, grants: sent }));
  }
  const fixture = TestBed.createComponent(PermissionsPageComponent);
  fixture.componentRef.setInput('role', '2');
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await settle();
  const el = fixture.nativeElement as HTMLElement;
  const box = (label: string) => {
    const input = el.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
    if (!input) throw new Error(`No checkbox "${label}"`);
    return input;
  };
  /** Clicks "Save permissions" and returns the employee grants that were sent. */
  const saveEmployees = async (): Promise<string[]> => {
    const button = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Save permissions'),
    )!;
    button.click();
    await settle();
    const sent = save.mock.calls.at(-1)?.[1] as PermissionGrants;
    return [...(sent['employees'] ?? [])].sort();
  };
  return { el, box, settle, saveEmployees };
}

describe('PermissionsPageComponent', () => {
  it('shows the sensitive, bank and blacklist columns, offered for Employees only', async () => {
    const { el, box } = await render();
    const headings = [...el.querySelectorAll('thead th')].map((th) => th.textContent?.trim());
    expect(headings).toEqual([
      'Module',
      'View',
      'Create',
      'Edit',
      'Delete',
      'Approve',
      'View sensitive',
      'Edit sensitive',
      'View bank',
      'Edit bank',
      'View blacklist',
      'Edit blacklist',
    ]);
    for (const label of [
      'View sensitive',
      'Edit sensitive',
      'View bank',
      'Edit bank',
      'View blacklist',
      'Edit blacklist',
    ]) {
      expect(box(`Employees ${label}`).checked, label).toBe(false);
      expect(el.querySelector(`input[aria-label="Attendance ${label}"]`), label).toBeNull();
    }
  });

  it('explains the employee columns, and that Edit bank also changes the payment method', async () => {
    const { el } = await render();
    const legend = el.querySelector('.legend')?.textContent ?? '';
    expect(legend).toContain('View / Edit bank');
    expect(legend).toContain('payment method');
    expect(legend).toContain('do-not-rehire');
  });

  it.each([
    ['sensitive', 'Employees View sensitive', 'Employees Edit sensitive'],
    ['bank', 'Employees View bank', 'Employees Edit bank'],
    ['blacklist', 'Employees View blacklist', 'Employees Edit blacklist'],
  ])(
    'brings View %s along with its Edit, and takes the Edit away with it',
    async (_, view, edit) => {
      const { box, settle } = await render();

      box(edit).click();
      await settle();
      expect(box(view).checked).toBe(true);
      expect(box(edit).checked).toBe(true);

      box(view).click();
      await settle();
      expect(box(view).checked).toBe(false);
      expect(box(edit).checked).toBe(false);
      expect(box('Employees Edit').checked).toBe(true);
    },
  );

  it('saves the bank and blacklist grants in their pairs', async () => {
    const { box, settle, saveEmployees } = await render({ employees: ['View', 'Edit'] });
    box('Employees Edit bank').click();
    box('Employees View blacklist').click();
    await settle();
    expect(await saveEmployees()).toEqual(
      ['View', 'Edit', 'ViewBank', 'EditBank', 'ViewBlacklist'].sort(),
    );
  });

  it('removing View clears the module, bank and blacklist grants included', async () => {
    const { box, settle, saveEmployees } = await render({
      employees: ['View', 'Edit', 'ViewSensitive', 'ViewBank', 'EditBank', 'ViewBlacklist'],
    });
    box('Employees View').click();
    await settle();
    expect(await saveEmployees()).toEqual([]);
  });

  it('sends back unchanged the grants of a module the screen has no row for', async () => {
    const { box, settle, saveExcel } = await renderWithExcel();
    box('Employees View bank').click();
    await settle();
    expect(await saveExcel()).toEqual(['Export', 'Import', 'View']);
  });
});

/** As render(), with grants of the excel module (no row on the screen) loaded too. */
async function renderWithExcel() {
  const loaded = {
    employees: ['View', 'Edit'],
    excel: ['View', 'Import', 'Export'],
  } as unknown as PermissionGrants;
  const page = await render(loaded);
  const save = vi.mocked(TestBed.inject(RolePermissionDataService).save);
  const saveExcel = async (): Promise<string[]> => {
    await page.saveEmployees();
    const sent = save.mock.calls.at(-1)?.[1] as PermissionGrants;
    return [...(sent['excel'] ?? [])].sort();
  };
  return { ...page, saveExcel };
}
