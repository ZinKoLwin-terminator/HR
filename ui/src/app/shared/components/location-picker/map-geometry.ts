/** Mean Earth radius in metres (IUGG). */
const EARTH_RADIUS_METERS = 6_371_008.8;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** A [longitude, latitude] pair, the order GeoJSON and MapLibre use. */
export type LngLatPair = [number, number];

/** The point `meters` away from a start point in the direction `bearingDegrees` (0 = north). */
export function destination(
  latitude: number,
  longitude: number,
  meters: number,
  bearingDegrees: number,
): LngLatPair {
  const angular = meters / EARTH_RADIUS_METERS;
  const bearing = toRadians(bearingDegrees);
  const lat1 = toRadians(latitude);
  const lng1 = toRadians(longitude);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return [toDegrees(lng2), toDegrees(lat2)];
}

/** A closed ring approximating a circle on the ground: MapLibre draws no circles itself. */
export function circleRing(
  latitude: number,
  longitude: number,
  meters: number,
  steps = 64,
): LngLatPair[] {
  const ring: LngLatPair[] = [];
  for (let i = 0; i < steps; i++) {
    ring.push(destination(latitude, longitude, meters, (i * 360) / steps));
  }
  ring.push(ring[0]);
  return ring;
}

/** The south-west and north-east corners around a set of points. */
export function boundsOf(points: readonly LngLatPair[]): [LngLatPair, LngLatPair] {
  const lngs = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}
