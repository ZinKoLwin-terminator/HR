import { Injectable } from '@angular/core';

/** A place the search found. */
export interface PlaceResult {
  /** The place's own name, e.g. "Sule Pagoda". */
  name: string;
  /** Where it is, e.g. "Sule Pagoda Road, Yangon, Myanmar". Empty when nothing more is known. */
  detail: string;
  latitude: number;
  longitude: number;
}

/** Photon (komoot): OpenStreetMap search, free, no key, suitable for search-as-you-type. */
const PHOTON_URL = 'https://photon.komoot.io/api/';
const LIMIT = 6;

/** The parts of a Photon GeoJSON feature the search reads. */
interface PhotonFeature {
  geometry?: { coordinates?: unknown };
  properties?: Record<string, unknown>;
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Turns a Photon response into results, skipping features without usable coordinates. */
export function parsePhoton(body: unknown): PlaceResult[] {
  const features = (body as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const results: PlaceResult[] = [];
  const seen = new Set<string>();
  for (const feature of features as PhotonFeature[]) {
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) continue;
    const [longitude, latitude] = coordinates.map(Number);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const p = feature.properties ?? {};
    const street = [text(p['housenumber']), text(p['street'])].filter(Boolean).join(' ');
    const name = text(p['name']) || street || text(p['city']) || text(p['state']);
    if (!name) continue;
    const parts = [
      street,
      text(p['district']),
      text(p['city']),
      text(p['state']),
      text(p['country']),
    ];
    // Drop the parts that repeat the name or each other ("Yangon, Yangon Region, Myanmar").
    const detail = parts
      .filter((part, i) => part && part !== name && parts.indexOf(part) === i)
      .join(', ');
    const key = `${name}|${detail}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ name, detail, latitude, longitude });
  }
  return results;
}

/**
 * Finds places by name or address. Only the typed text (and, when given, the map centre to rank
 * nearby places first) leaves the browser, by a plain fetch without the app's cookies or headers.
 */
@Injectable({ providedIn: 'root' })
export class PlaceSearchService {
  async search(
    query: string,
    near: { latitude: number; longitude: number } | null,
    signal?: AbortSignal,
  ): Promise<PlaceResult[]> {
    const params = new URLSearchParams({ q: query.trim(), limit: String(LIMIT), lang: 'en' });
    if (near) {
      params.set('lat', near.latitude.toFixed(4));
      params.set('lon', near.longitude.toFixed(4));
    }
    const response = await fetch(`${PHOTON_URL}?${params}`, {
      signal,
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Place search failed (${response.status}).`);
    return parsePhoton(await response.json());
  }
}
