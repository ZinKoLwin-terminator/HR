import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { LocationPickerComponent, readPoint, roundCoordinate } from './location-picker.component';
import { MAP_LIBRARY_LOADER, MapLibrary } from './map-library';
import { PlaceResult, PlaceSearchService } from './place-search.service';

type Handler = (event?: unknown) => void;
type LngLat = [number, number];

/** Enough of a MapLibre marker for the picker: it lives in the map's container. */
class FakeMarker {
  static all: FakeMarker[] = [];
  at: LngLat = [0, 0];
  private readonly handlers = new Map<string, Handler>();
  constructor(readonly options: { element: HTMLElement; draggable?: boolean }) {
    FakeMarker.all.push(this);
  }
  setLngLat(at: LngLat) {
    this.at = at;
    return this;
  }
  getLngLat() {
    return { wrap: () => ({ lng: this.at[0], lat: this.at[1] }) };
  }
  addTo(map: FakeMap) {
    map.container.appendChild(this.options.element);
    return this;
  }
  remove() {
    this.options.element.remove();
  }
  on(event: string, handler: Handler) {
    this.handlers.set(event, handler);
    return this;
  }
  /** Drops the pin somewhere else, as a drag would. */
  dragTo(lat: number, lng: number) {
    this.at = [lng, lat];
    this.handlers.get('dragend')?.();
  }
}

/** Enough of a MapLibre map for the picker. The style "loads" on the next tick. */
class FakeMap {
  static last: FakeMap;
  readonly container: HTMLElement;
  readonly handlers = new Map<string, Handler>();
  readonly sources = new Map<string, { data: unknown; setData(data: unknown): void }>();
  readonly layout: Record<string, string> = {};
  readonly flights: { center: LngLat; zoom: number }[] = [];
  readonly touchZoomRotate = { disableRotation: () => undefined };
  center = { lat: 16.8, lng: 96.15 };
  constructor(readonly options: { container: HTMLElement; cooperativeGestures?: boolean }) {
    this.container = options.container;
    FakeMap.last = this;
    setTimeout(() => this.handlers.get('load')?.());
  }
  on(event: string, handler: Handler) {
    this.handlers.set(event, handler);
    return this;
  }
  addControl() {
    return this;
  }
  getStyle() {
    return {
      layers: [
        { id: 'water', type: 'fill' },
        { id: 'label', type: 'symbol' },
      ],
    };
  }
  addSource(id: string, spec: { data?: unknown }) {
    const source = {
      data: spec.data,
      setData(data: unknown) {
        source.data = data;
      },
    };
    this.sources.set(id, source);
  }
  getSource(id: string) {
    return this.sources.get(id);
  }
  addLayer(layer: { id: string; layout?: { visibility?: string } }) {
    if (layer.layout?.visibility) this.layout[layer.id] = layer.layout.visibility;
  }
  setLayoutProperty(layer: string, _name: string, value: string) {
    this.layout[layer] = value;
  }
  getCenter() {
    return this.center;
  }
  getZoom() {
    return 16;
  }
  getBounds() {
    return { contains: () => true };
  }
  flyTo(options: { center: LngLat; zoom: number }) {
    this.flights.push(options);
  }
  // Camera moves and teardown have nothing to show in a test.
  readonly easeTo = vi.fn();
  readonly panTo = vi.fn();
  readonly fitBounds = vi.fn();
  readonly resize = vi.fn();
  readonly remove = vi.fn();
  /** A click on the map at a point. */
  click(lat: number, lng: number) {
    this.handlers.get('click')?.({ lngLat: { wrap: () => ({ lat, lng }) } });
  }
}

class FakeControl {}
const fakeLibrary = {
  Map: FakeMap,
  Marker: FakeMarker,
  NavigationControl: FakeControl,
  FullscreenControl: FakeControl,
  ScaleControl: FakeControl,
} as unknown as MapLibrary;

@Component({
  imports: [LocationPickerComponent],
  template: `<app-location-picker [latitude]="lat" [longitude]="lng" [radius]="radius" />`,
})
class HostComponent {
  readonly lat = new FormControl<number | null>(null);
  readonly lng = new FormControl<number | null>(null);
  readonly radius = new FormControl<number | null>(150);
}

const position = vi.fn();
const search = vi.fn<PlaceSearchService['search']>();
const SULE: PlaceResult = {
  name: 'Sule Pagoda',
  detail: 'Sule Pagoda Road, Yangon, Myanmar',
  latitude: 16.774829,
  longitude: 96.158697,
};

async function render(options: { disabled?: boolean; loader?: () => Promise<MapLibrary> } = {}) {
  TestBed.configureTestingModule({
    providers: [
      { provide: GeolocationService, useValue: { current: position } },
      { provide: PlaceSearchService, useValue: { search } },
      { provide: MAP_LIBRARY_LOADER, useValue: options.loader ?? (async () => fakeLibrary) },
    ],
  });
  const fixture = TestBed.createComponent(HostComponent);
  const host = fixture.componentInstance;
  if (options.disabled) {
    host.lat.setValue(16.8);
    host.lng.setValue(96.15);
    host.lat.disable();
    host.lng.disable();
  }
  const el = fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  const locate = () => button('my location')!;
  const input = () => el.querySelector<HTMLInputElement>('.lp__input');
  const type = async (text: string) => {
    input()!.value = text;
    input()!.dispatchEvent(new Event('input'));
    input()!.focus();
    await fixture.whenStable();
  };
  const key = (name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, cancelable: true, bubbles: true });
    input()!.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  // The library is loaded after the first render, and the style a tick later: wait for both.
  if (!options.loader) {
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(el.querySelector('.lp__basemap')).not.toBeNull();
    });
  }
  return { fixture, host, el, locate, button, input, type, key };
}

describe('readPoint', () => {
  it('needs both coordinates, as numbers within range', () => {
    expect(readPoint(16.8, 96.15)).toEqual({ latitude: 16.8, longitude: 96.15 });
    expect(readPoint('16.8', '96.15')).toEqual({ latitude: 16.8, longitude: 96.15 });
    expect(readPoint(16.8, null)).toBeNull();
    expect(readPoint('', 96.15)).toBeNull();
    expect(readPoint(91, 96.15)).toBeNull();
    expect(readPoint(16.8, -181)).toBeNull();
    expect(readPoint('abc', 96.15)).toBeNull();
  });

  it('rounds to six decimals', () => {
    expect(roundCoordinate(16.123456789)).toBe(16.123457);
    expect(roundCoordinate(-96.0000004)).toBe(-96);
  });
});

describe('LocationPickerComponent', () => {
  afterEach(() => {
    position.mockReset();
    search.mockReset();
    FakeMarker.all = [];
  });

  it('opens a flat map that only zooms with Ctrl + scroll', async () => {
    await render();
    expect(FakeMap.last.options.cooperativeGestures).toBe(true);
  });

  it('sets both coordinates from the browser position and flies there', async () => {
    position.mockResolvedValue({ latitude: 16.8409123456, longitude: 96.1735, accuracyMeters: 12 });
    const { fixture, host, locate } = await render();

    locate().click();
    await fixture.whenStable();

    expect(host.lat.value).toBe(16.840912);
    expect(host.lng.value).toBe(96.1735);
    expect(host.lat.dirty && host.lng.dirty).toBe(true);
    expect(FakeMap.last.flights.at(-1)).toEqual({ center: [96.1735, 16.8409123456], zoom: 17 });
  });

  it('explains when the position cannot be read, and leaves the coordinates alone', async () => {
    position.mockResolvedValue(null);
    const { fixture, host, el, locate } = await render();

    locate().click();
    await fixture.whenStable();

    expect(host.lat.value).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'Your location could not be read',
    );
  });

  it('sets the coordinates from a click on the map and from dragging the pin', async () => {
    const { fixture, host } = await render();

    FakeMap.last.click(16.7766669, 96.1588881);
    await fixture.whenStable();
    expect([host.lat.value, host.lng.value]).toEqual([16.776667, 96.158888]);

    FakeMarker.all[0].dragTo(16.78, 96.16);
    await fixture.whenStable();
    expect([host.lat.value, host.lng.value]).toEqual([16.78, 96.16]);
  });

  it('pins typed coordinates, draws the radius and clears both', async () => {
    const { fixture, host, el, button } = await render();
    expect(el.querySelector('.lp__pin')).toBeNull();

    host.lat.setValue(16.84);
    host.lng.setValue(96.17);
    await fixture.whenStable();
    expect(el.querySelector('.lp__pin')).not.toBeNull();
    const circle = FakeMap.last.getSource('radius')!.data as {
      geometry: { coordinates: number[][][] };
    };
    expect(circle.geometry.coordinates[0]).toHaveLength(65);

    button('Clear')!.click();
    await fixture.whenStable();
    expect(host.lat.value).toBeNull();
    expect(host.lng.value).toBeNull();
    expect(el.querySelector('.lp__pin')).toBeNull();
    expect(FakeMap.last.getSource('radius')!.data).toEqual({
      type: 'FeatureCollection',
      features: [],
    });
  });

  it('switches between the street map and satellite imagery', async () => {
    const { fixture, button } = await render();
    expect(FakeMap.last.layout['satellite']).toBe('none');

    button('Satellite')!.click();
    await fixture.whenStable();
    expect(FakeMap.last.layout['satellite']).toBe('visible');
    expect(button('Satellite')!.getAttribute('aria-checked')).toBe('true');

    button('Map')!.click();
    await fixture.whenStable();
    expect(FakeMap.last.layout['satellite']).toBe('none');
  });

  describe('search', () => {
    it('lists places near the map centre and pins the one chosen', async () => {
      search.mockResolvedValue([SULE, { ...SULE, name: 'Sule Square', detail: 'Yangon' }]);
      const { fixture, host, el, type, key } = await render();

      await type('Sule');
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(el.querySelectorAll('[role="option"]')).toHaveLength(2);
      });
      expect(search).toHaveBeenCalledWith(
        'Sule',
        { latitude: 16.8, longitude: 96.15 },
        expect.any(AbortSignal),
      );
      expect(el.querySelector('[role="option"]')?.textContent).toContain(SULE.detail);

      const enter = key('Enter');
      await fixture.whenStable();

      expect(enter.defaultPrevented).toBe(true);
      expect([host.lat.value, host.lng.value]).toEqual([SULE.latitude, SULE.longitude]);
      expect(FakeMap.last.flights.at(-1)).toEqual({
        center: [SULE.longitude, SULE.latitude],
        zoom: 17,
      });
      expect(el.querySelector('[role="listbox"]')).toBeNull();
      expect(el.querySelector('[role="status"]')?.textContent).toContain('Pinned "Sule Pagoda"');
    });

    it('moves through the places with the arrow keys and picks one with a click', async () => {
      const square = { ...SULE, name: 'Sule Square', latitude: 16.775, longitude: 96.159 };
      search.mockResolvedValue([SULE, square]);
      const { fixture, host, el, type, key, input } = await render();

      await type('Sule');
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(el.querySelectorAll('[role="option"]')).toHaveLength(2);
      });
      key('ArrowDown');
      expect(input()!.getAttribute('aria-activedescendant')).toMatch(/-1$/);

      el.querySelectorAll<HTMLElement>('[role="option"]')[1].click();
      await fixture.whenStable();
      expect([host.lat.value, host.lng.value]).toEqual([16.775, 96.159]);
    });

    it('waits for three characters before searching', async () => {
      const { fixture, type } = await render();

      await type('Su');
      await new Promise((resolve) => setTimeout(resolve, 400));
      await fixture.whenStable();

      expect(search).not.toHaveBeenCalled();
    });

    it('says so when nothing is found or the search service fails', async () => {
      search.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
      const { fixture, el, type } = await render();

      await type('Nowhere at all');
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(el.querySelector('.lp__empty')?.textContent).toContain('No places found');
      });

      await type('Somewhere else');
      await vi.waitFor(async () => {
        await fixture.whenStable();
        expect(el.querySelector('.lp__empty')?.textContent).toContain('Search is unavailable');
      });
    });
  });

  it('only shows the point when the coordinates are locked', async () => {
    const { el, host } = await render({ disabled: true });

    expect(el.querySelector('.lp__input')).toBeNull();
    expect(FakeMarker.all[0].options.draggable).toBe(false);

    FakeMap.last.click(10, 10);
    expect([host.lat.value, host.lng.value]).toEqual([16.8, 96.15]);
  });

  it('asks for typed coordinates when the map cannot be loaded', async () => {
    const { fixture, el } = await render({
      loader: () => Promise.reject(new Error('no WebGL')),
    });

    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(el.querySelector('[role="alert"]')?.textContent).toContain(
        'The map could not be loaded',
      );
    });
  });
});
