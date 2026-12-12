import { CatmullRomCurve3, Vector3, type Object3D } from 'three';
import { PI, TAU, at, mesh, pale, vector, type Paint, type Vec3 } from '../kit';
import { geometryGrid } from '../shapes';
import { lock } from './locks';
import { mix, toVec3 } from './math';

export interface TailVolumeOptions {
  /** How far the tail's ridges twist about its spine. */
  sweep?: number;
  out?: Vec3;
}

/** The frame of the tail's spine at one step. */
interface TailFrame {
  point: Vector3;
  right: Vector3;
  front: Vector3;
}

/** How wide the tail is along its length: thin at the tie, full in the middle, pointed at the tip. */
const fall = [0.28, 0.72, 1, 0.88, 0.51, 0.04];
function radii(t: number): number {
  const n = t * (fall.length - 1),
    i = Math.min(fall.length - 2, Math.floor(n));
  return mix(at(fall, i), at(fall, i + 1), n - i);
}

function tailFrames(spine: CatmullRomCurve3, steps: number): TailFrame[] {
  const shape: TailFrame[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      axis = spine.getTangent(t).normalize();
    const right = new Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
    const front = new Vector3().crossVectors(axis, right).normalize();
    shape.push({ point: spine.getPoint(t), right, front });
  }
  return shape;
}

/** A ponytail or pigtail: a ridged body along `path` with seven locks laid over it. */
export function tailVolume(
  parent: Object3D,
  c: Paint,
  path: readonly Vec3[],
  width: number,
  depth: number,
  { sweep = 0, out = [0, 0, -1] }: TailVolumeOptions = {},
): void {
  const spine = new CatmullRomCurve3(path.map(vector));
  const steps = 18,
    shape = tailFrames(spine, steps);
  const g = geometryGrid(22, steps, (u, v, j) => {
    const a = u * TAU,
      r = radii(v),
      f = at(shape, j),
      bend = a + sweep * v;
    const ridge = 1 + 0.068 * Math.cos(7 * bend + 0.8 * v);
    return toVec3(
      f.point
        .clone()
        .addScaledVector(f.right, r * width * Math.cos(bend) * ridge)
        .addScaledVector(f.front, r * depth * Math.sin(bend) * ridge),
    );
  });
  mesh(parent, g, c);
  for (let i = 0; i < 7; i++) {
    const points: Vec3[] = [];
    for (let j = 0; j <= steps; j += 3) {
      const t = j / steps,
        f = at(shape, j),
        a = (i * TAU) / 7 + sweep * t + 0.11 * Math.sin(t * PI),
        r = radii(t);
      points.push(
        toVec3(
          f.point
            .clone()
            .addScaledVector(f.right, r * width * 0.99 * Math.cos(a))
            .addScaledVector(f.front, r * depth * 1.005 * Math.sin(a)),
        ),
      );
    }
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.03) : c,
      points,
      [0.013, 0.048, 0.055, 0.054, 0.034, 0.003],
      [0.009, 0.028, 0.031, 0.029, 0.018, 0.002],
      { out, sides: 7, steps: 16 },
    );
  }
}
