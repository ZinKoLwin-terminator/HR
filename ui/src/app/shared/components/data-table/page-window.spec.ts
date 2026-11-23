import { pageWindow } from './data-table.component';

describe('pageWindow', () => {
  it('shows every page when there are seven or fewer', () => {
    expect(pageWindow(0, 1)).toEqual([0]);
    expect(pageWindow(3, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps the first and last page and marks skipped pages', () => {
    expect(pageWindow(0, 20)).toEqual([0, 1, 2, 3, 4, 5, null, 19]);
    expect(pageWindow(10, 20)).toEqual([0, null, 8, 9, 10, 11, 12, null, 19]);
    expect(pageWindow(19, 20)).toEqual([0, null, 14, 15, 16, 17, 18, 19]);
  });

  it('never repeats a page or adds a gap next to the end pages', () => {
    for (let count = 1; count <= 15; count++) {
      for (let current = 0; current < count; current++) {
        const pages = pageWindow(current, count);
        const numbers = pages.filter((p): p is number => p !== null);
        expect(new Set(numbers).size).toBe(numbers.length);
        expect(numbers).toContain(current);
        expect(numbers[0]).toBe(0);
        expect(numbers.at(-1)).toBe(count - 1);
        pages.forEach((p, i) => {
          if (p === null)
            expect((pages[i + 1] as number) - (pages[i - 1] as number)).toBeGreaterThan(1);
        });
      }
    }
  });
});
