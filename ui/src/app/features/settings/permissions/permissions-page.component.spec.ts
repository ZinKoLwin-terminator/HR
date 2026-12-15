import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SERVER_SESSION } from '../../../core/services/auth.service';
import { provideMockDataServices } from '../../../mock-services/provide-mock-data-services';
import { PermissionsPageComponent } from './permissions-page.component';

/** Opens the screen on role 2 (HR Officer in the mock seed: employees View, Create and Edit). */
async function render() {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideMockDataServices(),
      { provide: SERVER_SESSION, useValue: true },
    ],
  });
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
  return { el, box, settle };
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
});
