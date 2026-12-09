import type { Object3D } from 'three';
import { PI, dark, mesh, oval, pale, patch, tint, type Paint, type Vec3 } from '../../kit';
import { faceZ } from '../../face-surface';
import { cord, geometryGrid } from '../../shapes';
import { loop, placed, ringXY } from '../helpers';
import { ellipsePoints, plate, smoothOutline, type Point2 } from '../plates';
import { eyewire, lensAnchor, lensFrame, strapAround } from './frames';

const VISOR_WIDTH = 0.56;

/** One curved band of the laser visor, between two heights. */
function visorBand(
  parent: Object3D,
  low: number,
  high: number,
  front: number,
  color: Paint,
  surface: 'gloss' | 'metal',
): void {
  const g = geometryGrid(
    36,
    3,
    (u, v) => {
      const x = (u * 2 - 1) * VISOR_WIDTH,
        bend = Math.abs(x / VISOR_WIDTH);
      const y = 0.579 + Math.sin(bend * PI * 0.6) * 0.042 + low * (1 - v) + high * v;
      return [x, y, faceZ(x, y) + 0.089 + front + 0.014 * Math.cos((bend * PI) / 2)];
    },
    false,
  );
  mesh(parent, g, color, surface);
}

export function wrapGlasses(parent: Object3D, c: Paint): void {
  strapAround(parent, dark(c, 0.58), 0.59, 0.085);
  visorBand(parent, -0.105, 0.103, 0, dark(c, 0.54), 'gloss');
  visorBand(parent, 0.072, 0.117, 0.006, c, 'metal');
  visorBand(parent, -0.105, -0.087, 0.005, pale(c, 0.24), 'metal');
  for (const side of [-1, 1]) {
    const wing = placed(parent, side * 0.54, 0.636, 0.452, 0, side * 0.82, -side * 0.05);
    patch(wing, dark(c, 0.32), [0, -0.016, 0], [0.116, 0.162, 0.048], 0.034);
    patch(wing, pale(c, 0.33), [0, 0, 0.028], [0.068, 0.02, 0.007], 0.006);
    eyewire(parent, side, dark(c, 0.42), 0.026);
  }
  cord(
    parent,
    [
      [-0.378, 0.589, 0.582],
      [-0.295, 0.61, 0.613],
      [-0.194, 0.622, 0.636],
    ],
    [0.002, 0.01, 0.001],
    pale(c, 0.59),
    { steps: 10, sides: 6 },
  );
}

const PATCH_OUTLINE: readonly Point2[] = [
  [-0.179, 0.074],
  [-0.12, 0.125],
  [0.015, 0.138],
  [0.154, 0.091],
  [0.171, 0.024],
  [0.103, -0.092],
  [0, -0.139],
  [-0.102, -0.112],
  [-0.166, -0.047],
];

export function onePatch(parent: Object3D, c: Paint): void {
  strapAround(parent, dark(c, 0.32), 0.69, 0.053, 0.158);
  const eye = lensAnchor(parent, -1);
  eye.rotation.z = -0.1;
  const p = smoothOutline(PATCH_OUTLINE, 34);
  plate(eye, p, 0.036, c, { bevel: 0.012 });
  const stitched = p.map(([x, y]): Vec3 => [x * 0.84, y * 0.8, 0.029]);
  loop(eye, stitched, 0.004, pale(c, 0.28), 'soft', 36);
  oval(eye, pale(c, 0.32), [-0.137, 0.069, 0.031], [0.014, 0.014, 0.006], null, 'metal', true);
}

export function monocle(parent: Object3D, c: Paint): void {
  const eye = lensAnchor(parent, 1);
  ringXY(eye, 0.157, 0.154, 0.014, c);
  const tab = placed(eye, 0.122, -0.108, 0.005);
  oval(tab, c, [0, 0, 0], [0.033, 0.024, 0.021], null, 'metal', true);
  cord(
    parent,
    [
      [0.376, 0.466, 0.583],
      [0.466, 0.385, 0.51],
      [0.525, 0.272, 0.409],
      [0.605, 0.252, 0.289],
      [0.695, 0.341, 0.118],
      [0.7, 0.466, 0.046],
    ],
    0.0065,
    c,
    { steps: 25, sides: 6, surface: 'metal' },
  );
  cord(
    eye,
    [
      [-0.116, 0.064, 0],
      [-0.094, 0.096, 0.004],
      [-0.061, 0.119, 0.003],
    ],
    [0.002, 0.005, 0.001],
    pale(c, 0.52),
    { steps: 7, sides: 5 },
  );
}

/** One goggle cup: a dark housing, the lens frame in front of it, rivets and a side clip. */
function gogglesCup(parent: Object3D, c: Paint, side: number): void {
  const anchor = lensAnchor(parent, side);
  plate(anchor, ellipsePoints(0.211, 0.177, 1, 36), 0.055, dark(c, 0.44), { bevel: 0.014 });
  const rim = placed(anchor, 0, 0, 0.044);
  lensFrame(rim, ellipsePoints(0.19, 0.163), c, {
    openX: 0.81,
    openY: 0.82,
    tinted: tint('#496776', c, 0.18),
    wire: false,
  });
  for (const a of [0.36, 2.78, 3.5, 5.92]) {
    oval(
      rim,
      pale(c, 0.62),
      [0.169 * Math.cos(a), 0.139 * Math.sin(a), 0.017],
      [0.012, 0.012, 0.007],
      null,
      'metal',
      true,
    );
  }
  const clip = placed(parent, side * 0.491, 0.59, 0.474, 0, side * 0.55);
  patch(clip, c, [0, 0, 0], [0.094, 0.139, 0.042], 0.026);
}

export function workshopGoggles(parent: Object3D, c: Paint): void {
  strapAround(parent, dark(c, 0.47), 0.593, 0.111);
  for (const side of [-1, 1]) gogglesCup(parent, c, side);
  cord(
    parent,
    [
      [-0.087, 0.609, 0.607],
      [-0.04, 0.642, 0.648],
      [0, 0.65, 0.652],
      [0.04, 0.642, 0.648],
      [0.087, 0.609, 0.607],
    ],
    0.03,
    dark(c, 0.32),
    { steps: 10, sides: 7 },
  );
}
