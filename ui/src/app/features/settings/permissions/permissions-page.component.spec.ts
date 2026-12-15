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
  it('shows the sensitive-data columns, offered for Employees only', async () => {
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
    ]);
    expect(box('Employees View sensitive').checked).toBe(false);
    expect(box('Employees Edit sensitive').checked).toBe(false);
    expect(el.querySelector('input[aria-label="Attendance View sensitive"]')).toBeNull();
  });

  it('brings View sensitive along with Edit sensitive, and takes it away with it', async () => {
    const { box, settle } = await render();

    box('Employees Edit sensitive').click();
    await settle();
    expect(box('Employees View sensitive').checked).toBe(true);
    expect(box('Employees Edit sensitive').checked).toBe(true);

    box('Employees View sensitive').click();
    await settle();
    expect(box('Employees View sensitive').checked).toBe(false);
    expect(box('Employees Edit sensitive').checked).toBe(false);
    expect(box('Employees Edit').checked).toBe(true);
  });

  describe('with grants the screen has no column for', () => {
    // As the API returns them: the bank account and do-not-rehire keys in their pairs.
    const hidden = ['ViewBank', 'EditBank', 'ViewBlacklist', 'EditBlacklist'];
    const loaded: PermissionGrants = {
      employees: ['View', 'Edit', ...hidden] as PermissionGrants[string],
    };

    it('sends them back unchanged with an Edit sensitive grant and its View pair', async () => {
      const { box, settle, saveEmployees } = await render(loaded);
      box('Employees Edit sensitive').click();
      await settle();
      expect(await saveEmployees()).toEqual(
        ['View', 'Edit', 'ViewSensitive', 'EditSensitive', ...hidden].sort(),
      );
    });

    it('removing View sensitive takes only Edit sensitive with it', async () => {
      const { box, settle, saveEmployees } = await render({
        employees: [...loaded['employees'], 'ViewSensitive', 'EditSensitive'],
      });
      box('Employees View sensitive').click();
      await settle();
      expect(await saveEmployees()).toEqual(['View', 'Edit', ...hidden].sort());
    });

    it('removing View clears the module, so no Edit grant is left without its View pair', async () => {
      const { box, settle, saveEmployees } = await render(loaded);
      box('Employees View').click();
      await settle();
      expect(await saveEmployees()).toEqual([]);
    });
  });
});
