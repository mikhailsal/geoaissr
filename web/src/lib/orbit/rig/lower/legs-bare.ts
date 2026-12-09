import type { Object3D } from 'three';
import { CREAM, dark, group, oval, pale, patch, type Paint } from '../kit';
import { cord, profile, type Section } from '../shapes';
import { fine, pantOptions } from './constants';
import { backPocket, pocketArc, rolledHem, surfaceStrip } from './leg-trim';

/** A leg in skin: under skirts and shorts, and below the knee of bloomers. */
export function bareLeg(upper: Object3D, knee: Object3D, skin: Paint): void {
  profile(
    upper,
    [
      [-0.397, 0.084, 0.087],
      [-0.363, 0.104, 0.106],
      [-0.293, 0.122, 0.124],
      [-0.17, 0.133, 0.134],
      [-0.062, 0.144, 0.142],
      [0.052, 0.128, 0.126],
      [0.106, 0.046, 0.054],
    ],
    skin,
    { segments: 24 },
  );
  profile(
    knee,
    [
      [-0.31, 0.083, 0.089],
      [-0.272, 0.089, 0.091],
      [-0.206, 0.102, 0.109, -0.007],
      [-0.124, 0.115, 0.122, -0.013],
      [-0.071, 0.111, 0.116, -0.003],
      [-0.008, 0.114, 0.116, 0.005],
      [0.04, 0.1, 0.098],
      [0.06, 0.076, 0.078],
    ],
    skin,
    { segments: 24 },
  );
}

export function shorts(
  upper: Object3D,
  knee: Object3D,
  s: number,
  id: string,
  color: string,
  skin: Paint,
): void {
  bareLeg(upper, knee, skin);
  const board = id === 'boardshorts',
    hem = board ? -0.363 : -0.267;
  const r = board ? 0.17 : 0.159;
  const rows: Section[] = [
    [hem, 0.143, 0.139],
    [hem + 0.009, r, 0.163],
    [hem + 0.045, r + 0.002, 0.164],
    [-0.142, 0.173, 0.166],
    [-0.026, 0.17, 0.168],
    [0.082, 0.151, 0.146],
    [0.116, 0.064, 0.067],
  ];
  profile(upper, rows, color, pantOptions);
  if (board) {
    surfaceStrip(upper, rows, s * 1.22, 0.48, pale(color, 0.51));
    surfaceStrip(upper, rows, s * 1.025, 0.075, dark(color, 0.31));
    rolledHem(upper, hem, r + 0.001, 0.164, dark(color, 0.17), 0.016);
    const label = group(upper, s * 0.13, hem + 0.073, 0.11);
    label.rotation.y = s * 0.72;
    patch(label, CREAM, [0, 0, 0], [0.057, 0.029, 0.007], 0.006);
  } else {
    rolledHem(upper, hem, r + 0.006, 0.167, pale(color, 0.13), 0.047);
    pocketArc(upper, s, dark(color, 0.32));
    backPocket(upper, s, color, pale(color, 0.16));
  }
}

export function kneeBloomers(
  upper: Object3D,
  knee: Object3D,
  s: number,
  col: string,
  skin: Paint,
): void {
  bareLeg(upper, knee, skin);
  const rows: Section[] = [
    [-0.375, 0.123, 0.127],
    [-0.344, 0.152, 0.151],
    [-0.302, 0.171, 0.17],
    [-0.229, 0.186, 0.184, 0, s * 0.012],
    [-0.13, 0.191, 0.182, 0, s * 0.014],
    [-0.045, 0.175, 0.167],
    [0.078, 0.146, 0.146],
    [0.11, 0.072, 0.075],
  ];
  profile(upper, rows, col, pantOptions);
  profile(
    knee,
    [
      [-0.071, 0.105, 0.106],
      [-0.053, 0.136, 0.135],
      [-0.011, 0.151, 0.151],
      [0.046, 0.142, 0.146],
      [0.08, 0.124, 0.127],
    ],
    col,
    pantOptions,
  );
  rolledHem(knee, -0.076, 0.125, 0.128, dark(col, 0.25), 0.043);
  for (const a of [0.46, 0.84, 1.23]) {
    const ang = s * a;
    cord(
      upper,
      [
        [0.164 * Math.sin(ang), -0.327, 0.159 * Math.cos(ang)],
        [0.18 * Math.sin(ang), -0.263, 0.178 * Math.cos(ang)],
        [0.184 * Math.sin(ang), -0.195, 0.184 * Math.cos(ang)],
      ],
      [0.003, 0.006, 0.001],
      pale(col, 0.13),
      fine,
    );
  }
  oval(
    knee,
    pale(col, 0.35),
    [s * 0.122, -0.047, 0.033],
    [0.027, 0.022, 0.014],
    null,
    'soft',
    true,
  );
}
