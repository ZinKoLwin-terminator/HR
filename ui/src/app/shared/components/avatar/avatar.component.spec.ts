import { TestBed } from '@angular/core/testing';
import { AvatarComponent } from './avatar.component';

function render(photoUrl: string | null) {
  const fixture = TestBed.createComponent(AvatarComponent);
  fixture.componentRef.setInput('name', 'Aye Chan');
  fixture.componentRef.setInput('photoUrl', photoUrl);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return { fixture, host };
}

describe('AvatarComponent', () => {
  it('shows the photo when there is one, otherwise the initials', () => {
    expect(render('/api/employees/5/photo/abc').host.querySelector('img')).not.toBeNull();
    const { host } = render(null);
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('.initials')?.textContent?.trim()).toBe('AC');
  });

  it('falls back to the initials when the image fails to load, until another URL arrives', () => {
    const { fixture, host } = render('/api/employees/5/photo/gone');
    host.querySelector('img')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(host.querySelector('img')).toBeNull();
    expect(host.querySelector('.initials')?.textContent?.trim()).toBe('AC');

    fixture.componentRef.setInput('photoUrl', '/api/employees/5/photo/new');
    fixture.detectChanges();
    expect(host.querySelector('img')?.getAttribute('src')).toBe('/api/employees/5/photo/new');
  });
});
