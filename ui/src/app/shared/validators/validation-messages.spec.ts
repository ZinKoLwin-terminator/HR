import { pickerMessage, validationMessage } from './validation-messages';

describe('pickerMessage', () => {
  it('names an unreadable date or month', () => {
    expect(pickerMessage({ matDatepickerParse: { text: '31/02' } }, 'Date')).toBe(
      'Enter a valid date.',
    );
    expect(pickerMessage({ matDatepickerParse: { text: '13/2026' } }, 'Month', 'month')).toBe(
      'Enter a valid month.',
    );
  });

  it('names a date outside the picker min / max', () => {
    expect(pickerMessage({ matDatepickerMax: {} }, 'Date')).toBe('Date is later than allowed.');
    expect(pickerMessage({ matDatepickerMin: {} }, 'Date')).toBe('Date is earlier than allowed.');
  });

  it('leaves other errors to the screen', () => {
    expect(pickerMessage({ required: true }, 'Date')).toBe('');
    expect(pickerMessage(null, 'Date')).toBe('');
  });
});

describe('validationMessage', () => {
  it('reads a date picker parse error', () => {
    expect(validationMessage({ matDatepickerParse: {} }, 'Letter date')).toBe(
      'Enter a valid date.',
    );
  });
});
