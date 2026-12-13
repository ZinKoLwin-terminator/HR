/** Leaflet's API, as `import * as L from 'leaflet'` would give it. */
export type Leaflet = typeof import('leaflet');

/**
 * Loads Leaflet on first use, so the map library stays out of the initial bundle.
 * Leaflet 1.x ships as UMD: the bundler may hand it back as the `default` export.
 */
export async function loadLeaflet(): Promise<Leaflet> {
  const mod = await import('leaflet');
  return (mod as Leaflet & { default?: Leaflet }).default ?? mod;
}
