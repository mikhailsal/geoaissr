import { expect, test } from 'bun:test';
import { flagPreviewBounds } from './flag-geometry';

const viewport = { left: 0, top: 0, width: 320, height: 800 };
const flag = { left: 100, top: 140, width: 20, height: 15 };

// Value: protects=center, edge clamp and tiny viewport fit; fails_when=wrong scale, drift or crop;
// why_new=layout tests cannot exercise subpixel limits reliably; seam=flagPreviewBounds;
// no_claim=geometry alone does not test browser clipping.
test('magnifies the rendered flag fourfold without rounding its center', () => {
  expect(flagPreviewBounds(flag, viewport)).toEqual({
    left: 70,
    top: 117.5,
    width: 80,
    height: 60,
  });
  expect(flagPreviewBounds({ ...flag, width: 17, height: 12.75 }, viewport)).toEqual({
    left: 74.5,
    top: 120.875,
    width: 68,
    height: 51,
  });
});

test('moves only the axes that cross an edge, including after a viewport pan', () => {
  const panned = { ...viewport, left: 10, top: 20 };
  expect(flagPreviewBounds({ ...flag, left: 12 }, panned)).toMatchObject({ left: 10, top: 117.5 });
  expect(flagPreviewBounds({ ...flag, left: 300, top: 22 }, panned)).toEqual({
    left: 250,
    top: 20,
    width: 80,
    height: 60,
  });
  expect(flagPreviewBounds({ ...flag, top: 800 }, panned)).toMatchObject({ left: 70, top: 760 });
});

test('fits a tiny viewport uniformly whether width or height is limiting', () => {
  const small = { left: 0, top: 0, width: 40, height: 40 };
  const centered = { ...flag, left: 10, top: 12.5 };
  expect(flagPreviewBounds(centered, small)).toEqual({ left: 0, top: 5, width: 40, height: 30 });
  expect(flagPreviewBounds(centered, { ...small, height: 24 })).toEqual({
    left: 4,
    top: 0,
    width: 32,
    height: 24,
  });
});
