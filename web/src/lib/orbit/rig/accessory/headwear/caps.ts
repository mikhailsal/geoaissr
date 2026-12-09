import type { Object3D } from 'three';
import { dark, oval, pale, patch, type Paint, type Vec3 } from '../../kit';
import { cord } from '../../shapes';
import { GOLD, placed, ringAround } from '../helpers';
import { plate, starPoints, type Point2 } from '../plates';
import { capBill, capSeams, capShell, hatband } from './brims';

export function baseball(parent: Object3D, c: Paint): void {
  capShell(parent, c);
  hatband(parent, 0.824, 0.718, 0.598, 0.076, dark(c, 0.16));
  capBill(parent, c, 0.88);
  capSeams(parent, dark(c, 0.27));
  oval(parent, pale(c, 0.25), [0, 1.417, -0.024], [0.05, 0.024, 0.05], null, 'soft', true);
  const badge = placed(parent, 0, 1.069, 0.534, -0.27);
  patch(badge, pale(c, 0.54), [0, 0, 0], [0.155, 0.105, 0.016], 0.033);
  const star = plate(badge, starPoints(0.041), 0.007, c, { bevel: 0.0015 });
  star.position.z = 0.014;
}

export function visor(parent: Object3D, c: Paint): void {
  hatband(parent, 0.831, 0.707, 0.592, 0.112, c);
  ringAround(parent, 0.71, 0.593, 0.849, 0.009, pale(c, 0.38));
  capBill(parent, c, 0.857);
  for (const s of [-1, 1]) {
    const button = placed(parent, s * 0.68, 0.884, 0.17, 0, s * 1.33);
    oval(button, GOLD, [0, 0, 0.015], [0.027, 0.027, 0.011], null, 'metal', true);
  }
}

const FLAP: readonly Point2[] = [
  [-0.207, 0.251],
  [0.171, 0.237],
  [0.151, 0.119],
  [0.109, -0.106],
  [0.086, -0.225],
  [0.029, -0.267],
  [-0.067, -0.244],
  [-0.126, -0.143],
  [-0.179, 0.011],
];

/** An ear flap of a flight cap, with its speaker disc. */
function earFlap(parent: Object3D, c: Paint, s: number): void {
  const flap = placed(parent, s * 0.672, 0.646, -0.013, 0.05, s * 1.37, -s * 0.079);
  plate(flap, FLAP, 0.067, '#dfc6a3', { bevel: 0.025 });
  const cover = plate(
    flap,
    FLAP.map(([x, y]): Point2 => [x * 0.9, y * 0.925]),
    0.057,
    c,
    { bevel: 0.017 },
  );
  cover.position.z = 0.031;
  const disc = oval(
    flap,
    dark(c, 0.56),
    [0.012, -0.164, 0.072],
    [0.035, 0.035, 0.013],
    null,
    'metal',
    true,
  );
  disc.rotation.z = 0.17;
}

export function flight(parent: Object3D, c: Paint): void {
  capShell(parent, c, 0.826);
  capSeams(parent, pale(c, 0.27));
  hatband(parent, 0.803, 0.718, 0.598, 0.079, dark(c, 0.43));
  for (const s of [-1, 1]) earFlap(parent, c, s);
  const front = placed(parent, 0, 0.922, 0.575, -0.13);
  patch(front, pale(c, 0.33), [0, 0, 0], [0.235, 0.09, 0.02], 0.025);
  for (const s of [-1, 1]) {
    const stitch: readonly Vec3[] = [
      [0, 0.004, 0.014],
      [s * 0.04, 0.014, 0.018],
      [s * 0.08, 0.023, 0.014],
    ];
    cord(front, stitch, 0.007, '#e4cfaa', { steps: 5, sides: 5 });
  }
}
