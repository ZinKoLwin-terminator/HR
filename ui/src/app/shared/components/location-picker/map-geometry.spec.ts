import { boundsOf, circleRing, destination } from './map-geometry';

/** Great-circle distance in metres (haversine), to check the ring independently. */
function distance(a: [number, number], b: [number, number]): number {
  const r = 6_371_008.8;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

describe('map geometry', () => {
  it('goes north by the given distance', () => {
    const [lng, lat] = destination(16.8, 96.15, 1000, 0);
    expect(lng).toBeCloseTo(96.15, 9);
    expect(lat).toBeCloseTo(16.808993, 5);
  });

  it('draws a closed ring whose points all sit on the radius', () => {
    const ring = circleRing(16.8, 96.15, 150);

    expect(ring).toHaveLength(65);
    expect(ring[64]).toEqual(ring[0]);
    for (const point of ring) {
      expect(distance([96.15, 16.8], point)).toBeCloseTo(150, 3);
    }
  });

  it('finds the corners around the points', () => {
    expect(
      boundsOf([
        [96.1, 16.9],
        [96.3, 16.7],
        [96.2, 16.8],
      ]),
    ).toEqual([
      [96.1, 16.7],
      [96.3, 16.9],
    ]);
  });
});
