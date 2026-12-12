import type { Object3D } from 'three';
import { at, type Paint, type Surface, type Vec3 } from '../kit';
import { cord, profile, type Section } from '../shapes';

/** A point on a garment's front or back, as sideways offset and height. */
export type Point2 = readonly [x: number, y: number];

/** A garment already drawn: what trims and details are placed on (and measured from). */
export interface Garment {
  root: Object3D;
  rows: readonly Section[];
  color: Paint;
  power: number;
}

/** Draws one top on the torso of a figure in the given colour. */
export type TopArtist = (parent: Object3D, color: Paint) => void;

/** Draws the cloth of a garment from its outline and closes both ends of the tube. */
export function cloth(
  root: Object3D,
  rows: readonly Section[],
  color: Paint,
  power = 0.9,
  surface: Surface = 'soft',
): Garment {
  const first = at(rows, 0);
  const rest = rows.slice(1);
  const last = at(rows, rows.length - 1);
  const capped: Section[] = [
    [first[0] - 0.004, 0.012, 0.011],
    first,
    ...rest,
    [last[0] - 0.004, last[1] * 0.76, last[2] * 0.76],
    [last[0] - 0.011, 0.018, 0.018],
  ];
  profile(root, capped, color, { power, surface, segments: 32 });
  return { root, rows, color, power };
}

/** The outline's section at height `y`, interpolated between its rows. */
export function section(rows: readonly Section[], y: number): Section {
  const bottom = at(rows, 0);
  if (y <= bottom[0]) return bottom;
  for (let i = 1; i < rows.length; i++) {
    const [b, rxB, rzB] = at(rows, i);
    if (y <= b) {
      const [a, rxA, rzA] = at(rows, i - 1),
        t = (y - a) / (b - a);
      return [y, rxA + (rxB - rxA) * t, rzA + (rzB - rzA) * t];
    }
  }
  return at(rows, rows.length - 1);
}

/** A point `lift` above the garment's front (`side` 1) or back (`side` -1) at `x`, `y`. */
export function surfacePoint(s: Garment, x: number, y: number, side = 1, lift = 0.006): Vec3 {
  const [, rx, rz] = section(s.rows, y),
    exponent = 2 / s.power;
  const curve = Math.max(0.002, 1 - Math.pow(Math.abs(x / rx), exponent));
  return [x, y, side * (rz * Math.pow(curve, 1 / exponent) + lift)];
}

/** A band around the whole garment between two heights. */
export function stripe(s: Garment, low: number, high: number, color: Paint, bulge = 0.006): void {
  const from = section(s.rows, low),
    to = section(s.rows, high);
  const rows: Section[] = [
    [low, from[1], from[2]],
    ...s.rows.filter((row) => row[0] > low && row[0] < high),
    [high, to[1], to[2]],
  ];
  profile(
    s.root,
    rows.map(([y, x, z]): Section => [y, x + bulge, z + bulge]),
    color,
    { power: s.power, segments: 36 },
  );
}

/** A stitched line lying on the garment along the given points. */
export function seam(
  s: Garment,
  points: readonly Point2[],
  color: Paint,
  width = 0.008,
  side = 1,
  lift = 0.009,
): void {
  cord(
    s.root,
    points.map(([x, y]) => surfacePoint(s, x, y, side, lift)),
    width,
    color,
    { steps: Math.max(6, points.length * 2), sides: 6, out: [0, 0, side] },
  );
}
