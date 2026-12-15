import { Directive, booleanAttribute, inject, input } from '@angular/core';
import { NgControl } from '@angular/forms';
import { upperCaseAscii } from '../utilities/code.util';

/**
 * Turns the letters a-z of a text input into upper case as the user types, keeping the caret where
 * it was, and puts the upper-case value in the bound form control. Used on code fields, so "fin"
 * shows and saves as "FIN". `[appUpperCase]="false"` switches it off.
 */
@Directive({
  selector: 'input[appUpperCase]',
  host: { '(input)': 'onInput($event)' },
})
export class UpperCaseInputDirective {
  readonly appUpperCase = input(true, { transform: booleanAttribute });
  private readonly ngControl = inject(NgControl, { self: true, optional: true });

  protected onInput(event: Event): void {
    // While an input method composes text, leave it alone; the final input event follows.
    if (!this.appUpperCase() || (event as InputEvent).isComposing) {
      return;
    }
    const element = event.target as HTMLInputElement;
    const value = element.value;
    const upper = upperCaseAscii(value);
    if (upper === value) {
      return;
    }
    const { selectionStart, selectionEnd, selectionDirection } = element;
    element.value = upper;
    if (selectionStart !== null && selectionEnd !== null) {
      element.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
    }
    // The form's own input listener may run before or after this one: set the control either way.
    const control = this.ngControl?.control;
    if (control && control.value !== upper) {
      control.setValue(upper, { emitModelToViewChange: false });
    }
  }
}
