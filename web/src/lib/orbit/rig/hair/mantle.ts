import type { Object3D } from 'three';
import { PI, TAU, at, dark, mesh, pale, type Paint, type Vec3 } from '../kit';
import { geometryGrid, signedPow } from '../shapes';
import { lock } from './locks';
import { clip, mix, type Point } from './math';
import { scalp } from './scalp';

/** What shapes the surface of a long cut around the head. */
export interface MantleShape {
  end: number;
  amount: number;
  width: number;
  wave: number;
  drop: number;
}

export interface MantleSettings extends MantleShape {
  /** Half of the opening at the front, in radians. */
  border: number;
  /** A blunt, even hem instead of a tapered one. */
  blunt?: boolean;
  count?: number;
}

/** The point of a long cut at angle `a` and `v` from the hem (0) to the scalp (1). */
export function mantleShape(a: number, v: number, settings: MantleShape): Point {
  const { end, amount, width, wave, drop } = settings;
  const f = 1 - v,
    cs = Math.cos(a),
    sn = Math.sin(a);
  const hem = end + amount * (0.52 + 0.48 * Math.cos(7 * a + 0.6)) + 0.1 * Math.max(0, cs);
  const y = mix(hem, 1.02, v);
  const wavePhase = f * TAU * 1.19 + a * 0.79,
    ripple = wave * Math.sin(wavePhase) * Math.sin(PI * clip(v / 0.96, 0, 1));
  const wind = a + ripple * 0.57;
  const rx = 0.626 + 0.054 * Math.sin(PI * f) + f * width + ripple * 0.43;
  const rz = 0.512 + 0.06 * Math.sin(PI * f) + 0.04 * f + ripple * 0.31;
  const tuck = v < 0.052 ? 0.049 * (1 - v / 0.052) : 0;
  return [
    (rx - tuck) * signedPow(Math.sin(wind), 0.93) + sn * drop * f * f,
    y,
    -0.049 - 0.096 * f + (rz - tuck) * signedPow(Math.cos(wind), 0.93),
  ];
}

/** The same point as `mantleShape`, moved in to where the inner surface lies. */
function lining(a: number, v: number, settings: MantleShape): Point {
  const p = mantleShape(a, v, settings);
  p[0] -= 0.047 * Math.sin(a);
  p[2] -= 0.046 * Math.cos(a);
  p[1] += 0.011 * (1 - v);
  return p;
}

/** The point halfway between the inner and the outer surface, `f` of the way out. */
function between(inside: Point, outside: Point, f: number): number[] {
  return outside.map((x, k) => mix(at(inside, k), x, f));
}

// Looking up underneath a long cut reveals its inner surface; close the
// back curtain and its side edges so the wearer can turn through 360°.
function mantleSurfaces(parent: Object3D, c: Paint, settings: MantleSettings): void {
  const border = settings.border,
    span = TAU - 2 * border;
  const shell = geometryGrid(52, 21, (u, v) => mantleShape(border + span * u, v, settings), false);
  mesh(parent, shell, dark(c, 0.08));
  const inner = geometryGrid(42, 15, (u, v) => lining(border + span * (1 - u), v, settings), false);
  // The lining faces the key light through the gap between jaw and shoulders.
  mesh(parent, inner, dark(c, 0.72));
  const hem = geometryGrid(
    48,
    2,
    (u, v) => {
      const a = border + span * u;
      return between(lining(a, 0, settings), mantleShape(a, 0, settings), v);
    },
    false,
  );
  mesh(parent, hem, dark(c, 0.15));
  for (const side of [-1, 1]) {
    const a = side > 0 ? border : TAU - border;
    const edge = geometryGrid(
      2,
      16,
      (u, v) => {
        const f = side > 0 ? u : 1 - u;
        return between(lining(a, v, settings), mantleShape(a, v, settings), f);
      },
      false,
    );
    mesh(parent, edge, c);
  }
}

/** The locks that run from the crown down the surface of a long cut. */
function mantleLocks(parent: Object3D, c: Paint, settings: MantleSettings): void {
  const border = settings.border,
    span = TAU - 2 * border;
  const count = settings.count ?? 15;
  for (let i = 0; i < count; i++) {
    const a = border + (span * i) / (count - 1),
      path: Point[] = [];
    path.push(scalp(a - 0.12, 0.7, 0.09, 0.041));
    for (let j = 0; j <= 6; j++) {
      const v = 1 - j / 6,
        p = mantleShape(a, v, settings);
      p[0] += 0.023 * Math.sin(a);
      p[2] += 0.03 * Math.cos(a);
      if (j === 6) p[1] -= 0.027;
      path.push(p);
    }
    const width = settings.blunt ? 0.092 : 0.128;
    const widths = settings.blunt
      ? [0.019, width * 0.84, width, width, width * 0.88, 0.063, 0.011]
      : [0.016, width * 0.86, width, width * 0.96, width * 0.83, width * 0.46, 0.003];
    const out: Vec3 = [Math.sin(a), 0, Math.cos(a)];
    lock(
      parent,
      i % 3 === 0 ? pale(c, 0.028) : c,
      path,
      widths,
      [0.012, 0.034, 0.048, 0.055, 0.054, 0.032, 0.003],
      {
        out,
        steps: 23,
      },
    );
  }
}

export function mantle(parent: Object3D, c: Paint, settings: MantleSettings): void {
  mantleSurfaces(parent, c, settings);
  mantleLocks(parent, c, settings);
}
