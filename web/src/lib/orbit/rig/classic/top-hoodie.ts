import type { Object3D } from 'three';
import { CREAM, dark, group, oval, patch, type Paint } from '../kit';
import { cord, emblem, profile, type Section } from '../shapes';

function drawBody(parent: Object3D, col: Paint): void {
  const rows: readonly Section[] = [
    [-0.034, 0.235, 0.142],
    [-0.023, 0.344, 0.216],
    [0.026, 0.372, 0.235],
    [0.126, 0.4, 0.247],
    [0.265, 0.406, 0.25],
    [0.488, 0.411, 0.251],
    [0.641, 0.415, 0.24],
    [0.76, 0.372, 0.215],
    [0.818, 0.257, 0.177],
    [0.825, 0.155, 0.121],
  ];
  profile(parent, rows, col, { power: 0.88 });
  profile(
    parent,
    [
      [-0.028, 0.327, 0.203],
      [-0.016, 0.366, 0.229],
      [0.052, 0.377, 0.235],
      [0.068, 0.371, 0.23],
    ],
    dark(col, 0.25),
    { power: 0.86 },
  );
}

// The hood hangs behind the neck: a filled back and an open front rim.
function drawHood(parent: Object3D, col: Paint): void {
  const hood = group(parent, 0, 0, -0.026);
  oval(hood, dark(col, 0.24), [0, 0.744, -0.131], [0.31, 0.241, 0.185], [0.23, 0, 0]);
  profile(
    hood,
    [
      [0.696, 0.306, 0.213],
      [0.727, 0.337, 0.234],
      [0.83, 0.314, 0.225],
      [0.902, 0.263, 0.195],
      [0.929, 0.209, 0.167],
      [0.899, 0.166, 0.143],
    ],
    col,
    { gap: [0.36, 0.34, 0.37, 0.43, 0.54, 0.62] },
  );
}

// The drawstrings are not mirrored: the right one hangs a little shorter.
function drawDrawstrings(parent: Object3D, trim: Paint): void {
  for (const s of [-1, 1]) {
    const x = s * 0.108;
    oval(parent, trim, [x, 0.763, 0.194], [0.018, 0.02, 0.008], null, 'metal', true);
    cord(
      parent,
      [
        [x, 0.762, 0.198],
        [s * 0.119, 0.69, 0.223],
        [s * 0.116, 0.617, 0.249],
        [s * (s > 0 ? 0.128 : 0.113), s > 0 ? 0.567 : 0.535, 0.251],
      ],
      0.009,
      CREAM,
    );
    patch(
      parent,
      '#aa96ad',
      [s * (s > 0 ? 0.128 : 0.113), s > 0 ? 0.565 : 0.534, 0.253],
      [0.015, 0.03, 0.01],
      0.005,
      null,
      'metal',
    );
  }
}

function drawPouch(parent: Object3D, col: Paint): void {
  patch(parent, dark(col, 0.17), [0, 0.204, 0.241], [0.419, 0.198, 0.02], 0.063);
  patch(parent, col, [0, 0.212, 0.25], [0.398, 0.177, 0.015], 0.053);
  for (const s of [-1, 1])
    cord(
      parent,
      [
        [s * 0.197, 0.256, 0.248],
        [s * 0.168, 0.232, 0.261],
        [s * 0.137, 0.191, 0.267],
      ],
      0.007,
      dark(col, 0.3),
      { steps: 7 },
    );
}

export function drawHoodie(parent: Object3D, col: Paint): void {
  drawBody(parent, col);
  drawHood(parent, col);
  drawDrawstrings(parent, dark(col, 0.64));
  drawPouch(parent, col);
  emblem(parent, [-0.239, 0.573, 0.225], 0.67, -0.45);
}
