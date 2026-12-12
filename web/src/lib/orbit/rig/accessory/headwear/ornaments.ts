import { SphereGeometry, type Object3D } from 'three';
import { CREAM, TAU, at, dark, mesh, pale, tint, type Paint } from '../../kit';
import { geometryGrid, profile } from '../../shapes';
import { bowMesh } from '../bow';
import { placed, ringAround } from '../helpers';
import { plate, starPoints, type Point2 } from '../plates';
import { headband } from './brims';

const CROWN_POINTS = 8;
const CROWN_ROWS: readonly (readonly [number, number, number, number])[] = [
  [0.969, 0.651, 0.549, 0],
  [0.989, 0.688, 0.587, 0],
  [1.112, 0.661, 0.566, 0],
  [1.138, 0.663, 0.57, 0.82],
  [1.156, 0.678, 0.574, 1],
  [1.158, 0.651, 0.552, 1],
  [1.122, 0.64, 0.543, 0.69],
  [0.996, 0.647, 0.543, 0],
];

/** How high the crown's rim rises at the angle `a`, in a saw of `CROWN_POINTS` teeth. */
function crownEdgeHeight(a: number): number {
  const phase = ((a / TAU) * CROWN_POINTS) % 1;
  return 0.185 * Math.pow(Math.abs(2 * phase - 1), 1.18);
}

export function crown(parent: Object3D, c: Paint): void {
  const n = CROWN_POINTS;
  mesh(
    parent,
    geometryGrid(n * 12, CROWN_ROWS.length - 1, (u, _v, j) => {
      const a = u * TAU,
        [y, rx, rz, w] = at(CROWN_ROWS, j),
        h = crownEdgeHeight(a);
      return [rx * Math.sin(a), y + w * h, rz * Math.cos(a) - 0.021];
    }),
    c,
    'metal',
  );
  ringAround(parent, 0.683, 0.585, 1.017, 0.016, pale(c, 0.4), { z: -0.021, surface: 'metal' });
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n,
      gem = placed(parent, 0.683 * Math.sin(a), 1.109, 0.581 * Math.cos(a) - 0.021, 0, a);
    const jewel = plate(
      gem,
      [
        [0, 0.061],
        [0.042, 0],
        [0, -0.061],
        [-0.042, 0],
      ],
      0.021,
      i % 2 ? '#8c80bf' : '#6ab4b4',
      { bevel: 0.006, surface: 'gloss' },
    );
    jewel.rotation.z = 0.025;
  }
}

const EAR_SHAPE: readonly Point2[] = [
  [-0.175, -0.095],
  [0.138, -0.119],
  [0.157, -0.057],
  [0.125, 0.318],
  [0.096, 0.34],
  [-0.165, 0.029],
];

export function ears(parent: Object3D, c: Paint): void {
  headband(parent, dark(c, 0.24), 0.029);
  for (const s of [-1, 1]) {
    const ear = placed(parent, s * 0.451, 1.297, -0.008, 0, s * 0.12, -s * 0.17);
    plate(
      ear,
      EAR_SHAPE.map(([x, y]): Point2 => [s * x, y]),
      0.103,
      c,
      { bevel: 0.025 },
    );
    const inner = plate(
      ear,
      EAR_SHAPE.map(([x, y]): Point2 => [s * (x * 0.65), y * 0.7 + 0.015]),
      0.013,
      tint(c, '#f3c0b4', 0.63),
      { bevel: 0.009 },
    );
    inner.position.z = 0.065;
  }
}

function petal(
  cluster: Object3D,
  color: Paint,
  [x, y, z]: readonly [number, number, number],
  [rx, ry, rz]: readonly [number, number, number],
  angle = 0,
): void {
  const leaf = mesh(cluster, new SphereGeometry(1, 8, 5), color);
  leaf.position.set(x, y, z);
  leaf.scale.set(rx, ry, rz);
  leaf.rotation.z = angle;
}

/** One daisy: five petals round a yolk, and a leaf. */
function daisy(flower: Object3D, c: Paint, i: number): void {
  const size = 0.056 + (i % 4 === 0 ? 0.016 : 0);
  for (let j = 0; j < 5; j++) {
    const q = (TAU * j) / 5;
    petal(
      flower,
      i % 3 === 0 ? CREAM : pale(c, (i % 2) * 0.16),
      [size * 0.62 * Math.cos(q), size * 0.62 * Math.sin(q), 0.012],
      [size * 0.65, size * 0.48, 0.016],
      q,
    );
  }
  petal(flower, '#e8af55', [0, 0, 0.032], [size * 0.42, size * 0.42, 0.018]);
  petal(flower, '#7ea27b', [0.054, -0.024, -0.006], [0.047, 0.019, 0.011], -0.45);
}

export function wreath(parent: Object3D, c: Paint): void {
  ringAround(parent, 0.726, 0.613, 0.983, 0.021, '#678862', {
    z: -0.025,
    rise: (a) => 0.038 * Math.sin(a - 0.5),
  });
  for (let i = 0; i < 13; i++) {
    const a = (TAU * i) / 13,
      z = 0.612 * Math.cos(a) - 0.025,
      y = 0.974 + 0.042 * Math.sin(a - 0.5);
    daisy(placed(parent, 0.726 * Math.sin(a), y, z, -0.16, a, 0.25 * Math.sin(2 * a)), c, i);
  }
}

const GLINTS: readonly (readonly [number, number, number, number])[] = [
  [-0.519, 0.044, 0.132, 0.06],
  [0.384, -0.038, 0.286, 0.039],
  [0.506, 0.036, -0.069, 0.028],
];

export function halo(parent: Object3D, c: Paint): void {
  const ring = placed(parent, 0, 1.723, -0.035, 0.2, 0, -0.035);
  ringAround(ring, 0.526, 0.399, 0, 0.03, c, { z: 0, surface: 'metal' });
  ringAround(ring, 0.513, 0.385, 0.014, 0.009, pale(c, 0.62), { z: 0, surface: 'metal' });
  for (const [x, y, z, r] of GLINTS) {
    const glint = placed(ring, x, y, z, -0.17, 0);
    plate(glint, starPoints(r, 0.3, 4), 0.012, pale(c, 0.64), { bevel: 0.001, surface: 'gloss' });
  }
}

export function ribbon(parent: Object3D, c: Paint): void {
  headband(parent, dark(c, 0.27), 0.021);
  const knot = placed(parent, -0.425, 1.341, 0.102, -0.1, -0.28, 0.4);
  bowMesh(knot, c, 1.25);
  for (const s of [-1, 1]) {
    const tail = plate(
      knot,
      [
        [0, 0.02],
        [s * 0.07, 0.009],
        [s * 0.159, -0.184],
        [s * 0.094, -0.158],
        [s * 0.077, -0.216],
        [-s * 0.008, -0.032],
      ],
      0.028,
      dark(c, 0.11),
      { bevel: 0.008 },
    );
    tail.position.z = -0.03;
  }
}

/** The curved horn at one side of the head: a section list that bends toward the tip. */
function hornRows(s: number): readonly (readonly [number, number, number, number, number])[] {
  return [
    [-0.077, 0.137, 0.131, 0, 0],
    [0, 0.141, 0.137, 0, 0],
    [0.097, 0.119, 0.117, -0.009, s * 0.035],
    [0.188, 0.087, 0.081, -0.042, s * 0.093],
    [0.26, 0.049, 0.048, -0.088, s * 0.141],
    [0.299, 0.02, 0.022, -0.126, s * 0.163],
    [0.305, 0.004, 0.005, -0.155, s * 0.164],
  ];
}

export function horns(parent: Object3D, c: Paint): void {
  headband(parent, dark(c, 0.53), 0.024);
  for (const s of [-1, 1]) {
    const horn = placed(parent, s * 0.478, 1.245, -0.017, 0, 0, -s * 0.06);
    profile(horn, hornRows(s), c, { segments: 24 });
    profile(
      horn,
      [
        [0.009, 0.143, 0.138, 0.0, s * 0.002],
        [0.022, 0.144, 0.139, -0.002, s * 0.005],
        [0.037, 0.137, 0.132, -0.002, s * 0.009],
      ],
      dark(c, 0.27),
      { segments: 24 },
    );
    profile(
      horn,
      [
        [0.082, 0.125, 0.124, -0.007, s * 0.032],
        [0.095, 0.124, 0.122, -0.009, s * 0.036],
        [0.103, 0.117, 0.116, -0.012, s * 0.042],
      ],
      pale(c, 0.16),
      { segments: 24 },
    );
  }
}
