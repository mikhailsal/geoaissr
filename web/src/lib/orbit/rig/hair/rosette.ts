import type { Object3D } from 'three';
import { PI, TAU, mesh, type Paint, type Part, type Vec3 } from '../kit';
import { geometryGrid } from '../shapes';

export interface RosetteOptions {
  /** How far down the ball goes at angle `a`; the default is all the way round. */
  lower?: (angle: number) => number;
  texture?: number;
  frequency?: number;
}

/** A ball of bumpy hair: an ellipsoid whose surface swells and dips like curls. */
export function rosette(
  parent: Object3D,
  c: Paint,
  center: Vec3,
  radii: Vec3,
  { lower = () => PI - 0.003, texture = 0.075, frequency = 7 }: RosetteOptions = {},
): Part {
  const g = geometryGrid(44, 24, (u, v) => {
    const a = u * TAU,
      t = (1 - v) * lower(a) + 0.002;
    const x = Math.sin(t) * Math.sin(a),
      y = Math.cos(t),
      z = Math.sin(t) * Math.cos(a);
    const bumps =
      (Math.sin(frequency * x + 2.1 * z) * Math.cos(frequency * y - 3.3 * z) +
        0.63 * Math.cos((frequency + 2) * z - 0.7 * x) * Math.sin(frequency * y + 2.4 * x)) /
      1.63;
    const growth = 1 + texture * bumps;
    return [
      center[0] + radii[0] * x * growth,
      center[1] + radii[1] * y * growth,
      center[2] + radii[2] * z * growth,
    ];
  });
  return mesh(parent, g, c);
}
