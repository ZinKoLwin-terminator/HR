import { MOCK_COMPANIES } from '../../../mock-data/organization/companies.mock';
import { companyInitials, joinLabels, missingDetails } from './company-fields';

describe('company-fields', () => {
  it('companyInitials takes the first letters of up to three words', () => {
    expect(companyInitials('APEX Distribution')).toBe('AD');
    expect(companyInitials('Apex Horizon Trading')).toBe('AHT');
    expect(companyInitials('Globex')).toBe('GLO');
    expect(companyInitials('Finance & Accounts')).toBe('FA');
    expect(companyInitials('  ')).toBe('?');
  });

  it('missingDetails lists the blank optional details in order', () => {
    const company = {
      ...MOCK_COMPANIES[0],
      registrationNumber: '009',
      taxId: '',
      website: '  ',
      address: '',
    };
    expect(missingDetails(company).map((d) => d.key)).toEqual(['taxId', 'website', 'address']);
    expect(missingDetails({ ...company, taxId: 'T', website: 'w', address: 'a' })).toEqual([]);
  });

  it('joinLabels reads as a sentence', () => {
    expect(joinLabels([])).toBe('');
    expect(joinLabels(['tax ID'])).toBe('tax ID');
    expect(joinLabels(['tax ID', 'website', 'address'])).toBe('tax ID, website and address');
  });
});
