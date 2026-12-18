import { expect, test } from 'bun:test';
import { chooseNmpzFrameSize, nmpzViewportSchema } from './nmpz.ts';

// Value: protects=resolution fits both the narrowest and shortest player in device pixels;
// fails_when=only one viewport or only its width determines the frame; seam=room frame sizing.
test('the frame fits intersecting viewport bounds and retains a widescreen ratio', () => {
  expect(
    chooseNmpzFrameSize([
      { width: 500, height: 360 },
      { width: 640, height: 255 },
    ]),
  ).toEqual({ width: 448, height: 252 });
  expect(chooseNmpzFrameSize([])).toEqual({ width: 640, height: 360 });
  expect(chooseNmpzFrameSize([undefined])).toEqual({ width: 320, height: 180 });
  for (const viewport of [
    { width: 80, height: 30 },
    { width: 11, height: 5 },
    { width: 1, height: 1 },
    { width: 160, height: 89 },
    { width: 159, height: 90 },
  ]) {
    expect(chooseNmpzFrameSize([{ width: 640, height: 360 }, viewport])).toEqual({
      width: 320,
      height: 180,
    });
  }
  expect(chooseNmpzFrameSize([{ width: 160, height: 90 }])).toEqual({ width: 160, height: 90 });
  expect(nmpzViewportSchema.safeParse({ width: 0, height: 360 }).success).toBe(false);
  expect(nmpzViewportSchema.safeParse({ width: 640, height: 360.5 }).success).toBe(false);
});
