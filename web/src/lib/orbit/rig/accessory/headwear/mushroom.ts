import { Vector3, type Object3D } from 'three';
import { TAU, at, oval, type Paint } from '../../kit';
import { cord, profile } from '../../shapes';
import type { Ring } from '../helpers';

/** The lower lip sweeps upward from the forehead, keeping the eyes clear. */
const LIP_ROWS: readonly Ring[] = [
  [0.855, 0.659, 0.547],
  [0.842, 0.71, 0.588],
  [0.818, 0.801, 0.661],
  [0.824, 0.882, 0.736],
  [0.852, 0.928, 0.786],
  [0.879, 0.938, 0.799],
];

/** The rows the cap's spots sit on, with how many spots each carries. */
const SPOT_LINE: readonly Ring[] = [
  [0.965, 0.921, 0.788],
  [1.128, 0.842, 0.724],
  [1.262, 0.718, 0.635],
  [1.394, 0.558, 0.522],
  [1.488, 0.414, 0.395],
  [1.525, 0.303, 0.294],
];
const SPOT_COUNTS: readonly number[] = [8, 6, 5, 4, 3, 2];

function underside(parent: Object3D): void {
  profile(
    parent,
    LIP_ROWS.map(([y, x, z]): [number, number, number, number] => [y, x, z, -0.034]),
    '#efdec0',
    { segments: 64 },
  );
}

function dome(parent: Object3D, c: Paint): void {
  profile(
    parent,
    [
      [0.86, 0.924, 0.782, -0.034],
      [0.882, 0.95, 0.809, -0.034],
      [0.946, 0.931, 0.795, -0.034],
      [1.051, 0.884, 0.755, -0.036],
      [1.218, 0.767, 0.675, -0.044],
      [1.376, 0.59, 0.549, -0.051],
      [1.501, 0.382, 0.366, -0.066],
      [1.552, 0.185, 0.185, -0.071],
      [1.559, 0.007, 0.006, -0.071],
    ],
    c,
    { segments: 58 },
  );
}

function gills(parent: Object3D): void {
  for (let k = 0; k < 24; k++) {
    const a = (TAU * k) / 24,
      q = a + 0.03 * (k % 2 ? 1 : -1),
      s = Math.sin(a),
      z = Math.cos(a);
    cord(
      parent,
      [
        [0.711 * s, 0.834, 0.587 * z - 0.034],
        [0.797 * Math.sin(q), 0.817, 0.665 * Math.cos(q) - 0.034],
        [0.89 * s, 0.83, 0.746 * z - 0.034],
      ],
      [0.004, 0.008, 0.003],
      '#ceb899',
      { steps: 6, sides: 5 },
    );
  }
}

function spots(parent: Object3D): void {
  for (const [i, [y, rx, rz]] of SPOT_LINE.entries()) {
    const count = at(SPOT_COUNTS, i);
    for (let j = 0; j < count; j++) {
      const a = (TAU * (j + 0.32 * (i % 2) + 0.085 * i)) / count;
      const r = (i < 2 ? 0.079 : 0.07) * (1 + 0.24 * Math.sin(i * 4 + j * 5));
      const normal = new Vector3(Math.sin(a) / rx, 0.53 + i * 0.28, Math.cos(a) / rz).normalize();
      const spot = oval(
        parent,
        '#fae7c8',
        [(rx + 0.002) * Math.sin(a), y, (rz + 0.003) * Math.cos(a) - 0.034 - 0.006 * i],
        [r, r * (0.83 + 0.13 * Math.cos(a)), 0.012],
        null,
        'soft',
        true,
      );
      spot.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
    }
  }
}

export function mushroom(parent: Object3D, c: Paint): void {
  underside(parent);
  dome(parent, c);
  gills(parent);
  spots(parent);
}
