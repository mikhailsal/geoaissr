import type { Object3D } from 'three';
import { PI, dark, pale, type Paint, type Vec3 } from '../kit';
import { profile, strand } from '../shapes';
import { faceZ } from '../face-surface';
import { outer, type Cut } from './beard-cuts';
import { relief, whiskerPair } from './relief';

/** Hair locks that lie on the shell and show the way the beard grows. */
export function strandsOfGrowth(head: Object3D, cut: Cut, color: Paint, count: number): void {
  for (const side of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const theta = (0.22 + (i * (cut.span - 0.52)) / Math.max(1, count - 1)) * side;
      const pts: Vec3[] = [];
      for (let j = 0; j < 6; j++) {
        const v = 0.06 + (0.74 * j) / 5;
        const angle = theta * (0.88 + 0.12 * v) + 0.04 * side * Math.sin(v * PI);
        const p = outer(cut, angle, v);
        const lift = 0.006;
        p[0] += Math.sin(angle) * lift;
        p[2] += Math.cos(angle) * lift;
        pts.push(p);
      }
      strand(
        head,
        pts,
        [0.002, 0.012, 0.018, 0.014, 0.006, 0.001],
        [0.001, 0.007, 0.008, 0.007, 0.003, 0.001],
        i % 2 === 1 ? pale(color, 0.02) : dark(color, 0.05),
        { steps: 12, sides: 6, out: [Math.sin(theta), 0, Math.cos(theta)] },
      );
    }
  }
}

export function soulPatch(head: Object3D, color: Paint): void {
  const outline = [
    [0, 0.174],
    [0.039, 0.165],
    [0.044, 0.154],
    [0.028, 0.133],
    [0.007, 0.111],
    [0, 0.106],
    [-0.009, 0.116],
    [-0.026, 0.137],
    [-0.043, 0.154],
    [-0.037, 0.167],
  ] as const;
  relief(head, outline, color, { lift: 0.011, thickness: 0.015, bevel: 0.004, surfaceZ: faceZ });
}

export function anchor(head: Object3D, color: Paint): void {
  whiskerPair(
    head,
    [
      [0.0, 0.086, 0.029, 0.033],
      [0.074, 0.084, 0.028, 0.033],
      [0.162, 0.103, 0.027, 0.029],
      [0.244, 0.14, 0.023, 0.025],
      [0.301, 0.177, 0.019, 0.02],
      [0.331, 0.2, 0.002, 0.004],
    ],
    color,
    faceZ,
  );
  relief(
    head,
    [
      [0, 0.179],
      [0.035, 0.172],
      [0.025, 0.149],
      [0.025, 0.111],
      [0.054, 0.084],
      [0, 0.067],
      [-0.054, 0.084],
      [-0.025, 0.111],
      [-0.025, 0.149],
      [-0.035, 0.172],
    ],
    color,
    { lift: 0.014, thickness: 0.019, bevel: 0.005, surfaceZ: faceZ },
  );
}

/** The braided beard: three strands that wind around each other, a band and the tip. */
export function braid(head: Object3D, color: Paint): void {
  const copies = 3;
  for (let k = 0; k < copies; k++) {
    const phase = (k * 2 * PI) / copies,
      points: Vec3[] = [],
      width: number[] = [],
      depth: number[] = [];
    for (let j = 0; j <= 13; j++) {
      const t = j / 13,
        turn = phase + t * PI * 3.2;
      const r = 0.062 * (1 - 0.5 * t);
      points.push([
        r * Math.cos(turn),
        -0.057 - 0.267 * t,
        0.405 + 0.044 * Math.sin(turn) - 0.018 * t,
      ]);
      width.push(0.038 - 0.018 * t);
      depth.push(0.031 - 0.013 * t);
    }
    strand(head, points, width, depth, k === 1 ? pale(color, 0.032) : color, {
      steps: 24,
      sides: 8,
    });
  }
  const band = profile(
    head,
    [
      [-0.332, 0.043, 0.048, 0.386],
      [-0.329, 0.052, 0.048, 0.386],
      [-0.297, 0.053, 0.05, 0.386],
      [-0.292, 0.043, 0.045, 0.386],
    ],
    '#cab077',
    { segments: 16, surface: 'metal' },
  );
  band.rotation.z = 0.045;
  strand(
    head,
    [
      [0, -0.318, 0.383],
      [-0.001, -0.349, 0.383],
      [0.008, -0.377, 0.376],
      [0.019, -0.391, 0.369],
    ],
    [0.031, 0.036, 0.02, 0.002],
    [0.029, 0.032, 0.019, 0.002],
    color,
    { steps: 12, sides: 8 },
  );
}

/** Rows of small curls over the shell. */
export function curlTexture(head: Object3D, cut: Cut, color: Paint): void {
  for (let row = 0; row < 3; row++) {
    const places = 8 + row * 2;
    for (let i = 0; i < places; i++) {
      const center = -1.57 + (3.14 * (i + (row % 2 === 1 ? 0.72 : 0.5))) / places;
      const centerV = 0.17 + row * 0.25;
      const pts: Vec3[] = [];
      for (let j = 0; j < 9; j++) {
        const t = j / 8,
          phase = (-0.6 + 1.63 * t) * PI;
        const theta = center + Math.cos(phase) * 0.1,
          v = centerV + Math.sin(phase) * 0.11;
        const p = outer(cut, theta, v);
        const bump = Math.sin(PI * t) * 0.013;
        p[0] += Math.sin(theta) * bump;
        p[2] += Math.cos(theta) * bump;
        pts.push(p);
      }
      strand(
        head,
        pts,
        [0.003, 0.014, 0.019, 0.017, 0.005],
        [0.002, 0.011, 0.016, 0.014, 0.003],
        (i + row) % 3 !== 0 ? color : pale(color, 0.032),
        { steps: 11, sides: 6, out: [Math.sin(center), 0, Math.cos(center)] },
      );
    }
  }
}
