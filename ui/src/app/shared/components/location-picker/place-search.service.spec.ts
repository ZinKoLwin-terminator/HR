import { TestBed } from '@angular/core/testing';
import { PlaceSearchService, parsePhoton } from './place-search.service';

const feature = (coordinates: unknown, properties: Record<string, unknown>) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties,
});

describe('parsePhoton', () => {
  it('reads the name, a short address and the coordinates', () => {
    const results = parsePhoton({
      features: [
        feature([96.158697, 16.774829], {
          name: 'Sule Pagoda',
          street: 'Sule Pagoda Road',
          city: 'Yangon',
          state: 'Yangon',
          country: 'Myanmar',
        }),
      ],
    });

    expect(results).toEqual([
      {
        name: 'Sule Pagoda',
        detail: 'Sule Pagoda Road, Yangon, Myanmar',
        latitude: 16.774829,
        longitude: 96.158697,
      },
    ]);
  });

  it('names an address by its street when it has no name', () => {
    const [result] = parsePhoton({
      features: [feature([96.1, 16.8], { housenumber: '12', street: 'Park Road', city: 'Yangon' })],
    });

    expect(result.name).toBe('12 Park Road');
    expect(result.detail).toBe('Yangon');
  });

  it('skips features without coordinates or a name, and duplicates', () => {
    const sule = feature([96.15, 16.77], { name: 'Sule', city: 'Yangon' });
    const results = parsePhoton({
      features: [
        sule,
        sule,
        feature(null, { name: 'No point' }),
        feature(['x', 16], { name: 'Bad point' }),
        feature([96, 16], {}),
      ],
    });

    expect(results.map((r) => r.name)).toEqual(['Sule']);
  });

  it('returns nothing for an unexpected body', () => {
    expect(parsePhoton(null)).toEqual([]);
    expect(parsePhoton({ features: 'none' })).toEqual([]);
  });
});

describe('PlaceSearchService', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks Photon without cookies, ranking places near the map centre first', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ features: [feature([96.15, 16.77], { name: 'Sule' })] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await TestBed.inject(PlaceSearchService).search(' Sule ', {
      latitude: 16.80001,
      longitude: 96.15004,
    });

    expect(results.map((r) => r.name)).toEqual(['Sule']);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const params = new URL(url).searchParams;
    expect(url.startsWith('https://photon.komoot.io/api/?')).toBe(true);
    expect(params.get('q')).toBe('Sule');
    expect(params.get('lat')).toBe('16.8000');
    expect(params.get('lon')).toBe('96.1500');
    expect(init.credentials).toBe('omit');
  });

  it('fails when Photon answers with an error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    await expect(TestBed.inject(PlaceSearchService).search('Sule', null)).rejects.toThrow('503');
  });
});
