import { csvCell, toCsv } from './csv';

describe('csv', () => {
  it('leaves plain values as they are and empties null / undefined', () => {
    expect(csvCell('Yangon')).toBe('Yangon');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('APEX Logistics Co., Ltd.')).toBe('"APEX Logistics Co., Ltd."');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('keeps a spreadsheet from reading a value as a formula', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+95 1 555 0100')).toBe("'+95 1 555 0100");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('-1')).toBe("'-1");
  });

  it('writes booleans and lists readably', () => {
    expect(csvCell(true)).toBe('Yes');
    expect(csvCell(false)).toBe('No');
    expect(csvCell(['Mon', 'Tue'])).toBe('Mon; Tue');
  });

  it('joins a header and rows with CRLF', () => {
    expect(
      toCsv(
        ['Code', 'Name'],
        [
          ['AHT', 'APEX Technologies'],
          ['AHL', 'APEX Logistics'],
        ],
      ),
    ).toBe('Code,Name\r\nAHT,APEX Technologies\r\nAHL,APEX Logistics');
  });
});
