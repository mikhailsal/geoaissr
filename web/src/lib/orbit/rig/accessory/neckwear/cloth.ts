import type { Object3D } from 'three';
import { PI, TAU, at, dark, mesh, pale, patch, type Paint, type Vec3 } from '../../kit';
import { cord, geometryGrid, profile } from '../../shapes';
import { bowMesh } from '../bow';
import { loop, placed, type Ring } from '../helpers';
import { plate, starPoints, type Point2 } from '../plates';

export function neckBand(chest: Object3D, c: Paint, rx = 0.231, rz = 0.185): void {
  profile(
    chest,
    [
      [0.832, rx * 0.97, rz * 0.97, 0.008],
      [0.85, rx, rz, 0.011],
      [0.901, rx * 0.98, rz * 0.97, 0.008],
      [0.911, rx * 0.93, rz * 0.91, 0.007],
    ],
    c,
    { segments: 36 },
  );
}

/** The folded triangle of cloth that hangs over the chest. */
function bandanaPleat(chest: Object3D, c: Paint): void {
  const pleat = geometryGrid(48, 6, (u, v) => {
    const a = u * TAU,
      f = Math.max(0, Math.cos(a)),
      outer = 0.774 - 0.251 * f ** 7 + 0.013 * Math.cos(3 * a);
    const rx = 0.253 + (1 - v) * (0.054 + 0.034 * f),
      rz = 0.19 + (1 - v) * (0.044 + 0.06 * f);
    return [
      rx * Math.sin(a),
      outer + (0.941 - outer) * v,
      (rz + 0.005 * Math.sin(v * PI * 2 + 2 * a)) * Math.cos(a) + 0.01,
    ];
  });
  mesh(chest, pleat, c);
}

function bandanaHem(chest: Object3D, c: Paint): void {
  const hem: Vec3[] = [];
  for (let i = 0; i < 44; i++) {
    const a = (TAU * i) / 44,
      f = Math.max(0, Math.cos(a));
    hem.push([
      (0.308 + 0.034 * f) * Math.sin(a),
      0.785 - 0.238 * f ** 7 + 0.013 * Math.cos(3 * a),
      (0.237 + 0.06 * f) * Math.cos(a) + 0.012,
    ]);
  }
  loop(chest, hem, 0.006, pale(c, 0.5), 'soft', 58);
}

const BANDANA_MOTIFS: readonly Ring[] = [
  [-0.119, 0.75, 0.016],
  [0.033, 0.665, 0.014],
  [0.143, 0.808, 0.015],
  [-0.045, 0.819, 0.014],
];

export function bandana(chest: Object3D, c: Paint): void {
  bandanaPleat(chest, c);
  neckBand(chest, pale(c, 0.1), 0.253, 0.199);
  bandanaHem(chest, c);
  for (const [x, y, sz] of BANDANA_MOTIFS) {
    const motif = placed(chest, x, y, 0.287 - 0.03 * Math.abs(x / 0.15), -0.2, x * 0.62);
    plate(motif, starPoints(sz, 0.44, 4), 0.003, pale(c, 0.51), { bevel: 0 });
  }
  const knot = placed(chest, -0.114, 0.868, -0.193, 0, PI, -0.3);
  bowMesh(knot, c, 0.41);
}

const SCARF_ROWS: readonly Ring[] = [
  [0.793, 0.23, 0.174],
  [0.817, 0.272, 0.211],
  [0.849, 0.28, 0.216],
  [0.885, 0.264, 0.206],
  [0.92, 0.258, 0.202],
  [0.952, 0.224, 0.176],
  [0.961, 0.19, 0.153],
];

/** One hanging end of the scarf, `long` long, with a fringe. */
function scarfTail(chest: Object3D, c: Paint, side: number, long: number): void {
  const q = placed(chest, side * 0.109, 0.813, 0.199, 0, side * 0.23, side * 0.16);
  const outline: readonly Point2[] = [
    [-0.068, 0.035],
    [0.075, 0.046],
    [0.085, -0.115],
    [0.062, -long],
    [0.016, -long - 0.024],
    [-0.044, -long - 0.018],
    [-0.083, -long + 0.007],
    [-0.063, -0.137],
  ];
  const tail = plate(q, outline, 0.042, c, { bevel: 0.009 });
  tail.rotation.x = -0.24;
  const baseZ = 0.024 + long * 0.23;
  patch(
    q,
    pale(c, 0.43),
    [0.002, -long + 0.032, baseZ - 0.004],
    [0.126, 0.022, 0.006],
    0.003,
    [-0.24, 0, 0],
  );
  for (const x of [-0.043, -0.015, 0.014, 0.042]) {
    cord(
      q,
      [
        [x, -long + 0.002, baseZ - 0.017],
        [x + side * 0.005, -long - 0.034, baseZ - 0.013],
        [x + side * 0.008, -long - 0.05, baseZ - 0.012],
      ],
      0.008,
      pale(c, 0.28),
      { steps: 5, sides: 5 },
    );
  }
}

export function scarf(chest: Object3D, c: Paint): void {
  profile(
    chest,
    SCARF_ROWS.map(([y, x, z]): [number, number, number, number] => [y, x, z, 0.007]),
    c,
    { segments: 42 },
  );
  const seam: Vec3[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (TAU * i) / 40;
    seam.push([0.27 * Math.sin(a), 0.866 + 0.027 * Math.sin(a + 0.3), 0.211 * Math.cos(a) + 0.009]);
  }
  loop(chest, seam, 0.009, dark(c, 0.27), 'soft', 46);
  scarfTail(chest, c, -1, 0.365);
  scarfTail(chest, c, 1, 0.214);
}

export function bowTie(chest: Object3D, c: Paint): void {
  neckBand(chest, dark(c, 0.3));
  const bow = placed(chest, 0, 0.862, 0.218, -0.13, 0, -0.035);
  bowMesh(bow, c, 0.82);
}

/** The tie's centre line: height, half width and depth at each section. */
const TIE_PATH: readonly Ring[] = [
  [0.293, 0.012, 0.273],
  [0.367, 0.064, 0.278],
  [0.635, 0.041, 0.275],
  [0.752, 0.032, 0.24],
  [0.813, 0.03, 0.209],
];

export function silkTie(chest: Object3D, c: Paint): void {
  neckBand(chest, dark(c, 0.38));
  // Each section lies at the depth of the upper garment, so the tie drapes against it.
  const g = geometryGrid(
    4,
    TIE_PATH.length - 1,
    (u, _v, j) => {
      const [y, width, z] = at(TIE_PATH, j),
        x = (u * 2 - 1) * width;
      return [x, y, z + 0.011 * (1 - Math.abs(2 * u - 1))];
    },
    false,
  );
  mesh(chest, g, c);
  for (const side of [-1, 1])
    cord(
      chest,
      TIE_PATH.map(([y, width, z]): Vec3 => [side * width, y, z]),
      0.0045,
      dark(c, 0.2),
      { steps: 13, sides: 5 },
    );
  const knot = placed(chest, 0, 0.839, 0.22, -0.21);
  plate(
    knot,
    [
      [-0.059, 0.042],
      [0.057, 0.042],
      [0.043, -0.009],
      [0.022, -0.04],
      [-0.019, -0.04],
      [-0.041, -0.012],
    ],
    0.047,
    dark(c, 0.15),
    { bevel: 0.007 },
  );
  for (const y of [0.424, 0.483]) {
    const q = placed(chest, 0, y, 0.288);
    patch(q, pale(c, 0.32), [0, 0, 0], [0.085, 0.015, 0.004], 0.002, [0, 0, 0.32]);
  }
}
