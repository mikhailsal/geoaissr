import { Vector3, type Object3D } from 'three';
import { dark, pale, type Paint, type Vec3 } from '../kit';
import { clip, type Point } from './math';
import { lock, scalpLock } from './locks';
import { cap, scalp } from './scalp';

/** The closely cut sides and back that several short styles share. */
export function shortSides(parent: Object3D, c: Paint): void {
  cap(parent, dark(c, 0.09), {
    front: 1.01,
    back: 0.46,
    temple: 0.22,
    lift: 0.035,
    pad: 0.018,
    edge: 0.008,
  });
}

export interface FringeOptions {
  count?: number;
  part?: number;
  depth?: number;
  long?: boolean;
}

export function fringe(
  parent: Object3D,
  c: Paint,
  { count = 7, part = 0, depth = 0.066, long = false }: FringeOptions = {},
): void {
  for (let i = 0; i < count; i++) {
    const u = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
    const a = u * 0.91 + part;
    const tip = long ? 1.18 + 0.24 * Math.abs(u) : 1.09 + 0.13 * Math.cos(i * 1.8);
    scalpLock(
      parent,
      i % 3 === 1 ? pale(c, 0.018) : c,
      a * 0.6 + 0.12,
      a,
      0.22 + 0.05 * Math.cos(i),
      tip,
      0.14 - 0.023 * Math.abs(u),
      depth,
      { lift: 0.08, pad: 0.064, curve: 0.13 },
    );
  }
}

export interface CombBackOptions {
  count?: number;
  top?: number;
}

/** Locks combed from around the head toward the back, where a tie or a knot gathers them. */
export function combBack(
  parent: Object3D,
  c: Paint,
  { count = 11, top = 0.06 }: CombBackOptions = {},
): void {
  const back = new Vector3(0.025, 0.763, -0.646).normalize();
  for (let i = 0; i < count; i++) {
    const a = ((i / (count - 1)) * 2 - 1) * 2.83,
      t0 = 0.99 + 0.51 * (1 - Math.cos(a)) * 0.5;
    const from = new Vector3(Math.sin(t0) * Math.sin(a), Math.cos(t0), Math.sin(t0) * Math.cos(a));
    const path: Point[] = [];
    for (let j = 0; j <= 7; j++) {
      const f = j / 7,
        v = from.clone().lerp(back, f).normalize();
      path.push(scalp(Math.atan2(v.x, v.z), Math.acos(clip(v.y, -1, 1)), top + 0.008, 0.039));
    }
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.03) : c,
      path,
      [0.003, 0.023, 0.031, 0.025, 0.004],
      [0.002, 0.01, 0.014, 0.01, 0.002],
      { sides: 6, steps: 15 },
    );
  }
}

/** Two curtains of hair that part at the forehead and fall to the cheeks. */
export function curtainFringe(parent: Object3D, c: Paint, short = false): void {
  for (const s of [-1, 1]) {
    for (let n = 0; n < 3; n++) {
      const k = n * 0.15;
      const pts: Vec3[] = [
        scalp(s * (0.19 + k), 0.13, 0.095, 0.041),
        [s * (0.135 + k * 0.3), 1.325 - n * 0.008, 0.267 + n * 0.03],
        [s * (0.28 + k * 0.42), 1.212 - n * 0.044, 0.467],
        [s * (0.47 + k * 0.19), 1.025 - n * 0.044, 0.488 - n * 0.005],
        [s * (0.564 + k * 0.23), short ? 0.842 : 0.702 + n * 0.047, 0.4 - n * 0.041],
        [s * (0.615 + k * 0.25), short ? 0.807 : 0.605 + n * 0.061, 0.297 - n * 0.032],
      ];
      lock(parent, n === 1 ? pale(c, 0.022) : c, pts, 0.133 - n * 0.017, 0.075 - n * 0.007);
    }
  }
}
