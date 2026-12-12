import type { Object3D } from 'three';
import { dark, pale, group, oval, patch, type Paint } from '../kit';
import {
  cloth,
  seam,
  stripe,
  surfacePoint,
  type Garment,
  type Point2,
  type TopArtist,
} from './garment';
import { inset } from './inset';
import { buttons, collarRing, pocket, pointedCollar } from './trim';
import { ivory, brass } from './palette';
import { shirt, blouse, uniform } from './profiles';

/** The sailor collar over the chest and its square flap down the back. */
function sailorCollar(s: Garment, neck: Paint): void {
  inset(
    s,
    [
      [-0.292, 0.793],
      [-0.161, 0.842],
      [0, 0.731],
      [0.161, 0.842],
      [0.292, 0.793],
      [0.226, 0.697],
      [0, 0.487],
      [-0.226, 0.697],
    ],
    neck,
  );
  seam(
    s,
    [
      [-0.263, 0.764],
      [-0.214, 0.698],
      [0, 0.516],
      [0.214, 0.698],
      [0.263, 0.764],
    ],
    ivory,
    0.008,
    1,
    0.024,
  );
  inset(
    s,
    [
      [-0.288, 0.789],
      [0.288, 0.789],
      [0.293, 0.55],
      [-0.293, 0.55],
    ],
    neck,
    { side: -1 },
  );
  seam(
    s,
    [
      [-0.265, 0.746],
      [-0.265, 0.577],
      [0, 0.571],
      [0.265, 0.577],
      [0.265, 0.746],
    ],
    ivory,
    0.008,
    -1,
    0.022,
  );
}

export function sailor(root: Object3D, col: Paint): void {
  const s = cloth(root, blouse, col, 0.91);
  const neck = '#374d71',
    tie = '#c86b63';
  stripe(s, 0.021, 0.075, neck, 0.007);
  sailorCollar(s, neck);
  const y = 0.536;
  inset(
    s,
    [
      [0, y + 0.006],
      [-0.09, 0.375],
      [-0.06, 0.309],
      [0.021, 0.432],
      [0.074, 0.339],
      [0.096, 0.387],
      [0.027, y + 0.013],
    ],
    tie,
    { lift: 0.033 },
  );
  oval(
    root,
    dark(tie, 0.11),
    surfacePoint(s, 0, y, 1, 0.034),
    [0.047, 0.035, 0.019],
    null,
    'soft',
    true,
  );
}

export function ranger(root: Object3D, col: Paint): void {
  const s = cloth(root, uniform, col);
  pointedCollar(s, dark(col, 0.18));
  for (const sign of [-1, 1]) pocket(s, sign * 0.204, 0.478, 0.155, 0.151, pale(col, 0.055), true);
  const scarf = '#bd7a4b';
  collarRing(s, scarf, 0.903, 0.19);
  const tie: Point2[] = [
    [-0.149, 0.808],
    [0.098, 0.818],
    [0.132, 0.729],
    [0.029, 0.591],
    [-0.117, 0.715],
  ];
  inset(s, tie, scarf, { lift: 0.022 });
  for (const side of [-1, 1]) {
    inset(
      s,
      [
        [-0.27, 0.765],
        [-0.191, 0.801],
        [0.289, 0.145],
        [0.239, 0.067],
      ],
      '#765945',
      { side, lift: 0.03 },
    );
    seam(
      s,
      [
        [-0.241, 0.757],
        [-0.096, 0.564],
        [0.084, 0.326],
        [0.256, 0.103],
      ],
      '#c29868',
      0.005,
      side,
      0.034,
    );
  }
  const bag = group(root, 0.292, 0.126, 0.151);
  bag.rotation.y = 0.62;
  bag.rotation.z = -0.083;
  patch(bag, '#765947', [0, 0, 0], [0.166, 0.159, 0.044], 0.027);
  patch(bag, '#a48159', [0, 0.035, 0.027], [0.172, 0.091, 0.025], 0.018);
  oval(bag, brass, [0, 0.012, 0.046], [0.012, 0.012, 0.005], null, 'metal', true);
}

export function chef(root: Object3D, col: Paint): void {
  const s = cloth(root, uniform, col, 0.91);
  collarRing(s, dark(col, 0.14), 0.911, 0.17);
  inset(
    s,
    [
      [-0.202, 0.797],
      [0.125, 0.81],
      [0.171, 0.673],
      [0.165, 0.167],
      [-0.197, 0.161],
    ],
    pale(col, 0.072),
    { lift: 0.013 },
  );
  seam(
    s,
    [
      [0.165, 0.162],
      [0.169, 0.394],
      [0.166, 0.668],
      [0.127, 0.799],
    ],
    dark(col, 0.26),
    0.006,
    1,
    0.022,
  );
  for (const x of [-0.132, 0.115]) buttons(s, x, [0.272, 0.407, 0.543, 0.675], '#52515b', 0.021);
  inset(
    s,
    [
      [-0.116, 0.821],
      [0.167, 0.815],
      [0.097, 0.742],
      [0.047, 0.7],
      [-0.092, 0.767],
    ],
    '#b66561',
    { lift: 0.029 },
  );
  inset(
    s,
    [
      [0.032, 0.727],
      [0.08, 0.738],
      [0.129, 0.649],
      [0.111, 0.611],
    ],
    '#a75553',
    { lift: 0.033 },
  );
  seam(
    s,
    [
      [-0.301, 0.678],
      [-0.186, 0.637],
      [0, 0.626],
      [0.186, 0.637],
      [0.301, 0.678],
    ],
    dark(col, 0.18),
    0.006,
    -1,
  );
}

export function bowling(root: Object3D, col: Paint): void {
  const s = cloth(root, shirt, col, 0.88);
  for (const sign of [-1, 1]) {
    inset(
      s,
      [
        [sign * 0.108, 0.011],
        [sign * 0.203, 0.009],
        [sign * 0.226, 0.752],
        [sign * 0.158, 0.828],
      ],
      ivory,
      { lift: 0.012 },
    );
    seam(
      s,
      [
        [sign * 0.1, 0.01],
        [sign * 0.112, 0.255],
        [sign * 0.122, 0.544],
        [sign * 0.148, 0.778],
      ],
      dark(col, 0.36),
      0.006,
      1,
      0.016,
    );
  }
  pointedCollar(s, dark(col, 0.3));
  buttons(s, 0, [0.096, 0.239, 0.382, 0.525, 0.663], ivory, 0.012);
  pocket(s, 0.204, 0.551, 0.145, 0.113, pale(col, 0.05));
  const pin = (x: number, y: number, lean: number): void => {
    const shape: Point2[] = [
      [-0.03, -0.127],
      [0.031, -0.127],
      [0.055, -0.085],
      [0.047, -0.026],
      [0.018, 0.048],
      [0.027, 0.093],
      [0.017, 0.124],
      [0, 0.139],
      [-0.022, 0.122],
      [-0.025, 0.094],
      [-0.014, 0.052],
      [-0.046, -0.032],
      [-0.051, -0.082],
    ];
    const ca = Math.cos(lean),
      sa = Math.sin(lean);
    inset(
      s,
      shape.map(([u, v]): Point2 => [x + u * ca - v * sa, y + u * sa + v * ca]),
      ivory,
      { side: -1, lift: 0.021 },
    );
  };
  pin(-0.069, 0.52, -0.19);
  pin(0.061, 0.54, 0.21);
  oval(
    root,
    dark(col, 0.63),
    surfacePoint(s, 0.074, 0.376, -1, 0.031),
    [0.064, 0.064, 0.013],
    null,
    'gloss',
    true,
  );
}

export function western(root: Object3D, col: Paint): void {
  const s = cloth(root, shirt, col, 0.9),
    yoke = pale(col, 0.3);
  for (const side of [-1, 1]) {
    inset(
      s,
      [
        [-0.316, 0.749],
        [-0.155, 0.813],
        [0.153, 0.813],
        [0.317, 0.749],
        [0.315, 0.621],
        [0.213, 0.65],
        [0.104, 0.56],
        [0, 0.603],
        [-0.107, 0.56],
        [-0.212, 0.65],
        [-0.313, 0.621],
      ],
      yoke,
      { side },
    );
    const outline: Point2[] = [
      [-0.306, 0.625],
      [-0.213, 0.651],
      [-0.106, 0.566],
      [0, 0.605],
      [0.106, 0.566],
      [0.213, 0.651],
      [0.306, 0.625],
    ];
    seam(s, outline, dark(col, 0.41), 0.006, side, 0.024);
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.057,
        edge = 0.618 - 0.055 * Math.sin(Math.abs(i) * 0.8),
        lower = edge - 0.071 - (i % 2 === 0 ? 0.03 : 0);
      inset(
        s,
        [
          [x - 0.009, edge],
          [x + 0.01, edge],
          [x + 0.019, lower],
          [x + 0.004, lower - 0.012],
        ],
        pale(col, 0.2),
        { side, lift: 0.018 },
      );
    }
  }
  pointedCollar(s, dark(col, 0.2));
  for (const sign of [-1, 1])
    seam(
      s,
      [
        [sign * 0.12, 0.814],
        [sign * 0.06, 0.741],
        [0, 0.697],
        [sign * 0.042, 0.563],
      ],
      '#4d4141',
      0.008,
      1,
      0.034,
    );
  oval(
    root,
    '#7cb6a8',
    surfacePoint(s, 0, 0.698, 1, 0.04),
    [0.032, 0.039, 0.011],
    null,
    'metal',
    true,
  );
  buttons(s, 0, [0.074, 0.209, 0.346, 0.468], ivory, 0.012);
}

/** The tops of this family by outfit id. */
export const shirtTops: readonly (readonly [string, TopArtist])[] = [
  ['sailor', sailor],
  ['ranger', ranger],
  ['chef', chef],
  ['bowling', bowling],
  ['western', western],
];
