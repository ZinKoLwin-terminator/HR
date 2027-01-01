import { TestBed } from '@angular/core/testing';
import { HelpDrawerComponent } from './help-drawer.component';

describe('HelpDrawerComponent', () => {
  function render() {
    const fixture = TestBed.createComponent(HelpDrawerComponent);
    fixture.componentRef.setInput('title', 'Add category — help');
    fixture.componentRef.setInput('intro', 'What the form is for');
    fixture.componentRef.setInput('introMy', 'ဖောင်ရဲ့ ရည်ရွယ်ချက်');
    fixture.componentRef.setInput('items', [
      { label: 'Code', text: 'A short unique ID', textMy: 'တစ်ခုတည်းသော ID', required: true },
      { label: 'Description', text: 'What belongs here', required: false },
    ]);
    fixture.detectChanges();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button.toggle')!;
    return { fixture, button: button as HTMLButtonElement };
  }

  const drawer = () => document.querySelector('.drawer');

  afterEach(() => {
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => (el.innerHTML = ''));
  });

  it('opens a drawer that explains the form and each field', () => {
    const { fixture, button } = render();
    expect(drawer()).toBeNull();

    button.click();
    fixture.detectChanges();

    const el = drawer()!;
    expect(el.getAttribute('aria-label')).toBe('Add category — help');
    expect(el.textContent).toContain('What the form is for');
    expect(el.textContent).toContain('A short unique ID');
    expect(el.querySelectorAll('dt').length).toBe(2);
    expect(el.querySelector('.tag--required')?.textContent).toContain('Required');
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('closes from the Got it button', async () => {
    const { fixture, button } = render();
    button.click();
    fixture.detectChanges();

    drawer()!.querySelector<HTMLButtonElement>('.drawer__footer button')!.click();
    await new Promise((resolve) => setTimeout(resolve, 260));
    fixture.detectChanges();

    expect(drawer()).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('switches to Burmese and back', () => {
    const { fixture, button } = render();
    button.click();
    fixture.detectChanges();
    const options = drawer()!.querySelectorAll<HTMLButtonElement>('.lang__option');

    options[1].click();
    fixture.detectChanges();
    expect(drawer()!.textContent).toContain('တစ်ခုတည်းသော ID');
    expect(drawer()!.textContent).toContain('ဖောင်ရဲ့ ရည်ရွယ်ချက်');
    expect(drawer()!.textContent).toContain('မဖြစ်မနေ');
    // An item without a Burmese text falls back to English.
    expect(drawer()!.textContent).toContain('What belongs here');

    options[0].click();
    fixture.detectChanges();
    expect(drawer()!.textContent).toContain('A short unique ID');
  });
});
