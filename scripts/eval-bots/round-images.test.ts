import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { RoundTarget } from '../../server/engine/types.ts';
import type { EvalSampleItem } from './manifest.ts';
import { createEvalRoundImages } from './round-images.ts';

// Value: protects=the same deterministic quadrant is passed through unchanged, and four repeats cover the full circle; fails_when=the wrong heading is used, the image is square, or observe re-renders; seam=licensed fixture and production image service.
test('NMPZ cycles the spot quadrants while keeping one fixed widescreen image per round', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-eval-nmpz-images-'));
  try {
    const paths: [string, string, string, string] = [
      path.join(root, '0.jpg'),
      path.join(root, '1.jpg'),
      path.join(root, '2.jpg'),
      path.join(root, '3.jpg'),
    ];
    await Promise.all(
      paths.map((file, i) =>
        sharp({
          create: { width: 640, height: 640, channels: 3, background: { r: 64 * i, g: 85, b: 10 } },
        })
          .jpeg()
          .toFile(file),
      ),
    );
    const sample: EvalSampleItem = {
      id: 'sample',
      lat: 51,
      lng: 21,
      countryName: 'Poland',
      headingDeg: 350,
      imagePaths: paths,
    };
    const initial: RoundTarget = {
      ...sample,
      countryNameRu: sample.countryName,
      panoId: 'opaque',
      countryId: 'EVAL',
      map: 'standard',
      region: 'world',
      fakeSceneIndex: 0,
    };
    const directions: number[] = [];
    const images: Buffer[] = [];
    for (let repeat = 1; repeat <= 5; repeat += 1) {
      const { service, prepare } = createEvalRoundImages(
        root,
        { nmpz: true, imageSize: 400 },
        sample,
        repeat,
      );
      const target = await prepare(initial);
      const frame = target.nmpzFrame;
      if (!frame) throw new Error('Missing NMPZ image');
      directions.push(frame.heading);
      images.push(frame.jpeg);
      expect(await sharp(frame.jpeg).metadata()).toMatchObject({ width: 400, height: 225 });
      const views = await service.getObserveViews({ target, size: 256 });
      expect(views).toHaveLength(1);
      expect(views[0]).toMatchObject({ jpeg: frame.jpeg, thumbUrl: frame.url });
      const { data } = await sharp(frame.jpeg).raw().toBuffer({ resolveWithObject: true });
      const frameIndex = ((frame.heading - 350 + 360) % 360) / 90;
      expect(Math.abs((data[0] ?? 256) - 64 * frameIndex)).toBeLessThan(6);
    }
    expect(new Set(directions)).toEqual(new Set([350, 80, 170, 260]));
    expect(directions[4]).toBe(directions[0]);
    expect(images[4]).toEqual(images[0]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
