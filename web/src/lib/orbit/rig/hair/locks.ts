import type { Object3D } from 'three';
import { PI, oval, type Paint, type Part, type Vec3 } from '../kit';
import { strand } from '../shapes';
import { mix, type Point } from './math';
import { scalp } from './scalp';

const crownCenter: Vec3 = [0, 0.63, -0.02];

export interface LockOptions {
  /** The lock lies on a ball around this point; ignored when `out` is given. */
  center?: Vec3;
  out?: Vec3;
  sides?: number;
  steps?: number;
}

/** One tapered lock of hair along `points`. A single width or depth is shaped into a taper. */
export function lock(
  parent: Object3D,
  c: Paint,
  points: readonly Vec3[],
  width: number | readonly number[],
  depth: number | readonly number[],
  opts: LockOptions = {},
): Part {
  const widths =
    typeof width !== 'number'
      ? width
      : [0.015, width * 0.85, width, width * 0.79, width * 0.26, 0.003];
  const depths =
    typeof depth !== 'number'
      ? depth
      : [0.012, depth * 0.85, depth, depth * 0.81, depth * 0.34, 0.002];
  return strand(parent, points, widths, depths, c, {
    center: opts.out ? undefined : (opts.center ?? crownCenter),
    out: opts.out,
    sides: opts.sides ?? 9,
    steps: opts.steps ?? 18,
  });
}

export interface ScalpLockOptions {
  lift?: number;
  pad?: number;
  curve?: number;
}

/** A lock that runs along the scalp from angle `a0`, height `t0` to angle `a1`, height `t1`. */
export function scalpLock(
  parent: Object3D,
  c: Paint,
  a0: number,
  a1: number,
  t0: number,
  t1: number,
  width: number,
  depth: number,
  { lift = 0.08, pad = 0.042, curve = 0 }: ScalpLockOptions = {},
): void {
  const pts: Point[] = [];
  for (let i = 0; i <= 6; i++) {
    const f = i / 6;
    pts.push(scalp(mix(a0, a1, f) + curve * Math.sin(PI * f), mix(t0, t1, f), lift, pad));
  }
  lock(parent, c, pts, width, depth);
}

/** Marks a hair accessory (a tie, a clip) so hair dye leaves it alone. */
export function trim(piece: Part): Part {
  piece.userData.hairTrim = true;
  return piece;
}

export function ribbon(
  parent: Object3D,
  pos: Vec3,
  radii: Vec3,
  color: Paint = '#9a7257',
  rot: Vec3 | null = null,
): Part {
  return trim(oval(parent, color, pos, radii, rot, 'soft', true));
}
