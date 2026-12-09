import type { LatLng } from '../../../shared/score';
import { clampLat, wrapLng, type MapCamera } from './fake-canvas';

export function fitTrailCamera(
  points: readonly LatLng[],
  width: number,
  height: number,
): MapCamera {
  if (points.length === 0) return { centerLat: 20, centerLng: 10, zoom: 1.4 };
  const longitudes = points.map(({ lng }) => wrapLng(lng)).sort((a, b) => a - b);
  const latitudes = points.map(({ lat }) => lat);
  const minLat = Math.min(...latitudes);
  const maxLat = Math.max(...latitudes);
  // Fit the shortest longitude interval containing every point, including trails over ±180°.
  let gap = 0;
  let first = 0;
  for (const [i, lng] of longitudes.entries()) {
    const next = longitudes[i + 1] ?? (longitudes[0] ?? 0) + 360;
    if (next - lng <= gap) continue;
    gap = next - lng;
    first = next;
  }
  const spanLng = 360 - gap;
  const zoomLng = Math.log2((360 * 0.8) / Math.max(12, spanLng)) + 1;
  const zoomLat = Math.log2((360 * 0.75 * height) / (width * Math.max(10, maxLat - minLat))) + 1;
  return {
    centerLat: clampLat((minLat + maxLat) / 2),
    centerLng: wrapLng(first + spanLng / 2),
    // A wide, shallow replay can need zoom below 1 to fit its latitude span.
    zoom: Math.min(6, zoomLng, zoomLat),
  };
}
