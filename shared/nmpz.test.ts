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
  expect(chooseNmpzFrameSize([{ width: 80, height: 30 }])).toEqual({ width: 48, height: 27 });
  expect(chooseNmpzFrameSize([{ width: 11, height: 5 }])).toEqual({ width: 8, height: 5 });
  expect(chooseNmpzFrameSize([{ width: 1, height: 1 }])).toEqual({ width: 1, height: 1 });
  expect(nmpzViewportSchema.safeParse({ width: 0, height: 360 }).success).toBe(false);
  expect(nmpzViewportSchema.safeParse({ width: 640, height: 360.5 }).success).toBe(false);
});
