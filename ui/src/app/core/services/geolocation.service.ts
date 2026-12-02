import { DOCUMENT, Injectable, inject } from '@angular/core';
import { PunchPosition } from '../models/attendance.models';

/** Indoors a fix can take for ever; a punch must not wait that long. */
const TIMEOUT_MS = 10_000;

/** The browser's position. Never decides whether it is acceptable: that is the server's rule. */
@Injectable({ providedIn: 'root' })
export class GeolocationService {
  private readonly geolocation = inject(DOCUMENT).defaultView?.navigator.geolocation;

  /** The current position, or null when it is refused, unavailable or too slow. */
  current(): Promise<PunchPosition | null> {
    const geolocation = this.geolocation;
    if (!geolocation) return Promise.resolve(null);
    return new Promise((resolve) =>
      geolocation.getCurrentPosition(
        ({ coords }) =>
          resolve({
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracyMeters: coords.accuracy,
          }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: TIMEOUT_MS, maximumAge: 0 },
      ),
    );
  }
}
