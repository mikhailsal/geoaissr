import type { Object3D } from 'three';
import { at, group, mesh, oval, pale, type Paint, type Surface, type Vec3 } from '../kit';
import { cord, geometryGrid, profile, signedPow, strand, type Section } from '../shapes';
import { METAL, fine } from './constants';

/** What every shoe is drawn from. */
export interface ShoeInput {
  ankle: Object3D;
  /** -1 or 1: which foot. */
  side: number;
  color: string;
  accent: string;
  skin: string;
}

export const shoeOptions = { power: 0.82, segments: 32 };

/** The sole: a flat slab with a rim of its own colour at the edge. */
export interface SoleSpec {
  rx: number;
  rz: number;
  cz: number;
  /** Where the upper starts. */
  top: number;
  color: Paint;
  edge: Paint;
}

export function sole(ankle: Object3D, { rx, rz, cz, top, color, edge }: SoleSpec): void {
  const power = 0.78,
    edgeTop = -0.177;
  profile(
    ankle,
    [
      [-0.198, 0.001, 0.001, cz],
      [-0.198, rx * 0.88, rz * 0.89, cz],
      [-0.191, rx * 0.95, rz * 0.96, cz],
      [edgeTop, rx, rz, cz],
      [top - 0.008, rx * 1.008, rz, cz],
      [top, rx * 0.985, rz * 0.991, cz],
      [top, 0.004, 0.004, cz],
    ],
    color,
    { segments: 32, power },
  );
  profile(
    ankle,
    [
      [-0.197, rx * 0.905, rz * 0.912, cz],
      [-0.191, rx * 0.961, rz * 0.972, cz],
      [edgeTop + 0.001, rx * 1.004, rz * 1.004, cz],
    ],
    edge,
    { segments: 32, power },
  );
}

/** The upper of a shoe, as sections from the sole to the opening. */
export function shell(
  ankle: Object3D,
  rows: readonly Section[],
  col: Paint,
  surface: Surface = 'soft',
): void {
  profile(ankle, rows, col, { ...shoeOptions, surface });
}

/** The section of the upper at height `y`, between the rows around it. */
export function radiusAt(rows: readonly Section[], y: number): Section {
  const first = at(rows, 0);
  if (y <= first[0]) return first;
  for (let i = 1; i < rows.length; i++) {
    const a = at(rows, i - 1),
      b = at(rows, i);
    if (y > b[0]) continue;
    const span = b[0] - a[0];
    const v = (y - a[0]) / (span === 0 ? 1 : span);
    return [
      y,
      a[1] + (b[1] - a[1]) * v,
      a[2] + (b[2] - a[2]) * v,
      (a[3] ?? 0) + ((b[3] ?? 0) - (a[3] ?? 0)) * v,
    ];
  }
  return at(rows, rows.length - 1);
}

/** How far forward the upper reaches at sideways position `x` and height `y`. */
export function frontZ(rows: readonly Section[], x: number, y: number, offset = 0.006): number {
  const [, rx, rz, cz = 0] = radiusAt(rows, y);
  const power = 2 / shoeOptions.power;
  return cz + rz * Math.max(0.0001, 1 - Math.pow(Math.abs(x) / rx, power)) ** (1 / power) + offset;
}

/** Points on the front of the upper, given as sideways position and height. */
export function onVamp(
  rows: readonly Section[],
  xy: readonly (readonly [number, number])[],
  bump = 0.007,
): Vec3[] {
  return xy.map(([x, y]): Vec3 => [x, y, frontZ(rows, x, y, bump)]);
}

/** A point on the surface of a foot or shoe, by angle around it and height. */
export function footSurface(
  rows: readonly Section[],
  angle: number,
  y: number,
  clearance = 0,
): [number, number, number] {
  const [, rx, rz, cz = 0] = radiusAt(rows, y);
  return [
    (rx + clearance) * signedPow(Math.sin(angle), shoeOptions.power),
    y,
    cz + (rz + clearance) * signedPow(Math.cos(angle), shoeOptions.power),
  ];
}

/** A band of cloth laid on the upper between two angles and two heights. */
export function arcBand(
  ankle: Object3D,
  rows: readonly Section[],
  [angle0, angle1]: readonly [number, number],
  [minY, maxY]: readonly [number, number],
  col: Paint,
  offset = 0.004,
): void {
  const geom = geometryGrid(
    24,
    4,
    (u, v) => {
      const a = angle0 + (angle1 - angle0) * u;
      const y = minY + (maxY - minY) * v;
      const [, rx, rz, cz = 0] = radiusAt(rows, y);
      return [
        (rx + offset) * signedPow(Math.sin(a), shoeOptions.power),
        y,
        cz + (rz + offset) * signedPow(Math.cos(a), shoeOptions.power),
      ];
    },
    false,
  );
  mesh(ankle, geom, col);
}

export interface LaceOptions {
  flat?: boolean;
  eyelets?: boolean;
}

/** Crossed laces from height `low` to `high`, `count` of them, narrowing towards the top. */
export function laces(
  ankle: Object3D,
  rows: readonly Section[],
  [low, high]: readonly [number, number],
  count: number,
  width: number,
  color: Paint,
  { flat = false, eyelets = false }: LaceOptions = {},
): void {
  const step = (high - low) / count,
    rad = flat ? 0.011 : 0.006;
  for (let k = 0; k < count; k++) {
    const lo = low + k * step,
      hi = lo + step * 0.8;
    const w = width * (1 - (0.11 * k) / count);
    if (flat) {
      strand(
        ankle,
        onVamp(
          rows,
          [
            [-w, lo],
            [0, (lo + hi) / 2 + 0.004],
            [w, hi],
          ],
          0.012,
        ),
        [0.009, 0.013, 0.009],
        [0.005, 0.006, 0.004],
        color,
        fine,
      );
    } else {
      for (const side of [-1, 1]) {
        cord(
          ankle,
          onVamp(
            rows,
            [
              [side * -w, lo],
              [0, (lo + hi) / 2],
              [side * w, hi],
            ],
            side > 0 ? 0.016 : 0.008,
          ),
          [rad, rad * 1.2, rad],
          color,
          fine,
        );
      }
    }
    if (eyelets)
      for (const side of [-1, 1]) {
        const x = side * w,
          z = frontZ(rows, x, lo, 0.004);
        oval(ankle, METAL, [x, lo, z], [0.012, 0.01, 0.005], [0, side * 0.24, 0], 'metal', true);
      }
  }
}

export function vampStitch(
  ankle: Object3D,
  rows: readonly Section[],
  color: Paint,
  width = 0.108,
): void {
  const line: (readonly [number, number])[] = [
    [-width, -0.04],
    [-width * 1.08, -0.06],
    [-width * 0.86, -0.083],
    [-width * 0.43, -0.098],
    [0, -0.104],
    [width * 0.43, -0.098],
    [width * 0.86, -0.083],
    [width * 1.08, -0.06],
    [width, -0.04],
  ];
  cord(ankle, onVamp(rows, line), 0.005, color, { sides: 5, steps: 20 });
}

/** The pull loop at the back of the heel. */
export function backTab(ankle: Object3D, y: number, z: number, color: Paint): void {
  strand(
    ankle,
    [
      [0, y - 0.066, z],
      [0, y - 0.01, z - 0.018],
      [0, y + 0.022, z - 0.011],
      [0, y + 0.027, z + 0.009],
      [0, y - 0.005, z + 0.018],
    ],
    [0.016, 0.02, 0.02, 0.02, 0.016],
    [0.006, 0.007, 0.007, 0.007, 0.006],
    color,
    { out: [0, 0, -1], sides: 6, steps: 12 },
  );
}

export function bow(ankle: Object3D, center: Vec3, col: string): void {
  const p = group(ankle, ...center);
  p.rotation.x = -0.64;
  for (const s of [-1, 1]) {
    cord(
      p,
      [
        [0, 0, 0],
        [s * 0.044, 0.028, 0.002],
        [s * 0.071, 0.026, 0.003],
        [s * 0.068, 0.009, 0.004],
        [s * 0.045, 0, 0.004],
        [0, 0, 0.006],
      ],
      0.006,
      col,
      { sides: 6, steps: 11 },
    );
    cord(
      p,
      [
        [0, 0, 0.007],
        [s * 0.026, -0.018, 0.009],
        [s * 0.056, -0.038, 0.012],
      ],
      [0.006, 0.007, 0.003],
      col,
      fine,
    );
  }
  oval(p, pale(col, 0.13), [0, 0, 0.008], [0.016, 0.013, 0.009], null, 'soft', true);
}
