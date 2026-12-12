import { TestBed } from '@angular/core/testing';
import { PolicyRuleRow } from '../../../core/utilities/policy-scope';
import { PolicyRulesComponent } from './policy-rules.component';

const ROWS: PolicyRuleRow[] = [
  {
    scope: 0,
    appliesTo: 'All companies',
    status: 'On',
    tone: 'success',
    from: '1 Jan 2027',
    started: false,
    detail: '0 free late days',
  },
  {
    scope: 1,
    appliesTo: 'Sample Co',
    status: 'Preview',
    tone: 'warning',
    from: '1 Jun 2026',
    started: true,
    detail: 'staff fine limit 5% of basic',
  },
];

function render(rows: PolicyRuleRow[], selected: number, locked = false) {
  const fixture = TestBed.createComponent(PolicyRulesComponent);
  fixture.componentRef.setInput('rows', rows);
  fixture.componentRef.setInput('selected', selected);
  fixture.componentRef.setInput('locked', locked);
  fixture.detectChanges();
  return fixture;
}

describe('PolicyRulesComponent', () => {
  it('lists every rule and marks the one shown below', () => {
    const el: HTMLElement = render(ROWS, 0).nativeElement;
    const rows = el.querySelectorAll('tbody tr');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('All companies');
    expect(rows[0].textContent).toContain('not started yet');
    expect(rows[0].textContent).toContain('Shown below');
    expect(rows[1].textContent).toContain('Preview');
    expect(rows[1].textContent).not.toContain('not started yet');
  });

  it('opens another rule', () => {
    const fixture = render(ROWS, 0);
    const picked: number[] = [];
    fixture.componentInstance.pick.subscribe((s) => picked.push(s));
    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('button[aria-label="Open the rule for Sample Co"]')!
      .click();
    expect(picked).toEqual([1]);
  });

  it('cannot open another rule while the form has changes', () => {
    const el: HTMLElement = render(ROWS, 0, true).nativeElement;
    expect(el.querySelector<HTMLButtonElement>('tbody button')!.disabled).toBe(true);
    expect(el.textContent).toContain('Save or reset the form');
  });

  it('says when no rule is saved', () => {
    const el: HTMLElement = render([], 0).nativeElement;
    expect(el.querySelector('table')).toBeNull();
    expect(el.textContent).toContain('No rule saved yet');
  });
});
