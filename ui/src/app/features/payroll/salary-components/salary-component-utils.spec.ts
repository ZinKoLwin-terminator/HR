import { structureComponents } from './salary-component-utils';

describe('structureComponents', () => {
  const components = [{ id: 1 }, { id: 2 }, { id: 3 }];

  it('keeps only the components used in a salary structure', () => {
    const usage = new Map<number, string[]>([
      [1, ['YN Group standard']],
      [3, ['YN Group standard', 'YN Group standard + dormitory']],
    ]);
    expect(structureComponents(components, usage).map((c) => c.id)).toEqual([1, 3]);
  });

  it('leaves out a component whose structure list is empty', () => {
    expect(structureComponents(components, new Map([[2, []]]))).toEqual([]);
  });

  it('counts every component while usage is unknown', () => {
    expect(structureComponents(components, null)).toEqual(components);
  });
});
