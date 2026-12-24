import { expect, test } from 'bun:test';
import type { Opening } from '$shared/dejavu';
import {
  atOpening,
  fixedCameraLock,
  requiresLockedViewer,
  restoreOpening,
  sdkCamera,
} from './camera-geometry';
import { renderFakePanoCanvas } from './fake-canvas';
import { requestedOpening } from './opening-view';

const fixed = { heading: 137, pitch: 0, horizontalFov: 90 };
const wide = { heading: 0, pitch: 0, horizontalFov: 180 };

function viewerStub() {
  let id = 'same';
  let pov = { heading: 270, pitch: 15 };
  let zoom = 3;
  return {
    changed: () => {},
    getPano: () => id,
    getPov: () => pov,
    getZoom: () => zoom,
    getStatus: () => 'OK' as const,
    setPano(value: string) {
      id = value;
      this.changed();
    },
    setPov(value: google.maps.StreetViewPov) {
      pov = value;
      this.changed();
    },
    setZoom(value: number) {
      zoom = value;
      this.changed();
    },
  };
}

test('interactive reset after preload or another generation restores scale, not the last turn', () => {
  const viewer = viewerStub();
  restoreOpening(viewer, fixed);
  expect(viewer.getPov()).toEqual({ heading: 137, pitch: 0 });
  expect(viewer.getZoom()).toBe(1);
  viewer.setPov({ heading: 300, pitch: 0 });
  expect(atOpening(viewer, fixed)).toBe(false);
  restoreOpening(viewer, fixed);
  expect(atOpening(viewer, fixed)).toBe(true);
  viewer.setZoom(2);
  expect(viewer.getZoom()).toBe(2);
  restoreOpening(viewer, wide);
  expect(viewer.getPov()).toEqual({ heading: 0, pitch: 0 });
  expect(viewer.getZoom()).toBe(0);
});

test('fixed replay corrects SDK navigation, zoom and rotation even on synchronous events', () => {
  const viewer = viewerStub();
  expect(requiresLockedViewer(fixed)).toBe(false);
  for (const opening of [wide, { ...fixed, pitch: -5 }, { ...fixed, horizontalFov: 123.4 }]) {
    expect(requiresLockedViewer(opening)).toBe(true);
    viewer.changed = fixedCameraLock(viewer, 'same', opening);
    viewer.setPano('neighbour');
    viewer.setPov({ heading: 45, pitch: 12 });
    viewer.setZoom(3);
    expect(viewer.getPano()).toBe('same');
    expect(viewer.getPov()).toEqual({ heading: opening.heading, pitch: opening.pitch });
    expect(180 / 2 ** viewer.getZoom()).toBeCloseTo(opening.horizontalFov, 2);
  }
});

test('readback compares wrapped angles and horizontal degrees, not SDK zoom tolerance', () => {
  const viewer = viewerStub();
  restoreOpening(viewer, wide);
  viewer.setPov({ heading: 359.95, pitch: 0.05 });
  expect(atOpening(viewer, wide)).toBe(true);
  viewer.setPov({ heading: 0.1, pitch: 0.1 });
  expect(atOpening(viewer, wide)).toBe(true);
  viewer.setPov({ heading: 359.88, pitch: 0 });
  expect(atOpening(viewer, wide)).toBe(false);
  viewer.setPov({ heading: 0, pitch: 0.11 });
  expect(atOpening(viewer, wide)).toBe(false);
  viewer.setPov({ heading: 0, pitch: 0 });
  viewer.setZoom(sdkCamera({ ...wide, horizontalFov: 179.8 }).zoom);
  expect(atOpening(viewer, wide)).toBe(false);
});

test('opening report keeps human geometry across Blink and ignores the narrower bot JPEG', () => {
  const identity = { matchId: 'same', gen: 8, roundNumber: 1 };
  const camera = { ...identity, viewerId: 'human', fakeMode: true };
  const active = {
    endsAt: 10000,
    blinkEndsAt: 3000,
    allHumansConfirmed: false,
    myPin: null,
    myConfirmed: false,
    confirmedCount: 0,
    playingHumanCount: 1,
    botProgress: [],
    panoId: 'id',
  };
  const nmpzFrame = { heading: 137, width: 640, height: 360, url: '/bot' };
  const opening = { ...wide };
  const locked = requestedOpening({ ...camera, active: { ...active, opening, nmpzFrame } });
  opening.heading = 120;
  expect(locked.fields).toEqual({ ...identity, ...wide });
  const interactive = requestedOpening({ ...camera, active: { ...active, opening: fixed } });
  expect(interactive.fields).toEqual({ ...identity, ...fixed });
});

// Capture the actual drawing calls, not a copy of the renderer's projection math.
function signPosition(width: number, height: number, camera: Opening) {
  const noop = () => {};
  const sign = { x: NaN, y: NaN };
  const ctx = {
    createLinearGradient: () => ({ addColorStop: noop }),
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    closePath: noop,
    fill: noop,
    fillRect: noop,
    stroke: noop,
    setLineDash: noop,
    fillText(text: string, x: number, y: number) {
      if (text.startsWith('AVENUE')) Object.assign(sign, { x, y });
    },
  } as unknown as CanvasRenderingContext2D;
  renderFakePanoCanvas(ctx, width, height, 1, camera, 0);
  return sign;
}

test('fake redraw preserves sign bearing and scale across 16:9 and 4:3', () => {
  for (const [width, height] of [
    [1600, 900],
    [1200, 900],
  ] as const) {
    const sign = signPosition(width, height, fixed);
    expect(sign.x / width).toBeCloseTo(0.5 - 17 / 90, 5);
    const zoomedOut = signPosition(width, height, { ...fixed, horizontalFov: 180 });
    expect(zoomedOut.x / width).toBeCloseTo(0.5 - 17 / 180, 5);
    const pitched = signPosition(width, height, { ...fixed, pitch: 9 });
    expect(pitched.y - sign.y).toBe(width / 10);
    expect(signPosition(width, height, { ...fixed, heading: 120 }).x).toBe(width / 2);
  }
});
