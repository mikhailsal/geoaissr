import type { Object3D } from 'three';
import { CREAM, TAU, at, dark, mesh, pale, patch, type Paint } from '../../kit';
import { cord, geometryGrid, profile } from '../../shapes';
import { GOLD, placed, ringAround, type Ring } from '../helpers';
import { plate, starPoints } from '../plates';
import { brim, hatband } from './brims';

/** The wavy lift of a bucket hat's brim. */
const bucketLift = (a: number, t: number): number => -0.169 * t + 0.015 * Math.cos(2 * a + 0.3) * t;

export function bucket(parent: Object3D, c: Paint): void {
  profile(
    parent,
    [
      [0.854, 0.699, 0.594, -0.025],
      [0.921, 0.709, 0.602, -0.025],
      [1.073, 0.687, 0.571, -0.024],
      [1.225, 0.602, 0.508, -0.017],
      [1.308, 0.529, 0.454, -0.022],
      [1.322, 0.385, 0.338, -0.023],
      [1.32, 0.004, 0.003, -0.023],
    ],
    c,
    { segments: 42 },
  );
  brim(parent, [0.696, 0.585], [0.878, 0.743], 0.914, c, bucketLift);
  hatband(parent, 0.908, 0.718, 0.606, 0.083, dark(c, 0.31));
  for (const t of [0.46, 0.76])
    ringAround(
      parent,
      0.696 + 0.182 * t,
      0.585 + 0.158 * t,
      0.934 - 0.169 * t,
      0.006,
      pale(c, 0.21),
      {
        z: -0.026,
        rise: (a) => 0.015 * Math.cos(2 * a + 0.3) * t,
      },
    );
  const label = placed(parent, -0.34, 0.952, 0.503, 0, -0.47);
  patch(label, CREAM, [0, 0, 0], [0.123, 0.059, 0.011], 0.011);
  patch(label, c, [0, 0, 0.008], [0.065, 0.013, 0.004], 0.002);
}

const TRAIL_ROWS: readonly Ring[] = [
  [0.875, 0.691, 0.58],
  [0.911, 0.704, 0.589],
  [1.019, 0.686, 0.563],
  [1.205, 0.608, 0.507],
  [1.354, 0.494, 0.421],
  [1.403, 0.351, 0.315],
  [1.376, 0.221, 0.177],
  [1.342, 0.065, 0.056],
  [1.34, 0.004, 0.004],
];

/** The crown of a trail hat, pinched at the sides above its fourth section. */
function pinchedCrown(parent: Object3D, c: Paint): void {
  mesh(
    parent,
    geometryGrid(48, TRAIL_ROWS.length - 1, (u, _v, j) => {
      const a = u * TAU,
        [y, rx, rz] = at(TRAIL_ROWS, j),
        pinch = j >= 4 ? 0.057 * Math.cos(a) ** 2 : 0;
      return [
        (rx - pinch) * Math.sin(a),
        y + 0.031 * Math.sin(a) ** 2 * (j >= 4 ? 1 : 0),
        -0.032 + rz * Math.cos(a),
      ];
    }),
    c,
  );
}

export function trail(parent: Object3D, c: Paint): void {
  const tilt = (a: number, t: number): number =>
    (0.135 * Math.pow(Math.abs(Math.sin(a)), 3) - 0.039 * Math.cos(a)) * (t * t);
  brim(parent, [0.67, 0.549], [0.99, 0.765], 0.902, c, tilt, 0.05);
  pinchedCrown(parent, c);
  hatband(parent, 0.912, 0.706, 0.595, 0.087, dark(c, 0.66));
  ringAround(parent, 0.704, 0.59, 1.002, 0.01, pale(c, 0.26));
  const buckle = placed(parent, -0.297, 0.959, 0.514, 0, -0.42);
  patch(buckle, GOLD, [0, 0, 0], [0.101, 0.066, 0.012], 0.014, null, 'metal');
  patch(buckle, dark(c, 0.56), [0, 0, 0.009], [0.065, 0.034, 0.005], 0.006);
}

export function beret(parent: Object3D, c: Paint): void {
  hatband(parent, 0.82, 0.712, 0.59, 0.113, dark(c, 0.44));
  profile(
    parent,
    [
      [0.878, 0.681, 0.555, -0.016],
      [0.921, 0.728, 0.603, -0.023, -0.007],
      [1.04, 0.78, 0.649, -0.026, -0.049],
      [1.175, 0.764, 0.653, -0.047, -0.106],
      [1.252, 0.664, 0.59, -0.07, -0.144],
      [1.315, 0.458, 0.429, -0.058, -0.143],
      [1.35, 0.236, 0.221, -0.038, -0.139],
      [1.362, 0.01, 0.008, -0.024, -0.139],
    ],
    c,
    { segments: 52 },
  );
  cord(
    parent,
    [
      [-0.14, 1.345, -0.028],
      [-0.136, 1.403, -0.03],
      [-0.174, 1.422, -0.044],
    ],
    [0.026, 0.026, 0.017],
    dark(c, 0.24),
    { sides: 8, steps: 7 },
  );
  const pin = placed(parent, 0.467, 1.105, 0.491, 0, 0.67, -0.1);
  plate(pin, starPoints(0.063, 0.45, 4), 0.01, '#e4ca91', { bevel: 0.002, surface: 'metal' });
}

/** The pointed hat's silver stars: x, y, z, size and turn. */
const HAT_TOKENS: readonly (readonly [number, number, number, number, number])[] = [
  [-0.34, 1.085, 0.421, 0.048, -0.54],
  [0.254, 1.295, 0.369, 0.062, 0.41],
  [0.099, 1.516, 0.252, 0.039, 0.16],
  [-0.105, 1.368, 0.344, 0.027, -0.25],
  [0.48, 1.155, -0.21, 0.048, 1.96],
];

export function sorcerer(parent: Object3D, c: Paint): void {
  brim(
    parent,
    [0.66, 0.556],
    [0.962, 0.772],
    0.897,
    c,
    (a, t) => (0.055 * Math.sin(2 * a + 0.7) - 0.029 * Math.cos(a)) * t * t,
    0.047,
  );
  profile(
    parent,
    [
      [0.865, 0.686, 0.572, -0.024],
      [0.932, 0.702, 0.593, -0.024],
      [1.1, 0.607, 0.525, -0.025],
      [1.288, 0.493, 0.448, -0.027, 0.037],
      [1.461, 0.377, 0.34, -0.035, 0.081],
      [1.634, 0.243, 0.235, -0.044, 0.121],
      [1.787, 0.142, 0.14, -0.041, 0.061],
      [1.879, 0.078, 0.078, -0.04, -0.067],
      [1.884, 0.045, 0.047, -0.032, -0.195],
      [1.844, 0.005, 0.005, -0.026, -0.319],
    ],
    c,
    { segments: 42 },
  );
  hatband(parent, 0.914, 0.711, 0.598, 0.09, dark(c, 0.58));
  const buckle = placed(parent, 0, 0.963, 0.576);
  patch(buckle, GOLD, [0, 0, 0], [0.158, 0.094, 0.024], 0.016, null, 'metal');
  patch(buckle, dark(c, 0.58), [0, 0, 0.017], [0.105, 0.05, 0.008], 0.008);
  for (const [x, y, z, s, ry] of HAT_TOKENS) {
    const token = placed(parent, x, y, z, -0.31, ry, 0.16);
    plate(token, starPoints(s, 0.34, 4), 0.008, '#e6cabb', { bevel: 0.0015 });
  }
}
