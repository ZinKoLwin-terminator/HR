import {
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import type { Circle, LatLngTuple, Map as LeafletMap, Marker } from 'leaflet';
import { EMPTY, merge } from 'rxjs';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { Leaflet, loadLeaflet } from './leaflet-loader';

/** Where the map opens when no point is set yet: Myanmar, the sample data's country. */
const DEFAULT_CENTER: LatLngTuple = [19.75, 96.1];
const DEFAULT_ZOOM = 5;
/** Close enough to pick out a building. */
const PIN_ZOOM = 17;
/** A fix this vague is worth a nudge to check the pin. */
const VAGUE_FIX_METERS = 50;
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
/** Material "location_on", tip at the bottom centre. */
const PIN_SVG =
  '<svg viewBox="0 0 24 24" width="32" height="32" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';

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

/**
 * A map that edits a latitude and a longitude control: click the map or drag the pin to set
 * them, or use the browser's position. Typing in the controls moves the pin. An optional radius
 * control (metres) is drawn as a circle around the pin.
 *
 * Tiles come from OpenStreetMap, so the map needs internet access; the controls keep working
 * without it.
 */
@Component({
  selector: 'app-location-picker',
  imports: [MatButtonModule, MatIconModule],
  // Leaflet builds the pin and the circle outside Angular's view, so the styles are global
  // (every selector is scoped under the component's tag).
  encapsulation: ViewEncapsulation.None,
  template: `
    <div class="lp__bar">
      <p class="lp__hint">
        Click the map or drag the pin to set the coordinates, or type them above.
      </p>
      <div class="lp__actions">
        <button
          mat-stroked-button
          type="button"
          (click)="useMyLocation()"
          [disabled]="locating() || !ready()"
        >
          <mat-icon>my_location</mat-icon>
          {{ locating() ? 'Locating…' : 'Use my location' }}
        </button>
        @if (point()) {
          <button mat-button type="button" (click)="clear()">
            <mat-icon>close</mat-icon>
            Clear
          </button>
        }
      </div>
    </div>
    <div #map class="lp__map" role="region" aria-label="Map of the branch location"></div>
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
    app-location-picker .lp__map {
      height: 300px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--app-radius-md);
      overflow: hidden;
      // Keeps Leaflet's controls under the app's dialogs and menus.
      position: relative;
      z-index: 0;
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
      background: none;
      border: 0;

      svg {
        display: block;
        fill: var(--mat-sys-primary);
        filter: drop-shadow(0 1px 1px rgb(0 0 0 / 0.4));
      }
    }
    app-location-picker .lp__circle {
      stroke: var(--mat-sys-primary);
      fill: var(--mat-sys-primary);
      fill-opacity: 0.12;
    }
  `,
})
export class LocationPickerComponent {
  readonly latitude = input.required<AbstractControl>();
  readonly longitude = input.required<AbstractControl>();
  /** Optional radius in metres, drawn as a circle around the pin. */
  readonly radius = input<AbstractControl | null>(null);

  private readonly geolocation = inject(GeolocationService);
  private readonly mapElement = viewChild.required<ElementRef<HTMLElement>>('map');

  /** The point the controls hold, if valid. */
  protected readonly point = signal<MapPoint | null>(null);
  protected readonly ready = signal(false);
  protected readonly locating = signal(false);
  protected readonly loadError = signal(false);
  protected readonly message = signal('');

  private leaflet?: Leaflet;
  private map?: LeafletMap;
  private marker?: Marker;
  private circle?: Circle;
  private destroyed = false;
  private readonly cleanup: (() => void)[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.cleanup.forEach((fn) => fn());
      this.map?.remove();
    });
    afterNextRender(() => void this.init());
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
    this.map?.setView([position.latitude, position.longitude], PIN_ZOOM);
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
    let L: Leaflet;
    try {
      L = await loadLeaflet();
    } catch {
      this.loadError.set(true);
      return;
    }
    if (this.destroyed) return;
    const element = this.mapElement().nativeElement;
    const start = this.current();
    const map = L.map(element, {
      center: start ? [start.latitude, start.longitude] : DEFAULT_CENTER,
      zoom: start ? PIN_ZOOM - 1 : DEFAULT_ZOOM,
      // The page scrolls past the map: zoom with the buttons, a double click or a pinch.
      scrollWheelZoom: false,
    });
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    map.on('click', (event) => {
      const at = event.latlng.wrap();
      this.pick(at.lat, at.lng);
      // A click from far out lands roughly: zoom in so the pin can be placed exactly.
      if (map.getZoom() < PIN_ZOOM - 2) map.setView(at, PIN_ZOOM - 1);
    });
    this.leaflet = L;
    this.map = map;

    if (typeof ResizeObserver !== 'undefined') {
      // The map measures its box once; a dialog opening or the layout reflowing changes it.
      const observer = new ResizeObserver(() => map.invalidateSize());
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
    if (this.circle) {
      map.fitBounds(this.circle.getBounds(), { padding: [24, 24], maxZoom: PIN_ZOOM });
    }
    this.ready.set(true);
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

  /** Moves the pin and the circle to what the controls hold. */
  private render(): void {
    const { leaflet: L, map } = this;
    if (!L || !map) return;
    const point = this.current();
    this.point.set(point);
    if (!point) {
      this.marker?.remove();
      this.circle?.remove();
      this.marker = this.circle = undefined;
      return;
    }
    const at: LatLngTuple = [point.latitude, point.longitude];
    if (this.marker) {
      this.marker.setLatLng(at);
    } else {
      const marker = L.marker(at, {
        draggable: !this.latitude().disabled,
        title: 'Branch location (drag to move)',
        alt: 'Branch location',
        icon: L.divIcon({
          className: 'lp__pin',
          html: PIN_SVG,
          iconSize: [32, 32],
          iconAnchor: [16, 30],
        }),
      }).addTo(map);
      marker.on('dragend', () => {
        const moved = marker.getLatLng().wrap();
        this.pick(moved.lat, moved.lng);
      });
      this.marker = marker;
    }

    const radius = this.radiusMeters();
    if (radius === null) {
      this.circle?.remove();
      this.circle = undefined;
    } else if (this.circle) {
      this.circle.setLatLng(at).setRadius(radius);
    } else {
      this.circle = L.circle(at, { radius, className: 'lp__circle', interactive: false }).addTo(
        map,
      );
    }

    if (!map.getBounds().contains(at)) map.panTo(at);
  }
}
