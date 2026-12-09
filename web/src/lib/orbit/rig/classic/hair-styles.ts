import type { Object3D } from 'three';
import { PI, TAU, oval, pale, type Paint, type Vec3 } from '../kit';
import { backLocks, hairCap, lock, type ClassicHairStyle } from './hair-lock';
import { drawSwoop } from './hair-swoop';

// Short ringlets all round the head.
function ringlets(parent: Object3D, col: Paint): void {
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * TAU,
      sn = Math.sin(a),
      cs = Math.cos(a),
      front = Math.max(0, cs);
    const y = 0.76 + 0.33 * front + 0.049 * Math.sin(i * 1.6);
    const pts: Vec3[] = [];
    for (let j = 0; j <= 8; j++) {
      const t = j / 8,
        ang = (-0.45 + t * 1.63) * PI;
      const dx = Math.cos(ang) * (0.133 + 0.016 * Math.sin(i)),
        dy = Math.sin(ang) * 0.146;
      const rad = 0.551 + 0.071 * t + 0.022 * Math.sin(ang);
      pts.push([sn * (rad + 0.069) + dx * cs, y + dy, cs * (rad - 0.032) - dx * sn - 0.015]);
    }
    lock(
      parent,
      pts,
      [0.048, 0.079, 0.085, 0.076, 0.026],
      [0.042, 0.07, 0.078, 0.067, 0.024],
      i % 3 === 0 ? pale(col, 0.026) : col,
      false,
    );
  }
}

// The larger curls that crown the head.
function crownCurls(parent: Object3D, col: Paint): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU,
      pts: Vec3[] = [];
    for (let j = 0; j <= 7; j++) {
      const q = (j / 7) * PI * 1.35;
      pts.push([
        0.321 * Math.sin(a) + 0.17 * Math.cos(q) * Math.cos(a),
        1.215 + 0.154 * Math.sin(q),
        0.277 * Math.cos(a) - 0.12 * Math.cos(q) * Math.sin(a),
      ]);
    }
    lock(
      parent,
      pts,
      [0.027, 0.097, 0.107, 0.071, 0.011],
      [0.02, 0.066, 0.078, 0.052, 0.008],
      i % 2 ? col : pale(col, 0.024),
    );
  }
}

function drawCurls(parent: Object3D, col: Paint): void {
  ringlets(parent, col);
  crownCurls(parent, col);
}

function drawBob(parent: Object3D, col: Paint): void {
  backLocks(parent, col, 'bob');
  for (const s of [-1, 1]) {
    lock(
      parent,
      [
        [s * 0.036, 1.3, 0.101],
        [s * 0.21, 1.276, 0.367],
        [s * 0.415, 1.102, 0.49],
        [s * 0.563, 0.812, 0.405],
        [s * 0.633, 0.498, 0.324],
        [s * 0.614, 0.238, 0.312],
        [s * 0.548, 0.166, 0.33],
      ],
      [0.031, 0.131, 0.161, 0.153, 0.142, 0.102, 0.004],
      [0.014, 0.06, 0.06, 0.053, 0.06, 0.054, 0.003],
      pale(col, 0.012),
      true,
    );
    lock(
      parent,
      [
        [s * 0.068, 1.281, 0.112],
        [s * 0.183, 1.241, 0.4],
        [s * 0.278, 1.081, 0.528],
        [s * 0.373, 0.929, 0.536],
        [s * 0.41, 0.849, 0.494],
      ],
      [0.035, 0.116, 0.132, 0.085, 0.006],
      [0.015, 0.046, 0.055, 0.044, 0.004],
      col,
    );
  }
}

// One bun on the side of the head, wrapped in locks, and the two locks that frame the face.
function drawBun(parent: Object3D, col: Paint, s: number): void {
  const ctr: Vec3 = [s * 0.522, 1.183, -0.084];
  oval(parent, col, ctr, [0.303, 0.297, 0.266], [0.16, 0, s * 0.13]);
  for (let i = 0; i < 5; i++) {
    const a = 0.14 + i * 0.55,
      pts: Vec3[] = [];
    for (let j = 0; j <= 6; j++) {
      const t = j / 6,
        b = -1.17 + 2.93 * t;
      pts.push([
        ctr[0] + s * 0.283 * Math.sin(b) * Math.cos(a),
        ctr[1] + 0.273 * Math.cos(b),
        ctr[2] + 0.255 * Math.sin(b) * Math.sin(a),
      ]);
    }
    lock(
      parent,
      pts,
      [0.012, 0.047, 0.053, 0.048, 0.008],
      [0.01, 0.033, 0.042, 0.031, 0.006],
      i % 2 ? col : pale(col, 0.022),
      false,
      ctr,
    );
  }
  lock(
    parent,
    [
      [s * 0.075, 1.259, 0.21],
      [s * 0.245, 1.222, 0.399],
      [s * 0.402, 1.068, 0.48],
      [s * 0.514, 0.916, 0.449],
      [s * 0.522, 0.779, 0.393],
    ],
    [0.031, 0.124, 0.137, 0.081, 0.005],
    [0.019, 0.049, 0.061, 0.041, 0.003],
    col,
    true,
  );
  lock(
    parent,
    [
      [s * 0.546, 0.862, 0.239],
      [s * 0.618, 0.721, 0.273],
      [s * 0.64, 0.518, 0.253],
      [s * 0.625, 0.404, 0.202],
    ],
    [0.052, 0.086, 0.067, 0.004],
    [0.023, 0.041, 0.038, 0.002],
    col,
  );
}

function drawBuns(parent: Object3D, col: Paint): void {
  for (const s of [-1, 1]) drawBun(parent, col, s);
}

/** One of the four original hairstyles; any other id draws the buns, as it always did. */
export function drawClassicHair(parent: Object3D, style: ClassicHairStyle, col: Paint): void {
  hairCap(parent, col, style);
  if (style === 'swoop') drawSwoop(parent, col);
  else if (style === 'curls') drawCurls(parent, col);
  else if (style === 'bob') drawBob(parent, col);
  else drawBuns(parent, col);
}
