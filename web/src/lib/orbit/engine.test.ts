// Value: protects=a gesture queued behind another is drawn for viewers with reduced motion; fails_when=the stage rests after the first still pose
// Value: why_new=no test drives StageEngine; seam=canvas (a stub that keeps the last pixels put on it); no_claim=the WebGL path and the worker transport
import { expect, test } from 'bun:test';
import { defaultAvatar } from '../../../../shared/avatar';
import { StageEngine } from './engine';
import { nextMotion } from './timeline';
import { gestureDuration, type StageState, type Surface } from './types';

class StubImage {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}
Object.assign(globalThis, { ImageData: StubImage });

interface StubCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray | null;
  getContext(kind: string): { putImageData(image: StubImage): void } | null;
}

/** A canvas without WebGL: the painter falls back to its software rasterizer. */
function surface(): Surface {
  const canvas: StubCanvas = {
    width: 0,
    height: 0,
    pixels: null,
    getContext: (kind) =>
      kind === '2d'
        ? {
            putImageData: (image) => {
              canvas.pixels = image.data.slice();
            },
          }
        : null,
  };
  return canvas as unknown as Surface;
}

const digest = (image: Surface): string =>
  String(Bun.hash((image as unknown as StubCanvas).pixels ?? new Uint8ClampedArray()));

async function until(done: () => boolean): Promise<void> {
  const deadline = Date.now() + 2000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('The stage did not paint in time.');
    await Bun.sleep(10);
  }
}

const still = (gesture: StageState['gesture']): StageState => ({
  appearance: defaultAvatar(false),
  gesture,
  yaw: 0,
  gazeX: 0,
  gazeY: 0,
  width: 108,
  height: 160,
  visible: true,
  reduced: true,
});

test('reduced motion paints a waiting gesture when its turn comes, then rests', async () => {
  const paints: string[] = [];
  const engine = new StageEngine(
    surface,
    (_id, _revision, image) => {
      paints.push(digest(image));
    },
    true,
  );
  try {
    const now = Date.now();
    // A flip that lands in 90 ms, and a wave pressed behind it.
    const wave = nextMotion(nextMotion(null, 'flip', now + 90 - gestureDuration.flip), 'wave', now);
    expect(wave).toMatchObject({ kind: 'wave', at: now + 90, from: { kind: 'flip' } });
    engine.update({ id: 1, revision: 1, state: still(wave) });
    await until(() => paints.length >= 2);
    expect(paints[1]).not.toBe(paints[0]);
    await Bun.sleep(80);
    expect(paints).toHaveLength(2);
  } finally {
    engine.dispose();
  }
});
