import { TestBed } from '@angular/core/testing';
import { ListSummaryComponent, ListSummaryItem } from './list-summary.component';

const ITEMS: ListSummaryItem[] = [
  { label: 'Total', value: 5, tone: 'primary', filter: 'All' },
  { label: 'Waiting', value: 2, tone: 'warning', filter: 'Pending' },
  { label: 'Hours', value: '3h', tone: 'warning' },
];

function render(active: string | null) {
  const fixture = TestBed.createComponent(ListSummaryComponent);
  fixture.componentRef.setInput('items', ITEMS);
  fixture.componentRef.setInput('label', 'Requests summary');
  fixture.componentRef.setInput('activeFilter', active);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const emitted: (string | null)[] = [];
  fixture.componentInstance.filterChange.subscribe((v) => emitted.push(v));
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
  return { fixture, host, emitted, button };
}

describe('ListSummaryComponent', () => {
  it('shows filter items as toggle buttons and the rest as plain counts', () => {
    const { host, button } = render('Pending');
    expect(host.querySelectorAll('button').length).toBe(2);
    expect(button('Hours')).toBeUndefined();
    expect(host.textContent).toContain('3h');
    expect(button('Waiting')?.getAttribute('aria-pressed')).toBe('true');
    expect(button('Total')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('emits the filter of a chosen item, and null when the active one is chosen again', () => {
    const { emitted, button } = render('Pending');
    button('Total')!.click();
    button('Waiting')!.click();
    expect(emitted).toEqual(['All', null]);
  });

  it('marks nothing when no filter is active', () => {
    const { host } = render(null);
    expect(host.querySelectorAll('button[aria-pressed="true"]').length).toBe(0);
  });

  it('has no buttons when no item opts in', () => {
    const fixture = TestBed.createComponent(ListSummaryComponent);
    fixture.componentRef.setInput('items', [{ label: 'Total', value: 1 }]);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBeNull();
  });
});
