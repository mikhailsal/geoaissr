import { CatmullRomCurve3, Vector3, type Object3D } from 'three';
import { TAU, at, dark, pale, vector, type Paint, type Vec3 } from '../kit';
import { lock } from './locks';
import { mix, toVec3 } from './math';

export interface BraidOptions {
  width?: number;
  depth?: number;
  turns?: number;
  taper?: number;
  out?: Vec3;
}

/** The frame of the braid's spine at one step: where it is, and which way its sides face. */
interface BraidAxis {
  point: Vector3;
  right: Vector3;
  facing: Vector3;
}

function braidAxes(spine: CatmullRomCurve3, n: number, out: Vec3): BraidAxis[] {
  const axes: BraidAxis[] = [],
    front = vector(out).normalize();
  let previous: Vector3 | null = null;
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      dir = spine.getTangent(t).normalize();
    let right = new Vector3().crossVectors(front, dir);
    if (right.lengthSq() < 0.02) right = previous ? previous.clone() : new Vector3(1, 0, 0);
    right.addScaledVector(dir, -right.dot(dir)).normalize();
    if (previous && right.dot(previous) < 0) right.negate();
    const facing = new Vector3().crossVectors(dir, right).normalize();
    axes.push({ point: spine.getPoint(t), right, facing });
    previous = right;
  }
  return axes;
}

/** A braid of three strands that wind around the spine through `path`. */
export function braid(
  parent: Object3D,
  c: Paint,
  path: readonly Vec3[],
  {
    width = 0.13,
    depth = width * 0.67,
    turns = 3.4,
    taper = 0.64,
    out = [0, 0, 1],
  }: BraidOptions = {},
): void {
  const spine = new CatmullRomCurve3(path.map(vector));
  const n = Math.ceil(turns * 8),
    axes = braidAxes(spine, n, out);
  for (let j = 0; j < 3; j++) {
    const points: Vec3[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        { point, right, facing } = at(axes, i),
        a = t * TAU * turns + (j * TAU) / 3;
      const fall = mix(1, taper, t);
      points.push(
        toVec3(
          point
            .clone()
            .addScaledVector(right, Math.sin(a) * width * 0.52 * fall)
            .addScaledVector(facing, Math.cos(a) * depth * 0.38 * fall),
        ),
      );
    }
    const thread = width * 0.48,
      end = thread * taper;
    lock(
      parent,
      j === 0 ? pale(c, 0.022) : j === 1 ? c : dark(c, 0.095),
      points,
      [thread * 0.65, thread, thread * 0.96, (thread + end) / 2, end, end * 0.66],
      [thread * 0.52, thread * 0.83, thread * 0.82, (thread + end) * 0.41, end * 0.8, end * 0.55],
      { out, sides: 6, steps: n + 2 },
    );
  }
}
