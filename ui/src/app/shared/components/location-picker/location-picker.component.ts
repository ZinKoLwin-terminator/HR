import {
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import { EMPTY, Observable, Subject, debounceTime, merge, of, switchMap } from 'rxjs';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { LngLatPair, boundsOf, circleRing } from './map-geometry';
import { MAP_LIBRARY_LOADER, MapLibrary } from './map-library';
import { PlaceResult, PlaceSearchService } from './place-search.service';

/** Where the map opens when no point is set yet: Myanmar, the sample data's country. */
const DEFAULT_CENTER: LngLatPair = [96.1, 19.75];
const DEFAULT_ZOOM = 4.5;
/** Close enough to pick out a building. */
const PIN_ZOOM = 17;
/** A fix this vague is worth a nudge to check the pin. */
const VAGUE_FIX_METERS = 50;
/** OpenFreeMap: free vector tiles from OpenStreetMap data, no key. */
const STREET_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
/** Esri World Imagery, shown under the street labels. */
const SATELLITE_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const SATELLITE_ATTRIBUTION =
  'Imagery &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics';
/** Searching starts after this many characters, and this long after the last keystroke. */
const MIN_QUERY = 3;
const SEARCH_DELAY_MS = 300;
/** Material "location_on", tip at the bottom centre. */
const PIN_SVG =
  '<svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';
/** What the radius source draws: a circle, or nothing. */
type Shape = Parameters<GeoJSONSource['setData']>[0];
const EMPTY_SHAPE: Shape = { type: 'FeatureCollection', features: [] };

export type Basemap = 'street' | 'satellite';

export interface MapPoint {
  latitude: number;
  longitude: number;
}

const blank = (value: unknown) => value === null || value === undefined || value === '';

/** A coordinate pair, or null unless both are numbers within range. */
export function readPoint(latitude: unknown, longitude: unknown): MapPoint | null {
  if (blank(latitude) || blank(longitude)) return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { latitude: lat, longitude: lng };
}

/** Six decimals: about 10 cm, finer than any phone's GPS. */
export const roundCoordinate = (value: number) => Math.round(value * 1e6) / 1e6;

let nextId = 0;

/**
 * A map that edits a latitude and a longitude control: search for a place, click the map, drag
 * the pin or use the browser's position to set them. Typing in the controls moves the pin. An
 * optional radius control (metres) is drawn as a circle around the pin.
 *
 * The map (MapLibre, OpenFreeMap vector tiles, Esri imagery) and the search (Photon) are public
 * services, so they need internet access; the coordinate controls keep working without it.
 */
@Component({
  selector: 'app-location-picker',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  // MapLibre builds the pin and its controls outside Angular's view, so the styles are global
  // (every selector is scoped under the component's tag).
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="lp__bar">
      <p class="lp__hint">
        Search for the branch, click the map or drag the pin, or type the coordinates.
      </p>
      <div class="lp__actions">
        <button
          mat-stroked-button
          type="button"
          (click)="useMyLocation()"
          [disabled]="locating() || !ready() || readOnly()"
        >
          <mat-icon>my_location</mat-icon>
          {{ locating() ? 'Locating…' : 'Use my location' }}
        </button>
        @if (point() && !readOnly()) {
          <button mat-button type="button" (click)="clear()">
            <mat-icon>close</mat-icon>
            Clear
          </button>
        }
      </div>
    </div>

    <div #frame class="lp__frame">
      <div #map class="lp__map" role="region" aria-label="Map of the branch location"></div>

      @if (!readOnly()) {
        <div class="lp__search" (focusout)="onSearchFocusOut($event)">
          <div class="lp__field">
            <mat-icon class="lp__field-icon" aria-hidden="true">search</mat-icon>
            <input
              #searchInput
              type="text"
              class="lp__input"
              role="combobox"
              autocomplete="off"
              aria-autocomplete="list"
              placeholder="Search a place or address"
              aria-label="Search a place or address"
              [attr.aria-expanded]="open()"
              [attr.aria-controls]="listId"
              [attr.aria-activedescendant]="activeId()"
              [value]="query()"
              (input)="onQuery($any($event.target).value)"
              (keydown)="onSearchKeydown($event)"
              (focus)="onSearchFocus()"
            />
            @if (searching()) {
              <mat-progress-spinner
                class="lp__spinner"
                mode="indeterminate"
                diameter="18"
                aria-label="Searching"
              />
            } @else if (query()) {
              <button
                type="button"
                class="lp__icon-button"
                aria-label="Clear search"
                (click)="clearSearch()"
              >
                <mat-icon>close</mat-icon>
              </button>
            }
          </div>
          @if (open()) {
            <ul class="lp__results" role="listbox" aria-label="Places found" [id]="listId">
              @for (place of results(); track $index) {
                <li
                  role="option"
                  tabindex="-1"
                  [id]="listId + '-' + $index"
                  [attr.aria-selected]="$index === active()"
                  [class.is-active]="$index === active()"
                  (mousedown)="$event.preventDefault()"
                  (click)="choose(place)"
                  (keydown.enter)="choose(place)"
                  (mouseenter)="active.set($index)"
                >
                  <mat-icon aria-hidden="true">place</mat-icon>
                  <span class="lp__place">
                    <span class="lp__place-name">{{ place.name }}</span>
                    @if (place.detail) {
                      <span class="lp__place-detail">{{ place.detail }}</span>
                    }
                  </span>
                </li>
              } @empty {
                <li class="lp__empty" role="option" aria-disabled="true" aria-selected="false">
                  {{ searchError() || 'No places found. Try another name or street.' }}
                </li>
              }
            </ul>
          }
        </div>
      }

      @if (styleReady()) {
        <div class="lp__basemap" role="radiogroup" aria-label="Map style">
          <button
            type="button"
            role="radio"
            [attr.aria-checked]="basemap() === 'street'"
            [class.is-on]="basemap() === 'street'"
            (click)="setBasemap('street')"
          >
            <mat-icon aria-hidden="true">map</mat-icon>
            Map
          </button>
          <button
            type="button"
            role="radio"
            [attr.aria-checked]="basemap() === 'satellite'"
            [class.is-on]="basemap() === 'satellite'"
            (click)="setBasemap('satellite')"
          >
            <mat-icon aria-hidden="true">satellite_alt</mat-icon>
            Satellite
          </button>
        </div>
      }
    </div>

    @if (loadError()) {
      <p class="lp__msg is-error" role="alert">
        The map could not be loaded. Type the coordinates instead.
      </p>
    } @else if (message()) {
      <p class="lp__msg" role="status">{{ message() }}</p>
    }
  `,
  styles: `
    app-location-picker {
      display: block;
    }
    app-location-picker .lp__bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px 12px;
      margin-bottom: 8px;
    }
    app-location-picker .lp__hint {
      margin: 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
    }
    app-location-picker .lp__actions {
      display: flex;
      gap: 6px;
    }
    app-location-picker .lp__frame {
      position: relative;
      height: 360px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      overflow: hidden;
      background: var(--mat-sys-surface-container);
      // Keeps the map's controls under the app's dialogs and menus.
      z-index: 0;
    }
    app-location-picker .lp__frame:fullscreen,
    app-location-picker .lp__frame.maplibregl-pseudo-fullscreen {
      border-radius: 0;
      border: 0;
    }
    app-location-picker .lp__map {
      position: absolute;
      inset: 0;
    }

    // Search, floating over the map.
    app-location-picker .lp__search {
      position: absolute;
      top: 10px;
      left: 10px;
      width: min(380px, calc(100% - 64px));
      z-index: 2;
    }
    app-location-picker .lp__field {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 44px;
      padding: 0 6px 0 12px;
      border-radius: 22px;
      background: var(--mat-sys-surface-container-lowest);
      box-shadow: var(--app-shadow-md, 0 2px 6px rgb(0 0 0 / 0.2));
      transition: box-shadow 150ms ease;

      &:focus-within {
        outline: 2px solid var(--mat-sys-primary);
        outline-offset: -2px;
      }
    }
    app-location-picker .lp__field-icon {
      color: var(--mat-sys-on-surface-variant);
      flex: none;
    }
    app-location-picker .lp__input {
      flex: 1;
      min-width: 0;
      height: 100%;
      border: 0;
      outline: 0;
      background: transparent;
      font: var(--mat-sys-body-large);
      color: var(--mat-sys-on-surface);

      &::placeholder {
        color: var(--mat-sys-on-surface-variant);
      }
    }
    app-location-picker .lp__spinner {
      margin: 0 7px;
    }
    app-location-picker .lp__icon-button {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border: 0;
      border-radius: 50%;
      background: none;
      color: var(--mat-sys-on-surface-variant);
      cursor: pointer;

      &:hover,
      &:focus-visible {
        background: var(--mat-sys-surface-container-high);
      }
      mat-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
      }
    }
    app-location-picker .lp__results {
      margin: 6px 0 0;
      padding: 6px 0;
      list-style: none;
      max-height: 260px;
      overflow-y: auto;
      border-radius: var(--app-radius-md);
      background: var(--mat-sys-surface-container-lowest);
      box-shadow: var(--app-shadow-md, 0 2px 6px rgb(0 0 0 / 0.2));

      li {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 8px 14px;
        cursor: pointer;
        outline: 0;

        &.is-active {
          background: var(--mat-sys-surface-container-high);
        }
        mat-icon {
          flex: none;
          margin-top: 1px;
          color: var(--mat-sys-on-surface-variant);
        }
      }
      .lp__empty {
        cursor: default;
        font: var(--mat-sys-body-medium);
        color: var(--mat-sys-on-surface-variant);
      }
    }
    app-location-picker .lp__place {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    app-location-picker .lp__place-name {
      font: var(--mat-sys-body-large);
      color: var(--mat-sys-on-surface);
    }
    app-location-picker .lp__place-detail {
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    // Map / Satellite switch, above the scale bar.
    app-location-picker .lp__basemap {
      position: absolute;
      left: 10px;
      bottom: 38px;
      z-index: 1;
      display: flex;
      padding: 3px;
      gap: 2px;
      border-radius: 18px;
      background: var(--mat-sys-surface-container-lowest);
      box-shadow: var(--app-shadow-md, 0 2px 6px rgb(0 0 0 / 0.2));

      button {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 30px;
        padding: 0 12px 0 8px;
        border: 0;
        border-radius: 15px;
        background: none;
        font: var(--mat-sys-label-large);
        color: var(--mat-sys-on-surface-variant);
        cursor: pointer;

        &.is-on {
          background: var(--mat-sys-secondary-container);
          color: var(--mat-sys-on-secondary-container);
        }
        &:focus-visible {
          outline: 2px solid var(--mat-sys-primary);
        }
        mat-icon {
          font-size: 18px;
          width: 18px;
          height: 18px;
        }
      }
    }

    app-location-picker .lp__msg {
      margin: 6px 0 0;
      font: var(--mat-sys-body-small);
      color: var(--mat-sys-on-surface-variant);

      &.is-error {
        color: var(--mat-sys-error);
      }
    }
    app-location-picker .lp__pin {
      cursor: grab;

      svg {
        display: block;
        fill: var(--mat-sys-primary);
        filter: drop-shadow(0 2px 2px rgb(0 0 0 / 0.35));
      }
    }
  `,
})
export class LocationPickerComponent {
  readonly latitude = input.required<AbstractControl>();
  readonly longitude = input.required<AbstractControl>();
  /** Optional radius in metres, drawn as a circle around the pin. */
  readonly radius = input<AbstractControl | null>(null);

  private readonly geolocation = inject(GeolocationService);
  private readonly places = inject(PlaceSearchService);
  private readonly loadLibrary = inject(MAP_LIBRARY_LOADER);
  private readonly frameElement = viewChild.required<ElementRef<HTMLElement>>('frame');
  private readonly mapElement = viewChild.required<ElementRef<HTMLElement>>('map');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  /** The point the controls hold, if valid. */
  protected readonly point = signal<MapPoint | null>(null);
  protected readonly ready = signal(false);
  /** The style and the location layers are loaded: the basemap can be switched. */
  protected readonly styleReady = signal(false);
  protected readonly basemap = signal<Basemap>('street');
  protected readonly locating = signal(false);
  protected readonly loadError = signal(false);
  protected readonly message = signal('');
  /** Disabled controls (a locked form): the map only shows the point. */
  protected readonly readOnly = signal(false);

  protected readonly listId = `lp-results-${nextId++}`;
  protected readonly query = signal('');
  protected readonly results = signal<PlaceResult[]>([]);
  protected readonly searching = signal(false);
  protected readonly searchError = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(-1);
  protected readonly activeId = computed(() =>
    this.open() && this.active() >= 0 ? `${this.listId}-${this.active()}` : null,
  );

  private readonly queries = new Subject<string>();
  private library?: MapLibrary;
  private map?: MapLibreMap;
  private marker?: Marker;
  private destroyed = false;
  private readonly cleanup: (() => void)[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.cleanup.forEach((fn) => fn());
      this.map?.remove();
    });
    this.queries
      .pipe(
        debounceTime(SEARCH_DELAY_MS),
        switchMap((query) => (query.length < MIN_QUERY ? of(null) : this.find(query))),
        takeUntilDestroyed(),
      )
      .subscribe((found) => {
        if (!found) return;
        this.searching.set(false);
        this.results.set(found.results);
        this.searchError.set(found.error);
        this.active.set(found.results.length ? 0 : -1);
        this.open.set(this.searchHasFocus());
      });
    afterNextRender(() => {
      this.readOnly.set(this.latitude().disabled || this.longitude().disabled);
      void this.init();
    });
  }

  protected async useMyLocation(): Promise<void> {
    this.locating.set(true);
    this.message.set('');
    const position = await this.geolocation.current();
    this.locating.set(false);
    if (this.destroyed) return;
    if (!position) {
      this.message.set(
        'Your location could not be read. Allow location access in the browser, or click the map.',
      );
      return;
    }
    this.pick(position.latitude, position.longitude);
    this.map?.flyTo({ center: [position.longitude, position.latitude], zoom: PIN_ZOOM });
    if (position.accuracyMeters > VAGUE_FIX_METERS) {
      this.message.set(
        `Located to within about ${Math.round(position.accuracyMeters)} m. Drag the pin onto the branch if it is off.`,
      );
    }
  }

  protected clear(): void {
    this.message.set('');
    this.write(null, null);
  }

  // ---- Search ---------------------------------------------------------------------------------

  protected onQuery(value: string): void {
    this.query.set(value);
    const query = value.trim();
    if (query.length < MIN_QUERY) {
      this.searching.set(false);
      this.results.set([]);
      this.open.set(false);
    } else {
      this.searching.set(true);
    }
    this.queries.next(query);
  }

  protected onSearchFocus(): void {
    if (this.results().length || this.searchError()) this.open.set(true);
  }

  protected onSearchFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (!next || !(event.currentTarget as HTMLElement).contains(next)) this.open.set(false);
  }

  protected onSearchKeydown(event: KeyboardEvent): void {
    const results = this.results();
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!results.length) return;
        event.preventDefault();
        if (!this.open()) {
          this.open.set(true);
          return;
        }
        const step = event.key === 'ArrowDown' ? 1 : -1;
        this.active.set((this.active() + step + results.length) % results.length);
        return;
      }
      case 'Enter':
        // Never submits the surrounding form: Enter picks the highlighted (or first) place.
        event.preventDefault();
        if (results.length) this.choose(results[Math.max(this.active(), 0)]);
        return;
      case 'Escape':
        if (this.open()) {
          // Closes the list, not the dialog around the form.
          event.preventDefault();
          event.stopPropagation();
          this.open.set(false);
        }
        return;
    }
  }

  protected clearSearch(): void {
    this.onQuery('');
    this.searchInput()?.nativeElement.focus();
  }

  protected choose(place: PlaceResult): void {
    this.open.set(false);
    this.query.set(place.name);
    this.pick(place.latitude, place.longitude);
    this.map?.flyTo({ center: [place.longitude, place.latitude], zoom: PIN_ZOOM });
    this.message.set(
      `Pinned "${place.name}". Check the pin and drag it onto the branch if it is off.`,
    );
  }

  private find(query: string): Observable<{ results: PlaceResult[]; error: string }> {
    const center = this.map?.getCenter();
    const near = center ? { latitude: center.lat, longitude: center.lng } : null;
    return new Observable((subscriber) => {
      const controller = new AbortController();
      this.places.search(query, near, controller.signal).then(
        (results) => {
          subscriber.next({ results, error: '' });
          subscriber.complete();
        },
        () => {
          if (controller.signal.aborted) return;
          subscriber.next({
            results: [],
            error: 'Search is unavailable right now. Click the map or type the coordinates.',
          });
          subscriber.complete();
        },
      );
      return () => controller.abort();
    });
  }

  private searchHasFocus(): boolean {
    const input = this.searchInput()?.nativeElement;
    return !!input && input.ownerDocument.activeElement === input;
  }

  // ---- Map ------------------------------------------------------------------------------------

  protected setBasemap(basemap: Basemap): void {
    this.basemap.set(basemap);
    this.map?.setLayoutProperty(
      'satellite',
      'visibility',
      basemap === 'satellite' ? 'visible' : 'none',
    );
  }

  /** Sets both controls from a point on the map. */
  private pick(latitude: number, longitude: number): void {
    this.message.set('');
    this.write(roundCoordinate(latitude), roundCoordinate(longitude));
  }

  private write(latitude: number | null, longitude: number | null): void {
    const lat = this.latitude();
    const lng = this.longitude();
    if (lat.disabled || lng.disabled) return;
    lat.setValue(latitude);
    lng.setValue(longitude);
    for (const control of [lat, lng]) {
      control.markAsDirty();
      control.markAsTouched();
    }
  }

  private async init(): Promise<void> {
    let lib: MapLibrary;
    let map: MapLibreMap;
    const element = this.mapElement().nativeElement;
    const start = this.current();
    try {
      lib = await this.loadLibrary();
      if (this.destroyed) return;
      map = new lib.Map({
        container: element,
        style: STREET_STYLE,
        center: start ? [start.longitude, start.latitude] : DEFAULT_CENTER,
        zoom: start ? PIN_ZOOM - 1 : DEFAULT_ZOOM,
        // The page scrolls past the map: Ctrl + scroll (two fingers on a phone) zooms it.
        cooperativeGestures: true,
        attributionControl: { compact: true },
        // A flat, north-up map: turning it only gets in the way of placing a pin.
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        maxPitch: 0,
      });
    } catch {
      // No network for the library, or no WebGL in this browser.
      if (!this.destroyed) this.loadError.set(true);
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(
      new lib.FullscreenControl({ container: this.frameElement().nativeElement }),
      'top-right',
    );
    map.addControl(new lib.ScaleControl({ unit: 'metric' }), 'bottom-left');
    map.on('click', (event) => {
      const at = event.lngLat.wrap();
      this.pick(at.lat, at.lng);
      // A click from far out lands roughly: zoom in so the pin can be placed exactly.
      if (map.getZoom() < PIN_ZOOM - 2) map.easeTo({ center: at, zoom: PIN_ZOOM - 1 });
    });
    map.on('error', () => {
      // Tile hiccups later on are not worth a message; a style that never loads is.
      if (!this.styleReady() && !this.destroyed) {
        this.message.set(
          'The map tiles could not be loaded. Search and the coordinate fields still work.',
        );
      }
    });
    map.on('load', () => this.addLayers(map));
    this.library = lib;
    this.map = map;

    if (typeof ResizeObserver !== 'undefined') {
      // The map measures its box once; a dialog opening or the layout reflowing changes it.
      const observer = new ResizeObserver(() => map.resize());
      observer.observe(element);
      this.cleanup.push(() => observer.disconnect());
    }
    const sub = merge(
      this.latitude().valueChanges,
      this.longitude().valueChanges,
      this.radius()?.valueChanges ?? EMPTY,
    ).subscribe(() => this.render());
    this.cleanup.push(() => sub.unsubscribe());

    this.render();
    this.ready.set(true);
  }

  /** Satellite imagery under the labels, and the radius circle on top. */
  private addLayers(map: MapLibreMap): void {
    if (this.destroyed) return;
    const firstLabel = map.getStyle().layers?.find((layer) => layer.type === 'symbol')?.id;
    map.addSource('satellite', {
      type: 'raster',
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: SATELLITE_ATTRIBUTION,
    });
    map.addLayer(
      {
        id: 'satellite',
        type: 'raster',
        source: 'satellite',
        layout: { visibility: this.basemap() === 'satellite' ? 'visible' : 'none' },
      },
      firstLabel,
    );
    const color = this.themeColor();
    map.addSource('radius', { type: 'geojson', data: EMPTY_SHAPE });
    map.addLayer({
      id: 'radius-fill',
      type: 'fill',
      source: 'radius',
      paint: { 'fill-color': color, 'fill-opacity': 0.14 },
    });
    map.addLayer({
      id: 'radius-line',
      type: 'line',
      source: 'radius',
      paint: { 'line-color': color, 'line-width': 2 },
    });
    this.styleReady.set(true);
    const ring = this.render();
    if (ring) map.fitBounds(boundsOf(ring), { padding: 32, maxZoom: PIN_ZOOM, duration: 0 });
  }

  /** The theme's primary colour as plain CSS (MapLibre cannot read custom properties). */
  private themeColor(): string {
    const probe = document.createElement('span');
    probe.style.color = 'var(--mat-sys-primary)';
    this.frameElement().nativeElement.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color || '#3f51b5';
  }

  private current(): MapPoint | null {
    return readPoint(this.latitude().value, this.longitude().value);
  }

  private radiusMeters(): number | null {
    const value = this.radius()?.value;
    if (blank(value)) return null;
    const meters = Number(value);
    return Number.isFinite(meters) && meters > 0 ? meters : null;
  }

  /** Moves the pin and the circle to what the controls hold; returns the circle drawn, if any. */
  private render(): LngLatPair[] | null {
    const { library: lib, map } = this;
    if (!lib || !map) return null;
    const point = this.current();
    this.point.set(point);
    const radius = map.getSource('radius') as GeoJSONSource | undefined;
    if (!point) {
      this.marker?.remove();
      this.marker = undefined;
      radius?.setData(EMPTY_SHAPE);
      return null;
    }
    const at: LngLatPair = [point.longitude, point.latitude];
    if (this.marker) {
      this.marker.setLngLat(at);
    } else {
      const pin = document.createElement('div');
      pin.className = 'lp__pin';
      pin.innerHTML = PIN_SVG;
      pin.title = this.readOnly() ? 'Branch location' : 'Branch location (drag to move)';
      const marker = new lib.Marker({ element: pin, anchor: 'bottom', draggable: !this.readOnly() })
        .setLngLat(at)
        .addTo(map);
      marker.on('dragend', () => {
        const moved = marker.getLngLat().wrap();
        this.pick(moved.lat, moved.lng);
      });
      this.marker = marker;
    }

    const meters = this.radiusMeters();
    const ring = meters === null ? null : circleRing(point.latitude, point.longitude, meters);
    radius?.setData(
      ring
        ? {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Polygon', coordinates: [ring] },
          }
        : EMPTY_SHAPE,
    );

    if (!map.getBounds().contains(at)) map.panTo(at);
    return ring;
  }
}
