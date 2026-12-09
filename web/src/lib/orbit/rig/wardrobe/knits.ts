import type { Object3D } from 'three';
import { PI, dark, pale, oval, type Paint } from '../kit';
import { profile } from '../shapes';
import { cloth, seam, stripe, surfacePoint, type Point2, type TopArtist } from './garment';
import { inset, mirrored, star } from './inset';
import { bow, collarRing } from './trim';
import { ivory } from './palette';
import { tight, shirt, blouse, jersey } from './profiles';

export function breton(root: Object3D, col: Paint): void {
  const s = cloth(root, shirt, ivory, 0.9);
  for (let i = 0; i < 5; i++) {
    const y = 0.055 + i * 0.118;
    stripe(s, y, y + 0.053, col, 0.005);
  }
  stripe(s, 0.675, 0.699, col, 0.005);
  collarRing(s, col, 0.851, 0.09);
  const points: Point2[] = [
    [0.152, 0.662],
    [0.275, 0.661],
    [0.272, 0.546],
    [0.214, 0.516],
    [0.154, 0.548],
  ];
  inset(s, points, col, { lift: 0.012 });
  seam(
    s,
    [
      [0.162, 0.643],
      [0.263, 0.643],
    ],
    ivory,
    0.004,
    1,
    0.019,
  );
}

export function cableknit(root: Object3D, col: Paint): void {
  const s = cloth(root, blouse, col, 0.95);
  stripe(s, 0.003, 0.085, dark(col, 0.22), 0.01);
  collarRing(s, pale(col, 0.055), 0.923);
  for (const side of [-1, 1]) {
    for (const x of [-0.18, 0, 0.18]) {
      for (const sign of [-1, 1]) {
        const pts: Point2[] = [];
        for (let j = 0; j <= 17; j++) {
          const y = 0.121 + j * 0.036,
            dx = 0.034 * Math.sin((j / 17) * PI * 5) * sign;
          pts.push([x + dx, y]);
        }
        seam(
          s,
          pts,
          sign > 0 ? pale(col, 0.14) : dark(col, 0.15),
          0.012,
          side,
          0.014 + (sign > 0 ? 0.003 : 0),
        );
      }
    }
  }
}

export function crop(root: Object3D, col: Paint): void {
  const undershirt = cloth(root, tight, ivory, 0.92);
  stripe(undershirt, 0.043, 0.054, '#d7c8b3', 0.003);
  const s = cloth(
    root,
    [
      [0.21, 0.383, 0.229],
      [0.223, 0.398, 0.238],
      [0.31, 0.391, 0.239],
      [0.559, 0.396, 0.237],
      [0.676, 0.386, 0.224],
      [0.753, 0.355, 0.208],
      [0.821, 0.264, 0.166],
      [0.852, 0.172, 0.132],
    ],
    col,
    0.91,
  );
  stripe(s, 0.226, 0.249, dark(col, 0.21), 0.007);
  collarRing(s, dark(col, 0.45), 0.865);
  for (const side of [-1, 1]) {
    mirrored(
      s,
      [
        [0.141, 0.839],
        [0.258, 0.813],
        [0.348, 0.747],
        [0.368, 0.686],
        [0.346, 0.55],
        [0.276, 0.663],
      ],
      ivory,
      { side },
    );
  }
  star(s, 0, 0.531, 0.1, ivory);
  star(s, 0, 0.531, 0.054, pale(col, 0.025), 1, 0.027);
  star(s, 0, 0.667, 0.052, ivory, -1);
}

export function turtleneck(root: Object3D, col: Paint): void {
  const s = cloth(root, tight, col, 0.96);
  stripe(s, 0.018, 0.096, dark(col, 0.12), 0.006);
  collarRing(s, pale(col, 0.04), 0.961);
  for (const y of [0.897, 0.923, 0.946])
    profile(
      root,
      [
        [y, 0.196, 0.151],
        [y + 0.006, 0.195, 0.151],
      ],
      dark(col, 0.17),
      { segments: 28 },
    );
  for (const side of [-1, 1])
    for (const x of [-0.252, -0.186, -0.118, -0.051, 0.018, 0.086, 0.154, 0.22]) {
      const pts: Point2[] = [
        [x * 0.92, 0.11],
        [x, 0.298],
        [x * 1.04, 0.53],
        [x, 0.696],
        [x * 0.77, 0.781],
      ];
      seam(s, pts, pale(col, 0.059), 0.0045, side, 0.007);
    }
}

export function jerseyTop(root: Object3D, col: Paint): void {
  const s = cloth(root, jersey, col, 0.86),
    gold = '#eac178';
  stripe(s, -0.011, 0.014, ivory, 0.006);
  mirrored(
    s,
    [
      [0.274, 0.168],
      [0.337, 0.104],
      [0.35, 0.408],
      [0.32, 0.574],
      [0.281, 0.608],
      [0.297, 0.436],
    ],
    dark(col, 0.42),
  );
  for (const side of [-1, 1]) {
    const band: Point2[] = [
      [-0.188, 0.809],
      [-0.112, 0.769],
      [0, 0.733],
      [0.112, 0.769],
      [0.188, 0.809],
    ];
    seam(s, band, ivory, 0.016, side, 0.012);
    const two: Point2[] = [
      [-0.161, 0.505],
      [-0.126, 0.566],
      [-0.032, 0.565],
      [0.001, 0.526],
      [-0.001, 0.469],
      [-0.048, 0.429],
      [-0.117, 0.394],
      [-0.118, 0.368],
      [0.004, 0.368],
      [0.004, 0.322],
      [-0.164, 0.322],
      [-0.164, 0.419],
      [-0.105, 0.454],
      [-0.046, 0.481],
      [-0.045, 0.513],
      [-0.069, 0.528],
      [-0.11, 0.526],
      [-0.123, 0.492],
    ];
    const three: Point2[] = [
      [0.033, 0.559],
      [0.134, 0.561],
      [0.169, 0.523],
      [0.165, 0.469],
      [0.141, 0.441],
      [0.167, 0.412],
      [0.166, 0.362],
      [0.136, 0.329],
      [0.027, 0.329],
      [0.028, 0.373],
      [0.109, 0.373],
      [0.122, 0.391],
      [0.116, 0.413],
      [0.067, 0.417],
      [0.069, 0.462],
      [0.112, 0.466],
      [0.124, 0.487],
      [0.12, 0.51],
      [0.034, 0.511],
    ];
    inset(s, two, gold, { side, lift: 0.016 });
    inset(s, three, ivory, { side, lift: 0.016 });
  }
  seam(
    s,
    [
      [-0.128, 0.626],
      [0, 0.641],
      [0.127, 0.625],
    ],
    ivory,
    0.01,
  );
}

export function blouseTop(root: Object3D, col: Paint): void {
  const s = cloth(root, blouse, col, 0.96);
  collarRing(s, pale(col, 0.18), 0.885, 0.16);
  stripe(s, 0.022, 0.102, dark(col, 0.2), 0.009);
  bow(s, '#78576d', 0.731);
  for (const sign of [-1, 1]) {
    inset(
      s,
      [
        [sign * 0.012, 0.723],
        [sign * 0.043, 0.708],
        [sign * 0.083, 0.542],
        [sign * 0.04, 0.557],
      ],
      '#78576d',
      { lift: 0.024 },
    );
  }
  for (const side of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.104 + (j % 2) * 0.041,
          y = 0.191 + j * 0.111;
        if (side === 1 && Math.abs(x) < 0.073 && y > 0.47) continue;
        oval(
          root,
          pale(col, 0.5),
          surfacePoint(s, x, y, side, 0.005),
          [0.014, 0.013, 0.005],
          [0, x * side * 1.17, 0],
          'soft',
          true,
        );
      }
    }
  }
}

/** The tops of this family by outfit id. */
export const knitTops: readonly (readonly [string, TopArtist])[] = [
  ['breton', breton],
  ['cableknit', cableknit],
  ['crop', crop],
  ['turtleneck', turtleneck],
  ['jersey', jerseyTop],
  ['blouse', blouseTop],
];
