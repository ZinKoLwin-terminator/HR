import {
  editNeeding,
  missingViewPair,
  missingViewPairMessage,
  viewNeededFor,
} from './permission-pairs';

describe('permission Edit/View pairs', () => {
  it('pairs each Edit grant with the View grant it needs', () => {
    expect(viewNeededFor('EditSensitive')).toBe('ViewSensitive');
    expect(viewNeededFor('EditBank')).toBe('ViewBank');
    expect(viewNeededFor('EditBlacklist')).toBe('ViewBlacklist');
    expect(viewNeededFor('Edit')).toBeNull();
    expect(editNeeding('ViewSensitive')).toBe('EditSensitive');
    expect(editNeeding('ViewBank')).toBe('EditBank');
    expect(editNeeding('View')).toBeNull();
  });

  it('finds an Edit grant without its View pair', () => {
    expect(missingViewPair(['View', 'EditSensitive'])).toEqual({
      edit: 'EditSensitive',
      view: 'ViewSensitive',
    });
    expect(missingViewPair(['View', 'ViewBank', 'EditBank', 'EditBlacklist'])).toEqual({
      edit: 'EditBlacklist',
      view: 'ViewBlacklist',
    });
    expect(missingViewPair(['View', 'ViewSensitive', 'EditSensitive', 'ViewBank'])).toBeNull();
    expect(missingViewPair([])).toBeNull();
  });

  it('counts a pair only when the module defines its View action', () => {
    expect(missingViewPair(['View', 'EditBank'], ['View', 'EditBank'])).toBeNull();
    expect(missingViewPair(['View', 'EditBank'], ['View', 'ViewBank', 'EditBank'])).toEqual({
      edit: 'EditBank',
      view: 'ViewBank',
    });
  });

  it('words the refusal like the API', () => {
    expect(
      missingViewPairMessage('Employees', { edit: 'EditSensitive', view: 'ViewSensitive' }),
    ).toBe('Employees: View sensitive is required to grant Edit sensitive.');
    expect(missingViewPairMessage('Employees', { edit: 'EditBank', view: 'ViewBank' })).toBe(
      'Employees: View bank is required to grant Edit bank.',
    );
  });
});
