import type { Object3D } from 'three';
import { dark, group, oval, pale, patch, type Paint } from '../kit';
import { cord, emblem, profile } from '../shapes';

// Each puff of the quilting: its bottom, its top and its radii.
const PUFFS: readonly (readonly [low: number, high: number, rx: number, rz: number])[] = [
  [-0.005, 0.183, 0.367, 0.233],
  [0.171, 0.365, 0.395, 0.245],
  [0.354, 0.556, 0.41, 0.251],
  [0.547, 0.707, 0.405, 0.237],
];

function drawLining(parent: Object3D): void {
  profile(
    parent,
    [
      [-0.017, 0.32, 0.201],
      [0.009, 0.355, 0.227],
      [0.229, 0.368, 0.226],
      [0.602, 0.371, 0.215],
      [0.756, 0.334, 0.206],
      [0.813, 0.197, 0.151],
      [0.86, 0.162, 0.131],
      [0.868, 0.139, 0.116],
    ],
    '#e8dfc5',
    { power: 0.9 },
  );
}

function drawPuffs(parent: Object3D, col: Paint): void {
  PUFFS.forEach(([low, high, rx, rz], i) => {
    profile(
      parent,
      [
        [low, rx - 0.029, rz - 0.021],
        [low + 0.018, rx - 0.007, rz - 0.003],
        [low + 0.053, rx + 0.006, rz + 0.006],
        [high - 0.032, rx + 0.005, rz + 0.006],
        [high - 0.006, rx - 0.01, rz - 0.004],
        [high, rx - 0.026, rz - 0.015],
      ],
      i % 2 ? col : pale(col, 0.015),
      { gap: [0.049, 0.048, 0.045, 0.045, 0.048, 0.049], power: 0.85 },
    );
  });
}

function drawCollar(parent: Object3D, col: Paint): void {
  profile(
    parent,
    [
      [0.695, 0.374, 0.222],
      [0.72, 0.392, 0.228],
      [0.779, 0.344, 0.207],
      [0.838, 0.224, 0.162],
      [0.863, 0.178, 0.141],
    ],
    col,
    { gap: [0.06, 0.06, 0.08, 0.17, 0.27] },
  );
  profile(
    parent,
    [
      [0.819, 0.211, 0.161],
      [0.86, 0.203, 0.157],
      [0.912, 0.179, 0.145],
      [0.919, 0.162, 0.129],
    ],
    dark(col, 0.23),
    { gap: [0.2, 0.24, 0.33, 0.38] },
  );
}

function drawZip(parent: Object3D): void {
  cord(
    parent,
    [
      [0, 0.007, 0.236],
      [0, 0.196, 0.253],
      [0, 0.455, 0.263],
      [0, 0.659, 0.247],
      [0, 0.788, 0.198],
    ],
    0.009,
    '#59564f',
  );
  patch(parent, '#c6c2a4', [0, 0.67, 0.247], [0.022, 0.044, 0.014], 0.006, null, 'metal');
}

function drawPockets(parent: Object3D, col: Paint): void {
  for (const s of [-1, 1]) {
    const p = group(parent, s * 0.231, 0.244, 0.205);
    p.rotation.y = s * 0.47;
    patch(p, dark(col, 0.23), [0, 0, 0], [0.175, 0.158, 0.023], 0.023);
    patch(p, pale(col, 0.048), [0, 0.042, 0.016], [0.177, 0.07, 0.018], 0.015);
    oval(p, '#d3ccb0', [0, 0.026, 0.03], [0.012, 0.012, 0.006], null, 'metal', true);
  }
}

export function drawVest(parent: Object3D, col: Paint): void {
  drawLining(parent);
  drawPuffs(parent, col);
  drawCollar(parent, col);
  drawZip(parent);
  drawPockets(parent, col);
  emblem(parent, [-0.226, 0.582, 0.219], 0.72, -0.4);
}
