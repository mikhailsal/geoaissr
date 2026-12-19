import { expect, test } from 'bun:test';
import { chooseNmpzDisplaySize, chooseNmpzFrameSize } from './nmpz.ts';
import { planNmpzTiles, projectColumn } from './nmpz-tiles.ts';

const source = { imageWidth: 13312, imageHeight: 6656, heading: 23 };
const hd = { width: 1280, height: 720 };

// Value: protects=HD resolution and LOD are chosen once from both device bounds, not the JPEG.
test('round plan fits the shared viewport, the 16:9 grid and the native 90-degree span', () => {
  const reports = [
    { width: 1290, height: 1000 },
    { width: 1920, height: 725 },
  ];
  const bounds = chooseNmpzDisplaySize(reports);
  expect(chooseNmpzFrameSize(reports)).toEqual({ width: 640, height: 360 });
  expect(planNmpzTiles(bounds, 23, source)).toMatchObject({
    ...hd,
    zoom: 4,
    imageWidth: 6656,
    imageHeight: 3328,
  });
  expect(planNmpzTiles({ width: 1920, height: 1080 }, 23, source)).toMatchObject({
    width: 1920,
    height: 1080,
    zoom: 5,
  });
  expect(planNmpzTiles({ width: 8192, height: 8192 }, 23, source)).toMatchObject({
    width: 3328,
    height: 1872,
    zoom: 5,
  });
  expect(planNmpzTiles({ width: 16, height: 9 }, 23, source)).toMatchObject({
    width: 16,
    height: 9,
    zoom: 1,
  });
  expect(planNmpzTiles({ width: 15, height: 9 }, 23, source)).toBeUndefined();
});

// Value: protects=human fixed-pitch view has the same bearing and 90-degree FOV as the bot still.
test('projection respects panorama north and perspective instead of cropping a flat strip', () => {
  const plan = planNmpzTiles(hd, 113, source);
  if (!plan) throw new Error('Missing HD plan');
  const center = projectColumn(plan, 639.5);
  const left = projectColumn(plan, -0.5);
  const right = projectColumn(plan, 1279.5);
  expect(center.u + 0.5).toBeCloseTo(6656 * 0.75, 6);
  expect(center.v(359.5) + 0.5).toBeCloseTo(3328 / 2, 6);
  expect(right.u - left.u).toBeCloseTo(6656 / 4, 6);
  expect(left.v(0)).toBeGreaterThan(center.v(0));
  expect(left.v(0)).toBeCloseTo(right.v(0), 6);
});

// Value: protects=only visible addresses are requested, including both sides of a wrapped seam.
test('wraps at the real panorama width, not the padding of the last tile', () => {
  const plan = planNmpzTiles(hd, 203, source);
  expect(plan?.tiles).toEqual([11, 12, 0, 1].flatMap((x) => [2, 3, 4].map((y) => ({ x, y }))));
  const smaller = planNmpzTiles({ width: 640, height: 360 }, -157, source);
  expect(smaller).toMatchObject({ zoom: 3, imageWidth: 3328, centerX: 0 });
  expect(smaller?.tiles).toEqual([5, 6, 0].flatMap((x) => [1, 2].map((y) => ({ x, y }))));
});

// Value: protects=the perspective camera stays level in a tilted panorama, including wrapped roll.
test('tilt and clockwise levelling roll map horizon rays back to the source sphere', () => {
  const tilted = planNmpzTiles(hd, 23, { ...source, tilt: 80 });
  const rolled = planNmpzTiles(hd, 23, { ...source, roll: 350 });
  if (!tilted || !rolled) throw new Error('No rotated plan');
  expect(projectColumn(tilted, 639.5).v(359.5) + 0.5).toBeCloseTo((3328 * 100) / 180, 6);
  expect(rolled.roll).toBe(-10);
  const edge = projectColumn(rolled, 1279.5);
  expect(edge.v(359.5)).toBeGreaterThan(1664);
  expect(edge.longitude(0)).toBeGreaterThan(edge.longitude(719));
  expect(planNmpzTiles(hd, 23, { ...source, tilt: 0 })).toBeUndefined();
});

// Value: protects=no missing samples or padded end tiles after levelling across the seam.
test('the rotated crop and tile list cover all four neighbours for every sample', () => {
  const plan = planNmpzTiles({ width: 320, height: 180 }, 204, { ...source, tilt: 82, roll: 4 });
  if (!plan) throw new Error('No plan');
  const { crop } = plan;
  const used = new Set<string>();
  for (let x = 0; x < plan.width; x++) {
    const col = projectColumn(plan, x);
    for (let y = 0; y < plan.height; y++) {
      const u = Math.floor(col.longitude(y)),
        v = Math.floor(col.v(y));
      if (
        u < crop.left ||
        u + 1 >= crop.left + crop.width ||
        v < crop.top ||
        v + 1 >= crop.top + crop.height
      )
        throw new Error('Outside crop');
      for (const i of [u, u + 1])
        for (const j of [v, v + 1])
          used.add(
            `${Math.floor(((i + plan.imageWidth) % plan.imageWidth) / 512)}/${Math.floor(j / 512)}`,
          );
    }
  }
  expect(plan.tiles.map(({ x, y }) => `${x}/${y}`).sort()).toEqual([...used].sort());
});
