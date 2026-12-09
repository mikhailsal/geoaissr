import type { Object3D } from 'three';
import { CREAM, INK, TAU, dark, oval, pale, patch, type Paint, type Vec3 } from '../../kit';
import { GOLD, SILVER, jewel, loop, placed, ringXY } from '../helpers';
import { plate } from '../plates';

function necklacePoint(a: number, drop: number): Vec3 {
  const front = Math.max(0, Math.cos(a)),
    s = Math.sin(a);
  return [
    (0.257 + 0.04 * front) * s,
    0.911 - drop * front ** 1.42 - 0.054 * s * s,
    (0.203 + 0.064 * front) * Math.cos(a) + 0.013,
  ];
}

/** A chain round the neck; returns where its lowest point hangs. */
function chain(chest: Object3D, drop: number, c: Paint, width = 0.01): Vec3 {
  const points = Array.from({ length: 40 }, (_, i) => necklacePoint((TAU * i) / 40, drop));
  loop(chest, points, width, c, 'metal', 48);
  return [0, 0.911 - drop, 0.28];
}

export function dogTags(chest: Object3D, c: Paint): void {
  const [x, y, z] = chain(chest, 0.359, pale(c, 0.28), 0.0095);
  const hanger = placed(chest, x, y - 0.014, z, -0.06);
  ringXY(hanger, 0.022, 0.026, 0.006, SILVER);
  for (const side of [-1, 1]) {
    const tag = placed(hanger, side * 0.039, -0.086, side * 0.013, 0, side * 0.08, side * 0.25);
    patch(
      tag,
      side < 0 ? dark(c, 0.24) : c,
      [0, 0, 0],
      [0.089, 0.147, 0.015],
      0.021,
      null,
      'metal',
    );
    oval(tag, INK, [0, 0.051, 0.012], [0.008, 0.009, 0.004], null, 'soft', true);
    for (let i = 0; i < 2; i++)
      patch(
        tag,
        pale(c, 0.5),
        [-0.003, -0.007 - i * 0.019, 0.011],
        [0.052 - i * 0.012, 0.006, 0.003],
        0.001,
      );
  }
}

export function pendant(chest: Object3D, c: Paint): void {
  const [x, y, z] = chain(chest, 0.324, GOLD, 0.008);
  const setting = placed(chest, x, y - 0.046, z + 0.008);
  ringXY(placed(setting, 0, 0.026, 0), 0.02, 0.03, 0.006, GOLD);
  const gem = jewel(setting, c, [0, -0.068, 0.004], 0.08);
  gem.scale.set(0.86, 1.29, 0.5);
  const edge = plate(
    setting,
    [
      [0, 0.041],
      [0.05, -0.023],
      [0.03, -0.031],
      [0, -0.005],
      [-0.031, -0.032],
      [-0.051, -0.023],
    ],
    0.018,
    GOLD,
    { bevel: 0.003, surface: 'metal' },
  );
  edge.position.set(0, -0.011, 0.026);
}

export function beadCollar(chest: Object3D, c: Paint): void {
  const drop = 0.181;
  chain(chest, drop, dark(c, 0.39), 0.007);
  for (let i = 0; i < 22; i++) {
    const a = (TAU * i) / 22,
      p = necklacePoint(a, drop),
      r = 0.026 + 0.011 * Math.max(0, Math.cos(a));
    const shade = i % 5 === 0 ? CREAM : i % 2 === 0 ? pale(c, 0.25) : c;
    oval(chest, shade, p, [r, r * 0.95, r], null, 'gloss', true);
  }
}

export function locket(chest: Object3D, c: Paint): void {
  const [x, y, z] = chain(chest, 0.311, dark(c, 0.24), 0.009);
  const mount = placed(chest, x, y - 0.1, z + 0.012, -0.05);
  ringXY(placed(mount, 0, 0.079, 0), 0.018, 0.028, 0.006, GOLD);
  oval(mount, c, [0, 0, 0], [0.08, 0.08, 0.025], null, 'metal');
  oval(mount, '#ece2c1', [0, 0, 0.022], [0.061, 0.061, 0.009], null, 'soft', true);
  ringXY(placed(mount, 0, 0, 0.023), 0.066, 0.066, 0.006, pale(c, 0.32));
  const needle = placed(mount, 0, 0, 0.033, 0, 0, -0.47);
  plate(
    needle,
    [
      [0, 0.05],
      [0.017, 0],
      [0, -0.044],
      [-0.016, 0],
    ],
    0.006,
    dark(c, 0.57),
    { bevel: 0.001 },
  );
  plate(
    placed(needle, 0, 0.024, 0.004),
    [
      [0, 0.025],
      [0.016, -0.024],
      [-0.016, -0.024],
    ],
    0.003,
    '#c77a68',
    { bevel: 0.0005 },
  );
}
