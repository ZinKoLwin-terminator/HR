import { TestBed } from '@angular/core/testing';
import { RefreshButtonComponent } from './refresh-button.component';

function setup(loading: boolean) {
  const fixture = TestBed.createComponent(RefreshButtonComponent);
  fixture.componentRef.setInput('label', 'Refresh things');
  fixture.componentRef.setInput('loading', loading);
  let emitted = 0;
  fixture.componentInstance.refresh.subscribe(() => emitted++);
  fixture.detectChanges();
  const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;
  return { fixture, button, emitted: () => emitted };
}

describe('RefreshButtonComponent', () => {
  it('is an icon button named by its label that asks for a refresh when clicked', () => {
    const { button, emitted } = setup(false);
    expect(button.getAttribute('aria-label')).toBe('Refresh things');
    expect(button.getAttribute('aria-disabled')).not.toBe('true');
    button.click();
    expect(emitted()).toBe(1);
  });

  it('ignores clicks while loading but stays focusable', () => {
    const { button, emitted } = setup(true);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.classList).toContain('refresh--loading');
    button.click();
    expect(emitted()).toBe(0);
  });
});
