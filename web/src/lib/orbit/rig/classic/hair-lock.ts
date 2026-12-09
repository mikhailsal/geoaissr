import type { Object3D } from 'three';
import { TAU, at, mesh, pale, vector, type Paint, type Vec3 } from '../kit';
import { FACE_POW, faceSection } from '../face-surface';
import { geometryGrid, signedPow, splineValue, strand } from '../shapes';

/** The four hairstyles that existed before the hair catalogue. */
export type ClassicHairStyle = 'swoop' | 'curls' | 'bob' | 'buns';

const CLASSIC_HAIR: readonly string[] = ['swoop', 'curls', 'bob', 'buns'];
export function isClassicHair(id: string): id is ClassicHairStyle {
  return CLASSIC_HAIR.includes(id);
}

/** The point the locks of a head lie around. */
export const HEAD_CENTER: Vec3 = [0, 0.65, -0.026];

/** The scalp: a cap that follows the face section at each height and stops at the hairline. */
export function hairCap(parent: Object3D, col: Paint, style: ClassicHairStyle): void {
  const geom = geometryGrid(52, 18, (u, v) => {
    const a = u * TAU,
      front = Math.cos(a),
      side = Math.sin(a);
    const temple = style === 'swoop' ? 0.45 : 0.28;
    const bound =
      style === 'bob'
        ? 2.16 - 1.19 * Math.pow(Math.max(0, front), 3)
        : 1.78 - 0.55 * front - temple * Math.pow(Math.max(0, front), 2) + 0.03 * Math.cos(3 * a);
    const theta = (1 - v) * bound + 0.003;
    const st = Math.sin(theta),
      y = 0.614 + 0.735 * Math.cos(theta);
    const [, skinX, skinZ, offset] = faceSection(y);
    const rx = Math.max(0.699 * st, (skinX + 0.029) * Math.min(1, st * 8));
    const rz = Math.max(0.599 * st, (skinZ + 0.027) * Math.min(1, st * 8));
    return [rx * signedPow(side, FACE_POW), y, offset + rz * signedPow(front, FACE_POW)];
  });
  mesh(parent, geom, col);
}

/** A tapered lock of hair; `ridge` adds a lighter highlight strand along its outer side. */
export function lock(
  parent: Object3D,
  points: readonly Vec3[],
  w: readonly number[],
  d: readonly number[],
  col: Paint,
  ridge = false,
  center: Vec3 = HEAD_CENTER,
): void {
  strand(parent, points, w, d, col, { center, sides: 12, steps: 20 });
  if (!ridge) return;
  const r: Vec3[] = [];
  for (let i = 1; i < points.length; i++) {
    const p = vector(at(points, i)),
      n = p.clone().sub(vector(center)).normalize();
    p.addScaledVector(n, splineValue(d, i / (points.length - 1)) * 0.89);
    r.push([p.x, p.y, p.z]);
  }
  if (r.length > 2)
    strand(
      parent,
      r,
      [0.002, 0.009, 0.006, 0.001],
      [0.001, 0.004, 0.003, 0.0005],
      pale(col, 0.036),
      { center, sides: 6, steps: 15 },
    );
}

/** The hair that hangs round the back and the sides of the head, under the swoop and the bob. */
export function backLocks(parent: Object3D, c: Paint, style: ClassicHairStyle): void {
  for (let i = 0; i < 11; i++) {
    const a = 1.2 + (i * (TAU - 2.4)) / 10,
      sn = Math.sin(a),
      cs = Math.cos(a);
    const long = style === 'bob' ? 0.17 : 0.37;
    const end = long + (1 + Math.cos(a)) * 0.07 + 0.037 * Math.sin(i * 2);
    const pts: Vec3[] = [
      [0.39 * sn, 0.995 + 0.19 * Math.sin(a * 0.55), -0.02 + 0.34 * cs],
      [0.57 * Math.sin(a + 0.04), 1.02, -0.026 + 0.48 * Math.cos(a + 0.04)],
      [0.674 * Math.sin(a + 0.05), 0.825, -0.034 + 0.58 * Math.cos(a + 0.05)],
      [
        (0.699 + (style === 'bob' ? 0.022 : 0)) * Math.sin(a + 0.065),
        0.574,
        -0.031 + 0.589 * Math.cos(a + 0.065),
      ],
      [
        (style === 'bob' ? 0.697 : 0.664) * Math.sin(a + 0.08),
        end + 0.075,
        -0.033 + (style === 'bob' ? 0.59 : 0.54) * Math.cos(a + 0.08),
      ],
      [
        (style === 'bob' ? 0.638 : 0.612) * Math.sin(a + 0.1),
        end,
        -0.018 + 0.52 * Math.cos(a + 0.1),
      ],
    ];
    lock(
      parent,
      pts,
      [0.025, 0.13, 0.161, 0.164, 0.098, 0.005],
      [0.025, 0.046, 0.061, 0.055, 0.042, 0.003],
      i % 3 === 0 ? pale(c, 0.012) : c,
      style === 'bob' && i % 3 === 0,
    );
  }
}
