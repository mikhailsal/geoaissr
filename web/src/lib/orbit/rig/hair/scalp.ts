import type { Object3D } from 'three';
import { TAU, type Paint, type Part } from '../kit';
import { faceSection } from '../face-surface';
import { geometryGrid, signedPow } from '../shapes';
import { mesh } from '../kit';
import { clip, type Point } from './math';

// Use the same skull surface for the hairline, fringe and crown.
export function scalp(angle: number, theta: number, lift = 0.07, padding = 0.025): Point {
  const y = 0.63 + 0.664 * Math.cos(theta);
  const [, rx, rz, z] = faceSection(y);
  const round = Math.min(1, Math.sin(theta) * 4);
  return [
    (rx + round * padding) * signedPow(Math.sin(angle), 0.88),
    y + lift * Math.max(0, Math.cos(theta)),
    z + (rz + round * padding) * signedPow(Math.cos(angle), 0.88),
  ];
}

/** A point on the scalp from a signed distance `q` across the head and an angle `phi` along it. */
export function rowPoint(q: number, phi: number, lift: number, raise: number): Point {
  const free = Math.sqrt(Math.max(0, 1 - q * q));
  return scalp(
    Math.atan2(q, Math.sin(phi) * free),
    Math.acos(clip(Math.cos(phi) * free, -1, 1)),
    lift,
    raise,
  );
}

export interface CapOptions {
  front?: number;
  back?: number;
  temple?: number;
  lift?: number;
  pad?: number;
  waves?: number;
  edge?: number;
  lean?: number;
}

/** The hair's base shell: it follows the skull from the hairline to the crown. */
export function cap(
  parent: Object3D,
  c: Paint,
  {
    front = 0.97,
    back = 0.4,
    temple = 0.11,
    lift = 0.062,
    pad = 0.025,
    waves = 0.006,
    edge = 0.013,
    lean = 0,
  }: CapOptions = {},
): Part {
  const geom = geometryGrid(52, 20, (u, v) => {
    const a = u * TAU,
      cs = Math.cos(a),
      sn = Math.sin(a);
    const hairline =
      back +
      (front - back) * Math.pow((1 + cs) * 0.5, 2.35) +
      temple * Math.pow(Math.abs(sn), 5) +
      edge * (Math.sin(5 * a + 0.4) + 0.55 * Math.sin(8 * a));
    const end = Math.acos(clip((hairline - 0.63) / 0.664, -1, 1));
    const theta = end * (1 - v) + 0.003;
    const ribs = waves * (0.55 + 0.45 * Math.cos(a * 12 + theta * 1.4)) * Math.sin(theta);
    const p = scalp(a, theta, lift, pad + ribs);
    p[0] += lean * v * v;
    return p;
  });
  return mesh(parent, geom, c);
}
