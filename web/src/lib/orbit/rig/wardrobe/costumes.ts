import { BufferAttribute, Color, Group, type Object3D } from 'three';
import { TAU, dark, pale, tint, group, mesh, oval, type Paint, type Vec3 } from '../kit';
import { cord, profile, geometryGrid, type Section } from '../shapes';
import { cloth, section, seam, stripe, surfacePoint, type Point2, type TopArtist } from './garment';
import { inset, mirrored, star, diamond } from './inset';
import { button, pocket, waistBelt } from './trim';
import { ivory, brass } from './palette';
import { tight, shirt, elongated } from './profiles';

export function overalls(root: Object3D, col: Paint): void {
  const s = cloth(root, shirt, '#e8d4b7');
  stripe(s, -0.017, 0.217, col, 0.011);
  const bib: Point2[] = [
    [-0.266, 0.164],
    [-0.269, 0.522],
    [-0.211, 0.607],
    [-0.181, 0.738],
    [0.181, 0.738],
    [0.211, 0.607],
    [0.269, 0.522],
    [0.266, 0.164],
  ];
  inset(s, bib, col, { lift: 0.026 });
  mirrored(
    s,
    [
      [0.093, 0.719],
      [0.158, 0.841],
      [0.229, 0.82],
      [0.184, 0.677],
    ],
    dark(col, 0.1),
    { lift: 0.033 },
  );
  pocket(s, 0, 0.541, 0.245, 0.163, dark(col, 0.19), false, 0.025);
  seam(
    s,
    [
      [-0.118, 0.603],
      [0, 0.609],
      [0.118, 0.603],
    ],
    pale(col, 0.25),
    0.006,
    1,
    0.051,
  );
  for (const sign of [-1, 1]) {
    button(s, sign * 0.143, 0.713, brass, 0.022, 1, 0.042);
    seam(
      s,
      [
        [sign * 0.257, 0.193],
        [sign * 0.253, 0.398],
        [sign * 0.257, 0.513],
        [sign * 0.204, 0.605],
      ],
      pale(col, 0.27),
      0.005,
      1,
      0.034,
    );
    inset(
      s,
      [
        [sign * 0.126, 0.838],
        [sign * 0.209, 0.812],
        [-sign * 0.077, 0.211],
        [-sign * 0.162, 0.202],
      ],
      col,
      { side: -1, lift: 0.015 + (sign > 0 ? 0.009 : 0) },
    );
  }
  button(s, 0, 0.457, brass, 0.014, -1, 0.038);
}

export function wrap(root: Object3D, col: Paint): void {
  const s = cloth(root, elongated, col, 0.94);
  inset(
    s,
    [
      [-0.17, 0.836],
      [-0.105, 0.846],
      [0.289, 0.38],
      [0.251, 0.314],
    ],
    ivory,
    { lift: 0.018 },
  );
  inset(
    s,
    [
      [0.171, 0.842],
      [0.107, 0.832],
      [-0.224, 0.399],
      [-0.184, 0.312],
    ],
    pale(col, 0.35),
    { lift: 0.026 },
  );
  stripe(s, 0.198, 0.333, tint(col, '#4a304c', 0.76), 0.017);
  stripe(s, 0.246, 0.273, '#e2bd82', 0.022);
  diamond(s, 0.151, 0.257, 0.034, 0.027, brass, 1, 0.037);
  for (const sign of [-1, 1]) {
    const x = sign * 0.22;
    for (let i = 0; i < 3; i++) {
      const xx = x + sign * (i % 2) * 0.038,
        y = -0.086 + i * 0.064;
      seam(
        s,
        [
          [xx - 0.026, y],
          [xx, y + 0.023],
          [xx + 0.026, y],
        ],
        ivory,
        0.006,
        sign,
        0.017,
      );
    }
  }
  const y = 0.275,
    z = surfacePoint(s, 0, y, -1, 0.047)[2];
  for (const sign of [-1, 1])
    oval(
      root,
      pale(col, 0.22),
      [sign * 0.082, y, z],
      [0.102, 0.066, 0.035],
      [0, 0.12 * sign, 0.27 * sign],
    );
  oval(root, brass, [0, y, z - 0.025], [0.035, 0.038, 0.025], null, 'soft', true);
}

/** The outer cloth stays on its own joint when the chest meshes are merged. */
export function ponchoOf(chest: Group): Group | null {
  const layer = chest.children.find((child) => child.userData.poncho === true);
  return layer instanceof Group ? layer : null;
}

function patternedCloth(layer: Group, col: Paint, point: (u: number, t: number) => Vec3): void {
  // Dye the grid itself so pressing the fabric cannot bury a stripe under it.
  const rows: [number, Paint, number][] = [[0, col, 0]];
  function band(t: number, h: number, paint: Paint, zig = 0): void {
    rows.push(
      [t - 0.004, col, zig],
      [t, paint, zig],
      [t + h, paint, zig],
      [t + h + 0.004, col, zig],
    );
  }
  band(0.033, 0.027, ivory);
  band(0.109, 0.075, '#684d58', 0.038);
  band(0.224, 0.017, ivory, 0.024);
  for (let i = 3; i <= 7; i++) rows.push([i / 10, col, 0]);
  band(0.723, 0.026, pale(col, 0.35));
  band(0.772, 0.031, '#74545f');
  rows.push([0.87, col, 0], [0.94, col, 0], [1, col, 0]);
  const sides = 96;
  const colors = new Float32Array(3 * (sides + 1) * rows.length);
  rows.forEach(([, paint], j) => {
    const color = new Color(paint);
    for (let i = 0; i <= sides; i++) color.toArray(colors, 3 * (j * (sides + 1) + i));
  });
  const fabric = geometryGrid(sides, rows.length - 1, (u, _, j) => {
    const [t, , zig] = rows[j] ?? [0, col, 0];
    return point(u, t + zig * (1 - Math.abs(((u * 12) % 1) * 2 - 1)));
  });
  fabric.setAttribute('color', new BufferAttribute(colors, 3));
  mesh(layer, fabric, col, 'doubleSidedCloth');
}

export function poncho(root: Object3D, col: Paint): void {
  // Match the lining where an arm presses the outer cloth against the torso.
  // Taper the lining below the shoulder bands where a raised sleeve dents them.
  const lining: Section[] = tight.map(([y, x, z]) => [
    y,
    y >= 0.71 ? x * 0.76 : x,
    y >= 0.71 ? z * 0.79 : z,
  ]);
  cloth(root, lining, col);
  const layer = group(root, 0, 0, 0, true);
  layer.userData.poncho = true;
  // Cut up to the shoulder at the sides, keeping the two long points. Sample the
  // width at the actual height so the raised hem follows the chest, not the waist.
  const drape: Section[] = [
    [0.038, 0.517, 0.292],
    [0.38, 0.459, 0.268],
    [0.6, 0.407, 0.25],
    [0.71, 0.374, 0.229],
    [0.805, 0.282, 0.187],
    [0.861, 0.182, 0.139],
  ];
  const point = (u: number, t: number): Vec3 => {
    const a = TAU * u,
      cs = Math.cos(a),
      sn = Math.sin(a);
    const edge = 0.038 + 0.09 * sn ** 2 + 0.699 * sn ** 10;
    const y = edge + (0.861 - edge) * t;
    const [, rx, rz] = section(drape, y);
    const fold = Math.cos(10 * a) * 0.012 * (1 - t);
    return [(rx + fold) * sn, y, (rz + fold * 0.63) * cs];
  };
  patternedCloth(layer, col, point);
  // Keep the tassels in the same mesh so the drape moves them with the hem.
  for (let i = 0; i < 32; i++) {
    const u = (i + 0.5) / 32;
    const a = TAU * u;
    // Leave the arm openings free of tassels.
    if (Math.abs(Math.cos(a)) < 0.55) continue;
    const p = point(u, 0);
    cord(
      layer,
      [
        p,
        [p[0] + 0.007 * Math.sin(a), p[1] - 0.037, p[2] + 0.003 * Math.cos(a)],
        [p[0] + 0.013 * Math.sin(a), p[1] - 0.061, p[2] + 0.01 * Math.cos(a)],
      ],
      [0.009, 0.009, 0.004],
      i % 2 ? ivory : pale(col, 0.22),
      { sides: 5, steps: 5, surface: 'doubleSidedCloth' },
    );
  }
  profile(
    root,
    [
      [0.818, 0.214, 0.166],
      [0.852, 0.207, 0.16],
      [0.884, 0.181, 0.14],
      [0.887, 0.154, 0.119],
    ],
    '#66505a',
  );
}

export function folk(root: Object3D, col: Paint): void {
  const s = cloth(root, elongated, col, 0.92);
  const thread = '#f3c289',
    leaves = '#9bb89d';
  stripe(s, -0.146, -0.114, '#784854');
  stripe(s, -0.107, -0.085, thread);
  inset(
    s,
    [
      [-0.188, 0.816],
      [-0.136, 0.84],
      [0, 0.713],
      [0.136, 0.84],
      [0.188, 0.816],
      [0, 0.573],
    ],
    dark(col, 0.4),
  );
  seam(
    s,
    [
      [-0.17, 0.809],
      [0, 0.606],
      [0.17, 0.809],
    ],
    thread,
    0.011,
    1,
    0.022,
  );
  for (const side of [-1, 1]) {
    for (const sign of [-1, 1]) {
      const x = sign * 0.17;
      seam(
        s,
        [
          [x - 0.026, 0.161],
          [x + 0.018, 0.244],
          [x - 0.018, 0.337],
          [x + 0.013, 0.411],
        ],
        leaves,
        0.006,
        side,
      );
      for (let j = 0; j < 3; j++) {
        const y = 0.207 + j * 0.069,
          offset = sign * (j % 2 ? -0.024 : 0.027);
        diamond(s, x + offset, y, 0.02, 0.012, j === 1 ? leaves : thread, side, 0.017);
      }
    }
  }
  diamond(s, 0, 0.403, 0.027, 0.041, thread);
}

export function mage(root: Object3D, col: Paint): void {
  const s = cloth(root, elongated, col, 0.93),
    binding = '#d5b175';
  const hood = group(root, 0, 0.812, -0.035);
  profile(
    hood,
    [
      [-0.113, 0.328, 0.22],
      [-0.056, 0.35, 0.225],
      [0.018, 0.307, 0.205],
      [0.095, 0.238, 0.163],
      [0.143, 0.22, 0.159],
      [0.152, 0.193, 0.137],
    ],
    dark(col, 0.22),
    { gap: [0.5, 0.53, 0.5, 0.5, 0.52, 0.57], segments: 28 },
  );
  inset(
    s,
    [
      [-0.165, 0.821],
      [-0.088, 0.837],
      [0.198, 0.352],
      [0.137, 0.311],
    ],
    dark(col, 0.33),
    { lift: 0.02 },
  );
  seam(
    s,
    [
      [-0.13, 0.817],
      [-0.032, 0.645],
      [0.073, 0.477],
      [0.168, 0.329],
    ],
    binding,
    0.009,
    1,
    0.031,
  );
  waistBelt(s, 0.157, 0.241, tint(col, '#493a56', 0.66));
  stripe(s, -0.145, -0.119, binding, 0.008);
  stripe(s, -0.095, -0.084, dark(col, 0.41));
  const back: Point2[] = [
    [-0.132, 0.653],
    [-0.066, 0.532],
    [0.065, 0.575],
    [0.133, 0.453],
    [0.035, 0.369],
  ];
  seam(s, back, pale(col, 0.48), 0.0055, -1, 0.015);
  back.forEach(([x, y], i) => {
    star(s, x, y, i === 1 ? 0.033 : 0.022, binding, -1, 0.024);
  });
  star(s, -0.189, 0.513, 0.058, binding);
  diamond(s, -0.222, 0.41, 0.017, 0.028, pale(col, 0.61));
}

/** The tops of this family by outfit id. */
export const costumeTops: readonly (readonly [string, TopArtist])[] = [
  ['overalls', overalls],
  ['wrap', wrap],
  ['poncho', poncho],
  ['folk', folk],
  ['mage', mage],
];
