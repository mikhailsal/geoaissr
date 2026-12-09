import type { Object3D } from 'three';
import { dark, pale, type Paint } from '../kit';
import { cloth, seam, stripe, type Garment, type Point2, type TopArtist } from './garment';
import { inset, mirrored, star } from './inset';
import { button, buttons, collarRing, pocket, pointedCollar, waistBelt, zipper } from './trim';
import { ivory, brass, silver } from './palette';
import { jacket } from './profiles';

export function varsity(root: Object3D, col: Paint): void {
  const s = cloth(root, jacket, col, 0.85),
    trim = dark(col, 0.6);
  stripe(s, -0.024, 0.07, trim, 0.009);
  stripe(s, 0.004, 0.018, ivory, 0.013);
  stripe(s, 0.038, 0.051, ivory, 0.013);
  collarRing(s, trim, 0.883, 0.31);
  seam(
    s,
    [
      [0, 0.036],
      [0, 0.27],
      [0, 0.53],
      [0, 0.72],
      [0, 0.806],
    ],
    dark(col, 0.42),
    0.021,
  );
  for (const y of [0.108, 0.248, 0.388, 0.529, 0.666, 0.761])
    button(s, 0, y, ivory, 0.014, 1, 0.035);
  const patchShape: Point2[] = [
    [-0.285, 0.597],
    [-0.231, 0.597],
    [-0.191, 0.507],
    [-0.16, 0.597],
    [-0.107, 0.597],
    [-0.173, 0.421],
    [-0.209, 0.421],
  ];
  inset(s, patchShape, ivory, { lift: 0.023 });
  for (const sign of [-1, 1])
    seam(
      s,
      [
        [sign * 0.204, 0.159],
        [sign * 0.245, 0.205],
        [sign * 0.281, 0.243],
      ],
      ivory,
      0.015,
    );
  inset(
    s,
    [
      [-0.145, 0.52],
      [-0.102, 0.571],
      [0.067, 0.571],
      [0.126, 0.53],
      [0.126, 0.48],
      [0.073, 0.434],
      [-0.061, 0.403],
      [-0.067, 0.371],
      [0.14, 0.371],
      [0.14, 0.314],
      [-0.136, 0.314],
      [-0.136, 0.422],
      [-0.092, 0.459],
      [0.05, 0.489],
      [0.055, 0.523],
      [0.028, 0.54],
      [-0.081, 0.54],
      [-0.105, 0.508],
    ],
    ivory,
    { side: -1, lift: 0.016 },
  );
  star(s, -0.2, 0.648, 0.038, ivory, -1);
}

export function denim(root: Object3D, col: Paint): void {
  const s = cloth(root, jacket, col, 0.86),
    thread = '#e0c296';
  pointedCollar(s, pale(col, 0.12));
  stripe(s, -0.032, 0.047, dark(col, 0.14));
  seam(
    s,
    [
      [-0.025, 0.009],
      [-0.025, 0.29],
      [-0.025, 0.58],
      [-0.025, 0.79],
    ],
    thread,
    0.0045,
  );
  buttons(s, 0.006, [0.05, 0.2, 0.35, 0.5, 0.65, 0.76], brass, 0.013);
  for (const sign of [-1, 1]) {
    pocket(s, sign * 0.206, 0.528, 0.153, 0.162, dark(col, 0.17), true);
    seam(
      s,
      [
        [sign * 0.159, 0.041],
        [sign * 0.145, 0.188],
        [sign * 0.154, 0.37],
        [sign * 0.184, 0.43],
      ],
      thread,
      0.0045,
    );
    seam(
      s,
      [
        [sign * 0.288, 0.091],
        [sign * 0.26, 0.165],
        [sign * 0.237, 0.223],
      ],
      dark(col, 0.5),
      0.01,
    );
    seam(
      s,
      [
        [sign * 0.298, 0.634],
        [sign * 0.153, 0.615],
        [sign * 0.033, 0.617],
      ],
      thread,
      0.006,
    );
  }
  inset(
    s,
    [
      [-0.304, 0.716],
      [0.304, 0.716],
      [0.326, 0.602],
      [0, 0.537],
      [-0.326, 0.602],
    ],
    dark(col, 0.16),
    { side: -1 },
  );
  seam(
    s,
    [
      [-0.312, 0.606],
      [0, 0.547],
      [0.312, 0.606],
    ],
    thread,
    0.006,
    -1,
    0.019,
  );
}

/** The panel above each hip pocket of the blazer, for one side. */
const pocketFlap: Point2[] = [
  [0.142, 0.242],
  [0.301, 0.244],
  [0.294, 0.205],
  [0.147, 0.204],
];

function blazerFront(s: Garment, col: Paint): void {
  inset(
    s,
    [
      [-0.178, 0.825],
      [0.176, 0.825],
      [0.111, 0.58],
      [0.027, 0.396],
      [-0.061, 0.502],
    ],
    '#f1e9da',
    { lift: 0.014 },
  );
  inset(
    s,
    [
      [-0.032, 0.779],
      [0.033, 0.779],
      [0.019, 0.721],
      [0.046, 0.544],
      [0.016, 0.492],
      [-0.027, 0.532],
      [-0.008, 0.721],
    ],
    '#765066',
    { lift: 0.023 },
  );
  mirrored(
    s,
    [
      [0.148, 0.842],
      [0.251, 0.803],
      [0.3, 0.731],
      [0.192, 0.702],
      [0.232, 0.649],
      [0.034, 0.403],
      [0.122, 0.68],
    ],
    pale(col, 0.105),
    { lift: 0.032 },
  );
  seam(
    s,
    [
      [-0.018, 0.406],
      [-0.027, 0.32],
      [-0.029, 0.175],
      [-0.113, -0.013],
    ],
    dark(col, 0.38),
    0.0065,
  );
  buttons(s, -0.032, [0.367, 0.216], brass, 0.019);
}

/** The pocket square and its stitching on the wearer's left breast. */
function blazerPocketSquare(s: Garment, col: Paint): void {
  inset(
    s,
    [
      [0.153, 0.584],
      [0.186, 0.627],
      [0.205, 0.607],
      [0.237, 0.641],
      [0.258, 0.587],
    ],
    ivory,
    { lift: 0.018 },
  );
  seam(
    s,
    [
      [0.139, 0.575],
      [0.2, 0.581],
      [0.271, 0.59],
    ],
    dark(col, 0.56),
    0.011,
    1,
    0.021,
  );
}

export function blazer(root: Object3D, col: Paint): void {
  const s = cloth(root, jacket, col, 0.84);
  blazerFront(s, col);
  for (const sign of [-1, 1]) {
    inset(
      s,
      pocketFlap.map(([x, y]): Point2 => [sign * x, y]),
      pale(col, 0.07),
      { lift: 0.017 },
    );
  }
  blazerPocketSquare(s, col);
  seam(
    s,
    [
      [0, -0.026],
      [0, 0.155],
      [0, 0.356],
      [0, 0.594],
      [0, 0.778],
    ],
    dark(col, 0.25),
    0.0045,
    -1,
  );
}

export function moto(root: Object3D, col: Paint): void {
  const s = cloth(root, jacket, col, 0.84);
  waistBelt(s, -0.011, 0.061, dark(col, 0.51), silver);
  inset(
    s,
    [
      [-0.186, 0.835],
      [-0.066, 0.824],
      [0.216, 0.597],
      [0.166, 0.518],
      [-0.024, 0.59],
    ],
    pale(col, 0.12),
    { lift: 0.022 },
  );
  inset(
    s,
    [
      [0.169, 0.836],
      [0.276, 0.769],
      [0.225, 0.703],
      [0.305, 0.672],
      [0.126, 0.491],
      [0.115, 0.67],
    ],
    pale(col, 0.18),
    { lift: 0.028 },
  );
  zipper(s, [
    [-0.212, 0.052],
    [-0.119, 0.199],
    [-0.018, 0.369],
    [0.091, 0.541],
    [0.124, 0.698],
    [0.132, 0.801],
  ]);
  for (const sign of [-1, 1]) {
    button(s, sign * 0.215, 0.713, silver, 0.015, 1, 0.045);
    const pts: Point2[] = [
      [sign * 0.185, 0.163],
      [sign * 0.236, 0.235],
      [sign * 0.277, 0.289],
    ];
    seam(s, pts, '#23222a', 0.014);
    seam(s, pts, silver, 0.005, 1, 0.022);
  }
  inset(
    s,
    [
      [-0.315, 0.712],
      [0, 0.624],
      [0.315, 0.712],
      [0.312, 0.628],
      [0, 0.537],
      [-0.312, 0.628],
    ],
    dark(col, 0.34),
    { side: -1 },
  );
  for (const y of [0.617, 0.583])
    seam(
      s,
      [
        [-0.26, y + 0.053],
        [0, y - 0.017],
        [0.26, y + 0.053],
      ],
      pale(col, 0.17),
      0.006,
      -1,
      0.022,
    );
}

/** The tops of this family by outfit id. */
export const jacketTops: readonly (readonly [string, TopArtist])[] = [
  ['varsity', varsity],
  ['denim', denim],
  ['blazer', blazer],
  ['moto', moto],
];
