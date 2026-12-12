import type { Object3D } from 'three';
import { at, dark, pale, oval, patch, type Paint, type Vec3 } from '../kit';
import { cord, profile, type Section } from '../shapes';
import { cloth, seam, stripe, surfacePoint, type Point2, type TopArtist } from './garment';
import { inset, diamond } from './inset';
import { buttons, collarRing, pocket, waistBelt, zipper } from './trim';
import { ivory, brass } from './palette';
import { tight, jacket, longCoat, uniform } from './profiles';

export function track(root: Object3D, col: Paint): void {
  const s = cloth(root, uniform, col, 0.91);
  stripe(s, -0.027, 0.056, dark(col, 0.55), 0.009);
  collarRing(s, dark(col, 0.32), 0.92, 0.065);
  for (const side of [-1, 1]) {
    inset(
      s,
      [
        [-0.338, 0.692],
        [-0.318, 0.617],
        [0, 0.463],
        [0.318, 0.617],
        [0.338, 0.692],
        [0, 0.535],
      ],
      ivory,
      { side },
    );
    inset(
      s,
      [
        [-0.303, 0.606],
        [-0.291, 0.577],
        [0, 0.432],
        [0.291, 0.577],
        [0.303, 0.606],
        [0, 0.466],
      ],
      dark(col, 0.48),
      { side, lift: 0.016 },
    );
  }
  zipper(s, [
    [0, 0.004],
    [0, 0.227],
    [0, 0.451],
    [0, 0.652],
    [0, 0.803],
  ]);
  for (const sign of [-1, 1])
    seam(
      s,
      [
        [sign * 0.18, 0.096],
        [sign * 0.213, 0.172],
        [sign * 0.262, 0.252],
      ],
      dark(col, 0.6),
      0.01,
    );
}

export function slicker(root: Object3D, col: Paint): void {
  const s = cloth(root, longCoat, col, 0.92);
  oval(root, dark(col, 0.15), [0, 0.794, -0.158], [0.317, 0.204, 0.175], [0.27, 0, 0]);
  collarRing(s, dark(col, 0.3), 0.889, 0.42);
  inset(
    s,
    [
      [-0.053, -0.111],
      [0.048, -0.111],
      [0.046, 0.755],
      [-0.047, 0.779],
    ],
    pale(col, 0.095),
    { lift: 0.018 },
  );
  buttons(s, 0.007, [-0.034, 0.145, 0.335, 0.525, 0.697], '#756451', 0.015);
  for (const sign of [-1, 1]) pocket(s, sign * 0.232, 0.154, 0.157, 0.179, dark(col, 0.11), true);
  stripe(s, -0.119, -0.104, '#e9d9aa', 0.007);
  inset(
    s,
    [
      [-0.314, 0.709],
      [0.314, 0.709],
      [0.321, 0.589],
      [0, 0.527],
      [-0.321, 0.589],
    ],
    pale(col, 0.09),
    { side: -1 },
  );
  seam(
    s,
    [
      [-0.311, 0.594],
      [0, 0.532],
      [0.311, 0.594],
    ],
    dark(col, 0.28),
    0.006,
    -1,
    0.021,
  );
}

export function spacesuit(root: Object3D, col: Paint): void {
  const s = cloth(root, jacket, col, 0.87);
  stripe(s, 0.028, 0.112, '#606572', 0.013);
  stripe(s, 0.049, 0.07, '#c18f5b', 0.019);
  collarRing(s, '#5a5c6b', 0.9);
  profile(
    root,
    [
      [0.867, 0.199, 0.16],
      [0.882, 0.2, 0.162],
      [0.899, 0.194, 0.156],
    ],
    '#e7a65d',
  );
  const panelPos = surfacePoint(s, 0, 0.543, 1, 0.024);
  patch(root, '#505765', panelPos, [0.29, 0.208, 0.05], 0.038);
  patch(
    root,
    '#a7b9b4',
    [0, panelPos[1] + 0.025, panelPos[2] + 0.035],
    [0.224, 0.105, 0.025],
    0.018,
  );
  patch(
    root,
    '#556a70',
    [-0.04, panelPos[1] + 0.031, panelPos[2] + 0.051],
    [0.096, 0.062, 0.006],
    0.009,
  );
  const lights = ['#d78558', '#e6bc72', '#a1c5ba'];
  for (let i = 0; i < 3; i++) {
    const x = -0.068 + i * 0.068;
    oval(
      root,
      at(lights, i),
      [x, 0.481, panelPos[2] + 0.035],
      [0.018, 0.018, 0.01],
      null,
      'soft',
      true,
    );
  }
  for (const sign of [-1, 1]) {
    const p = surfacePoint(s, sign * 0.188, 0.293, 1, 0.021);
    oval(root, '#666979', p, [0.047, 0.05, 0.025], null, 'metal', true);
    cord(
      root,
      [
        [p[0], p[1], p[2] + 0.02],
        [sign * 0.238, 0.207, 0.246],
        [sign * 0.326, 0.158, 0.2],
        [sign * 0.378, 0.184, 0.121],
        [sign * 0.383, 0.233, 0.082],
      ],
      0.017,
      '#b09b80',
      { steps: 12, sides: 8 },
    );
  }
  patch(root, '#6f7480', [0, 0.449, -0.24], [0.374, 0.472, 0.115], 0.05);
  patch(root, pale(col, 0.1), [0, 0.454, -0.311], [0.329, 0.404, 0.057], 0.042);
  for (const sign of [-1, 1])
    patch(root, '#dc9655', [sign * 0.107, 0.451, -0.346], [0.03, 0.337, 0.011], 0.009);
}

/** The sections of the breastplate, from the lower edge to the gorget. */
const breastplate: readonly Section[] = [
  [0.186, 0.321, 0.211],
  [0.22, 0.351, 0.23],
  [0.305, 0.373, 0.251],
  [0.456, 0.399, 0.268],
  [0.603, 0.405, 0.263],
  [0.702, 0.369, 0.226],
  [0.781, 0.283, 0.187],
  [0.836, 0.193, 0.144],
];

/** The three overlapping plates below the breastplate. */
function knightFaulds(root: Object3D, col: Paint): void {
  const rings: Vec3[] = [
    [-0.076, 0.018, 0.374],
    [0.003, 0.096, 0.361],
    [0.081, 0.171, 0.345],
  ];
  for (const [low, high, wide] of rings) {
    profile(
      root,
      [
        [low, 0.92 * wide, 0.207],
        [low + 0.014, wide, 0.234],
        [high - 0.011, wide * 0.983, 0.227],
        [high, wide * 0.95, 0.216],
      ],
      dark(col, 0.26),
      { power: 0.82, surface: 'metal' },
    );
    profile(
      root,
      [
        [low + 0.016, wide + 0.002, 0.236],
        [low + 0.028, wide, 0.235],
      ],
      pale(col, 0.22),
      { power: 0.82 },
    );
  }
}

export function knight(root: Object3D, col: Paint): void {
  const s = cloth(root, tight, '#4b454b', 0.88);
  const plate = cloth(root, breastplate, col, 0.76, 'metal');
  stripe(plate, 0.214, 0.243, dark(col, 0.42));
  stripe(plate, 0.246, 0.259, brass);
  collarRing(plate, dark(col, 0.28), 0.887);
  const edge: Point2[] = [
    [-0.323, 0.628],
    [0, 0.496],
    [0.323, 0.628],
  ];
  seam(plate, edge, pale(col, 0.45), 0.01, 1, 0.016);
  inset(
    plate,
    [
      [0, 0.715],
      [-0.151, 0.62],
      [-0.119, 0.49],
      [0, 0.369],
      [0.119, 0.49],
      [0.151, 0.62],
    ],
    dark(col, 0.22),
    { lift: 0.026, surface: 'metal' },
  );
  diamond(plate, 0, 0.554, 0.069, 0.126, brass, 1, 0.039);
  for (const side of [-1, 1]) {
    inset(
      plate,
      [
        [side * 0.016, 0.797],
        [side * 0.083, 0.794],
        [side * 0.273, 0.586],
        [side * 0.273, 0.539],
      ],
      '#716056',
      { side: -1, lift: 0.017 },
    );
  }
  knightFaulds(root, col);
  waistBelt(s, 0.144, 0.206, '#715748');
}

/** The tops of this family by outfit id. */
export const outerwearTops: readonly (readonly [string, TopArtist])[] = [
  ['track', track],
  ['knight', knight],
  ['spacesuit', spacesuit],
  ['slicker', slicker],
];
