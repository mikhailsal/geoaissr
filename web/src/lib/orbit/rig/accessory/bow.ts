import type { Object3D } from 'three';
import { dark, group, patch, type Paint } from '../kit';
import { cord } from '../shapes';
import { placed } from './helpers';
import { plate, type Point2 } from './plates';

const WING: readonly Point2[] = [
  [-0.125, -0.018],
  [-0.092, -0.085],
  [0.085, -0.123],
  [0.118, -0.086],
  [0.126, 0.1],
  [0.106, 0.131],
  [-0.084, 0.069],
];

/** A bow of two wings and a knot; ribbons, bow ties and bandana knots all use it. */
export function bowMesh(parent: Object3D, c: Paint, size = 1): void {
  const bow = group(parent);
  bow.scale.setScalar(size);
  for (const s of [-1, 1]) {
    const wing = placed(bow, s * 0.121, 0.018, -0.004, 0, s * 0.17, s * 0.11);
    plate(
      wing,
      WING.map(([x, y]): Point2 => [s * x, y]),
      0.055,
      c,
      { bevel: 0.02 },
    );
    cord(
      wing,
      [
        [-s * 0.083, 0.001, 0.041],
        [s * 0.002, 0.013, 0.043],
        [s * 0.074, 0.046, 0.038],
      ],
      [0.004, 0.01, 0.002],
      dark(c, 0.27),
      { steps: 6, sides: 5 },
    );
  }
  patch(bow, dark(c, 0.16), [0, 0.021, 0.022], [0.098, 0.126, 0.077], 0.037, [0, 0, -0.035]);
}
