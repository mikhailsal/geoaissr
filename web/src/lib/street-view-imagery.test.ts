import { expect, mock, test } from 'bun:test';
import * as timing from '../../../shared/round-timing';
import { sdkCamera } from './camera-geometry';

// Resolve the canvas observer's Vite alias to the real constants under Bun.
await mock.module('$shared/round-timing', () => timing);
const { matchesCamera } = await import('./street-view-imagery');

test('imagery accepts wrapped POV and scale at the same angular boundary as readiness', () => {
  const requested = { heading: 0, pitch: -5, horizontalFov: 90 };
  const { pov, zoom } = sdkCamera(requested);
  const viewer = {
    getPov: () => ({ heading: 359.9, pitch: -4.9 }),
    getZoom: () => sdkCamera({ ...requested, horizontalFov: 89.9 }).zoom,
    setPov() {},
    setZoom() {},
  };
  expect(matchesCamera(viewer, pov, zoom)).toBe(true);
  viewer.getPov = () => ({ heading: 359.89, pitch: -5 });
  expect(matchesCamera(viewer, pov, zoom)).toBe(false);
  viewer.getPov = () => pov;
  viewer.getZoom = () => 0.0009; // Less than 0.001 zoom, but over 0.1° off a 180° opening.
  expect(matchesCamera(viewer, pov, 0)).toBe(false);
});
