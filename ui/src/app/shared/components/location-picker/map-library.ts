import { InjectionToken } from '@angular/core';

/** MapLibre GL JS, as `import * as maplibregl from 'maplibre-gl'` would give it. */
export type MapLibrary = typeof import('maplibre-gl');

/**
 * Where the build copies MapLibre's worker and stylesheet (see the `assets` of `angular.json`),
 * relative to the page's base href so the GitHub Pages sub-path works too.
 */
const ASSET_FOLDER = 'maplibre/';

let loading: Promise<MapLibrary> | undefined;

function addStylesheet(href: string): Promise<void> {
  const existing = document.querySelector<HTMLLinkElement>(`link[data-maplibre]`);
  if (existing) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset['maplibre'] = '';
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('The map stylesheet could not be loaded.'));
    document.head.appendChild(link);
  });
}

/**
 * Loads MapLibre on first use, so the map library and its stylesheet stay out of the initial
 * bundle. The bundled library cannot find its worker next to itself, so it is pointed at the copy
 * in the assets.
 */
export function loadMapLibre(): Promise<MapLibrary> {
  loading ??= (async () => {
    const base = new URL(ASSET_FOLDER, document.baseURI);
    const [library] = await Promise.all([
      import('maplibre-gl'),
      addStylesheet(new URL('maplibre-gl.css', base).href),
    ]);
    library.setWorkerUrl(new URL('maplibre-gl-worker.mjs', base).href);
    return library;
  })().catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/** How the location picker gets the map library. Tests provide a fake. */
export const MAP_LIBRARY_LOADER = new InjectionToken<() => Promise<MapLibrary>>(
  'MAP_LIBRARY_LOADER',
  { providedIn: 'root', factory: () => loadMapLibre },
);
