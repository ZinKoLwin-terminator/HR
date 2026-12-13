import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { GeolocationService } from '../../../core/services/geolocation.service';
import { LocationPickerComponent, readPoint, roundCoordinate } from './location-picker.component';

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

async function render() {
  TestBed.configureTestingModule({
    providers: [{ provide: GeolocationService, useValue: { current: position } }],
  });
  const fixture = TestBed.createComponent(HostComponent);
  const el = fixture.nativeElement as HTMLElement;
  const locate = () =>
    [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('my location'))!;
  // Leaflet is loaded after the first render: wait until the map is ready.
  await vi.waitFor(async () => {
    await fixture.whenStable();
    expect(locate().disabled).toBe(false);
  });
  return { fixture, host: fixture.componentInstance, el, locate };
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
  afterEach(() => position.mockReset());

  it('sets both coordinates from the browser position', async () => {
    position.mockResolvedValue({ latitude: 16.8409123456, longitude: 96.1735, accuracyMeters: 12 });
    const { fixture, host, locate } = await render();

    locate().click();
    await fixture.whenStable();

    expect(host.lat.value).toBe(16.840912);
    expect(host.lng.value).toBe(96.1735);
    expect(host.lat.dirty && host.lng.dirty).toBe(true);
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

  it('pins typed coordinates and clears them', async () => {
    const { fixture, host, el } = await render();
    expect(el.querySelector('.lp__pin')).toBeNull();

    host.lat.setValue(16.84);
    host.lng.setValue(96.17);
    await fixture.whenStable();
    expect(el.querySelector('.lp__pin')).not.toBeNull();
    expect(el.querySelector('.lp__circle')).not.toBeNull();

    const clear = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Clear'))!;
    clear.click();
    await fixture.whenStable();
    expect(host.lat.value).toBeNull();
    expect(host.lng.value).toBeNull();
    expect(el.querySelector('.lp__pin')).toBeNull();
  });
});
