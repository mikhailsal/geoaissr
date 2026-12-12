import type { Object3D } from 'three';
import { PI, at, dark, group, mesh, patch, type Paint } from '../kit';
import { cord, geometryGrid, profile, signedPow, type Section } from '../shapes';
import { pantOptions } from './constants';

/**
 * A stripe uses the same section radii as the garment, so its ends stay attached to each
 * animated thigh and calf when the knee bends.
 */
export function surfaceStrip(
  parent: Object3D,
  rows: readonly Section[],
  angle: number,
  angleWidth: number,
  color: Paint,
  power = 0.86,
): void {
  const geom = geometryGrid(
    4,
    rows.length - 1,
    (u, _v, j) => {
      const [y, rx, rz, cz = 0, cx = 0] = at(rows, j);
      const a = angle + (u - 0.5) * angleWidth;
      return [
        cx + (rx + 0.003) * signedPow(Math.sin(a), power),
        y,
        cz + (rz + 0.003) * signedPow(Math.cos(a), power),
      ];
    },
    false,
  );
  mesh(parent, geom, color);
}

export function rolledHem(
  parent: Object3D,
  y: number,
  rx: number,
  rz: number,
  col: Paint,
  depth = 0.038,
): void {
  profile(
    parent,
    [
      [y - 0.004, rx * 0.88, rz * 0.88],
      [y, rx, rz],
      [y + 0.008, rx + 0.004, rz + 0.004],
      [y + depth, rx + 0.001, rz + 0.002],
      [y + depth + 0.004, rx * 0.95, rz * 0.95],
    ],
    col,
    pantOptions,
  );
}

export function pocketArc(upper: Object3D, s: number, col: Paint): void {
  cord(
    upper,
    [
      [s * 0.016, -0.016, 0.162],
      [s * 0.048, -0.067, 0.165],
      [s * 0.092, -0.096, 0.148],
      [s * 0.143, -0.108, 0.108],
    ],
    [0.003, 0.007, 0.007, 0.002],
    col,
    { sides: 5, steps: 11 },
  );
}

export function backPocket(upper: Object3D, s: number, col: string, thread: Paint): void {
  const p = group(upper, s * 0.021, -0.111, -0.158);
  p.rotation.y = PI - s * 0.18;
  patch(p, dark(col, 0.08), [0, 0, 0.003], [0.147, 0.122, 0.012], 0.015);
  cord(
    p,
    [
      [-0.063, 0.035, 0.012],
      [-0.062, -0.029, 0.014],
      [0, -0.051, 0.015],
      [0.063, -0.029, 0.014],
      [0.063, 0.035, 0.012],
    ],
    0.004,
    thread,
    { sides: 5, steps: 11 },
  );
}
