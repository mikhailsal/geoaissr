import type { Object3D } from 'three';
import { PI, TAU, at, dark, mesh, pale, type Paint, type Vec3 } from '../../kit';
import { cord, geometryGrid, profile } from '../../shapes';
import type { Ring } from '../helpers';

/** The cross-section of a rolled brim: where it lies between the crown and the edge, and its lift. */
const BRIM_SECTIONS: readonly (readonly [number, number])[] = [
  [0, -0.46],
  [0.91, -0.46],
  [0.985, -0.29],
  [1, 0],
  [0.979, 0.34],
  [0.92, 0.5],
  [0, 0.5],
];

// A closed rolled cloth brim has a separately lit underside when seen from below.
export function brim(
  parent: Object3D,
  inside: readonly [number, number],
  outside: readonly [number, number],
  y: number,
  color: Paint,
  lift: (a: number, t: number) => number = () => 0,
  thin = 0.038,
): void {
  mesh(
    parent,
    geometryGrid(56, BRIM_SECTIONS.length - 1, (u, _v, j) => {
      const [t, edge] = at(BRIM_SECTIONS, j),
        a = u * TAU;
      const rx = inside[0] + (outside[0] - inside[0]) * t,
        rz = inside[1] + (outside[1] - inside[1]) * t;
      return [rx * Math.sin(a), y + lift(a, t) + edge * thin, -0.026 + rz * Math.cos(a)];
    }),
    color,
  );
}

/** The band around the base of a crown. */
export function hatband(
  parent: Object3D,
  y: number,
  rx: number,
  rz: number,
  height: number,
  color: Paint,
): void {
  profile(
    parent,
    [
      [y, rx * 0.989, rz * 0.988, -0.025],
      [y + 0.008, rx, rz, -0.025],
      [y + height - 0.008, rx * 0.99, rz * 0.992, -0.025],
      [y + height, rx * 0.978, rz * 0.983, -0.025],
    ],
    color,
    { segments: 44 },
  );
}

/** A curved, forward-projecting bill: the back edge is buried in the band's front. */
export function capBill(parent: Object3D, color: Paint, y = 0.866): void {
  const W = 0.603,
    nx = 30,
    ny = 6;
  const position = (t: number, s: number, off: number): Vec3 => {
    const x = (t * 2 - 1) * W,
      u = x / W;
    const z = 0.24 + 0.16 * (1 - u * u) + s * (0.046 + 0.425 * (1 - u * u));
    return [x, y - 0.032 * u * u - 0.073 * s + 0.021 * Math.cos(PI * u) * s + off, z];
  };
  const layers: readonly (readonly [number, boolean])[] = [
    [0.012, false],
    [-0.012, true],
  ];
  for (const [off, bottom] of layers) {
    const g = geometryGrid(nx, ny, (u, v) => position(u, bottom ? v : 1 - v, off), false);
    mesh(parent, g, bottom ? dark(color, 0.32) : color);
  }
  const stitches: Vec3[] = [];
  for (let i = 0; i <= 26; i++) stitches.push(position(i / 26, 1, 0));
  cord(parent, stitches, 0.013, pale(color, 0.16), { steps: 40, sides: 6 });
  for (const s of [0, 1]) {
    const edge = [position(s, 0, 0), position(s, 0.5, 0), position(s, 1, 0)];
    cord(parent, edge, 0.012, color, { steps: 5, sides: 6 });
  }
}

/** The domed crown of a cap. */
export function capShell(parent: Object3D, color: Paint, base = 0.83): void {
  profile(
    parent,
    [
      [base - 0.015, 0.678, 0.562, -0.025],
      [base + 0.02, 0.713, 0.595, -0.025],
      [0.985, 0.689, 0.577, -0.024],
      [1.125, 0.62, 0.531, -0.02],
      [1.235, 0.507, 0.448, -0.023],
      [1.334, 0.349, 0.319, -0.024],
      [1.397, 0.158, 0.157, -0.024],
      [1.409, 0.007, 0.007, -0.024],
    ],
    color,
    { segments: 46 },
  );
}

const SEAM_ROWS: readonly Ring[] = [
  [0.702, 0.588, 0.889],
  [0.667, 0.566, 1.026],
  [0.585, 0.513, 1.16],
  [0.464, 0.418, 1.266],
  [0.3, 0.275, 1.361],
  [0.08, 0.08, 1.41],
];

export function capSeams(parent: Object3D, color: Paint): void {
  for (const a of [-2.73, -1.57, -0.48, 0.48, 1.57, 2.73]) {
    const pts = SEAM_ROWS.map(([rx, rz, y]): Vec3 => [
      rx * Math.sin(a),
      y,
      rz * Math.cos(a) - 0.023,
    ]);
    cord(parent, pts, 0.007, color, { steps: 14, sides: 5 });
  }
}

/** The arch that holds ears, bows and horns over the head. */
export function headband(parent: Object3D, c: Paint, width = 0.031): void {
  const points: Vec3[] = [];
  for (let i = 0; i <= 28; i++) {
    const a = (PI * i) / 28;
    points.push([0.702 * Math.cos(a), 0.527 + 0.872 * Math.sin(a), -0.055 + 0.042 * Math.sin(a)]);
  }
  cord(parent, points, width, c, { steps: 40, sides: 7 });
}
