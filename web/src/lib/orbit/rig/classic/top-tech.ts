import type { Object3D } from 'three';
import { INK, dark, group, patch, type Paint, type Vec3 } from '../kit';
import { cord, profile } from '../shapes';
import { TORSO_ROWS } from './top-rows';

function drawBody(parent: Object3D, col: Paint): void {
  profile(parent, TORSO_ROWS, col, { power: 0.82 });
  profile(
    parent,
    [
      [0.003, 0.331, 0.211],
      [0.013, 0.35, 0.22],
      [0.068, 0.361, 0.227],
      [0.075, 0.353, 0.218],
    ],
    INK,
    { power: 0.83 },
  );
  profile(
    parent,
    [
      [0.794, 0.272, 0.183],
      [0.825, 0.242, 0.178],
      [0.914, 0.196, 0.163],
      [0.929, 0.174, 0.141],
      [0.908, 0.154, 0.121],
    ],
    dark(col, 0.38),
    { gap: [0.08, 0.08, 0.11, 0.17, 0.2] },
  );
}

// The diagonal zip across the chest and its light edge.
function drawSlash(parent: Object3D): void {
  const slash: Vec3[] = [
    [-0.112, 0.041, 0.218],
    [-0.097, 0.211, 0.248],
    [-0.054, 0.406, 0.252],
    [0.01, 0.604, 0.245],
    [0.079, 0.753, 0.211],
    [0.108, 0.866, 0.157],
  ];
  cord(parent, slash, 0.012, '#343443');
  cord(
    parent,
    slash.map(([x, y, z]): Vec3 => [x + 0.005, y, z + 0.009]),
    0.0046,
    '#c3dccf',
    { sides: 6 },
  );
}

function drawPocketsAndTapes(parent: Object3D, col: Paint): void {
  for (const s of [-1, 1]) {
    const p = group(parent, s * 0.242, 0.242, 0.197);
    p.rotation.y = s * 0.43;
    p.rotation.z = -s * 0.2;
    patch(p, dark(col, 0.46), [0, 0, 0], [0.125, 0.169, 0.011], 0.027);
    patch(p, '#a5c9bf', [0, 0.05, 0.01], [0.083, 0.012, 0.004], 0.004);
  }
  patch(parent, '#b6dace', [-0.202, 0.588, 0.226], [0.112, 0.022, 0.009], 0.005, [0, -0.36, 0.12]);
  patch(parent, '#b6dace', [-0.183, 0.555, 0.234], [0.073, 0.014, 0.008], 0.004, [0, -0.33, 0.12]);
}

function drawBackCord(parent: Object3D): void {
  cord(
    parent,
    [
      [-0.322, 0.611, -0.175],
      [-0.142, 0.656, -0.231],
      [0, 0.685, -0.225],
      [0.147, 0.651, -0.231],
      [0.322, 0.61, -0.174],
    ],
    0.01,
    '#9dbdb6',
    { out: [0, 0, -1] },
  );
}

export function drawTech(parent: Object3D, col: Paint): void {
  drawBody(parent, col);
  drawSlash(parent);
  drawPocketsAndTapes(parent, col);
  drawBackCord(parent);
}
