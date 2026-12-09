import { expect, test } from 'bun:test';
import { projectToScreen } from './fake-canvas';
import { fitTrailCamera } from './trail-camera';

const points = [
  { lat: -60, lng: 170 },
  { lat: 60, lng: -170 },
  { lat: 0, lng: 178 },
];

for (const [width, height] of [
  [1000, 285],
  [375, 285],
] as const) {
  test(`fits all replay points across the date line at ${width} × ${height}`, () => {
    const camera = fitTrailCamera(points, width, height);
    expect(Math.abs(camera.centerLng)).toBe(180);
    for (const { lat, lng } of points) {
      const { x, y } = projectToScreen(lat, lng, camera, width, height);
      // The map needs room for the largest pin, not just its center.
      expect(x).toBeGreaterThan(15);
      expect(x).toBeLessThan(width - 15);
      expect(y).toBeGreaterThan(15);
      expect(y).toBeLessThan(height - 15);
    }
  });
}
