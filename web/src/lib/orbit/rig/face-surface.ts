import type { Object3D } from 'three';
import { at, type Paint, type Part } from './kit';
import { strand } from './shapes';

/** A section of the head: its height, its half width, its half depth and how far forward it is. */
export type FaceSection = readonly [y: number, rx: number, rz: number, offset: number];

/** The head from the chin to the crown. */
export const FACE: readonly FaceSection[] = [
  [-0.018, 0.025, 0.026, 0.09],
  [0.005, 0.184, 0.157, 0.088],
  [0.043, 0.312, 0.266, 0.083],
  [0.099, 0.425, 0.363, 0.067],
  [0.177, 0.527, 0.432, 0.052],
  [0.291, 0.609, 0.497, 0.032],
  [0.43, 0.657, 0.538, 0.013],
  [0.58, 0.676, 0.559, 0.001],
  [0.76, 0.674, 0.56, -0.008],
  [0.916, 0.648, 0.552, -0.014],
  [1.055, 0.588, 0.506, -0.021],
  [1.164, 0.482, 0.43, -0.025],
  [1.241, 0.319, 0.294, -0.028],
  [1.284, 0.147, 0.136, -0.029],
  [1.294, 0.006, 0.006, -0.029],
];
export const FACE_POW = 0.88;

/** The section of the head at height `y`, on a smooth curve through `FACE`. */
export function faceSection(y: number): FaceSection {
  const first = at(FACE, 0),
    last = at(FACE, FACE.length - 1);
  if (y <= first[0]) return first;
  if (y >= last[0]) return last;
  let i = 1;
  while (i < FACE.length - 1 && at(FACE, i)[0] < y) i++;
  const a = at(FACE, i - 1),
    b = at(FACE, i),
    prev = at(FACE, Math.max(0, i - 2)),
    next = at(FACE, Math.min(FACE.length - 1, i + 1));
  const h = b[0] - a[0],
    t = (y - a[0]) / h,
    t2 = t * t,
    t3 = t2 * t;
  const blend = (k: 1 | 2 | 3): number => {
    const da = (b[k] - prev[k]) / (b[0] - prev[0]),
      db = (next[k] - a[k]) / (next[0] - a[0]);
    return (
      (2 * t3 - 3 * t2 + 1) * a[k] +
      (t3 - 2 * t2 + t) * h * da +
      (-2 * t3 + 3 * t2) * b[k] +
      (t3 - t2) * h * db
    );
  };
  return [y, blend(1), blend(2), blend(3)];
}

/** How far forward the face surface is at `x`, `y` of the head. */
export function faceZ(x: number, y: number): number {
  const [, rx, rz, offset] = faceSection(y),
    p = 2 / FACE_POW;
  return offset + rz * Math.pow(Math.max(0.001, 1 - Math.pow(Math.abs(x) / rx, p)), 1 / p);
}

/** A strand that lies on the face along the given points. */
export function faceStroke(
  parent: Object3D,
  points: readonly (readonly [number, number])[],
  widths: readonly number[],
  depths: readonly number[],
  col: Paint,
  extra = 0.012,
): Part {
  return strand(
    parent,
    points.map(([x, y]) => [x, y, faceZ(x, y) + extra]),
    widths,
    depths,
    col,
    { steps: 17, sides: 8 },
  );
}
