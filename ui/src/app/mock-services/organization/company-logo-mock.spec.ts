import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { APP_CONFIG, DEFAULT_APP_CONFIG } from '../../core/configuration/app-config';
import { AppError } from '../../core/models/common.models';
import { CompanyDataService } from '../../core/services/data/organization-data.services';
import { OrganizationLookupDataService } from '../../core/services/data/organization-data.services';
import { provideMockDataServices } from '../provide-mock-data-services';

const png = () => new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' });

describe('company logo in the mock', () => {
  let companies: CompanyDataService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideMockDataServices(),
        { provide: APP_CONFIG, useValue: { ...DEFAULT_APP_CONFIG, mockLatencyMs: 0 } },
      ],
    });
    companies = TestBed.inject(CompanyDataService);
  });

  it('keeps the uploaded picture on the company and in the organization lookup, and removes it', async () => {
    const saved = await firstValueFrom(companies.uploadLogo(1, png()));
    expect(saved.logoUrl).toMatch(/^data:image\/png;base64,/);

    const lookup = await firstValueFrom(TestBed.inject(OrganizationLookupDataService).getLookup());
    expect(lookup.companies.find((c) => c.id === 1)?.logoUrl).toBe(saved.logoUrl);

    const removed = await firstValueFrom(companies.removeLogo(1));
    expect(removed.logoUrl).toBeNull();
  });

  it('refuses a file that is not a PNG or JPG, or is larger than 1 MB', async () => {
    const gif = new File([new Uint8Array([1])], 'logo.gif', { type: 'image/gif' });
    await expect(firstValueFrom(companies.uploadLogo(1, gif))).rejects.toMatchObject({
      code: 'Validation',
    } satisfies Partial<AppError>);

    const big = new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    await expect(firstValueFrom(companies.uploadLogo(1, big))).rejects.toMatchObject({
      code: 'Validation',
    } satisfies Partial<AppError>);
  });
});
